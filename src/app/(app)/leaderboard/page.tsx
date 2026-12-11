import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import type { Metadata } from "next";
import { requireMember } from "@/lib/members";
import { createClient } from "@/lib/supabase/server";
import { loadLedger, loadPointValues, loadPointYears } from "@/lib/points-server";
import type { LedgerRow } from "@/lib/points";
import { formatDay } from "@/lib/time";
import { PointValuesForm } from "./point-values-form";
import { removeMyPoints, restoreMyPoints } from "./actions";
import { ActionButton } from "@/components/action-button";
import { fullName } from "@/lib/names";
import { avatarUrl } from "@/lib/avatars";
import { Avatar } from "@/components/avatar";
import { Fold } from "@/components/fold";

export const metadata: Metadata = { title: "Leaderboard" };

type MemberRow = { id: string; display_name: string; pack_name: string | null; avatar_path: string | null };

export default function LeaderboardPage({ searchParams }: PageProps<"/leaderboard">) {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-6 px-4 py-6">
      <h1 className="display text-4xl">Leaderboard</h1>
      <Suspense fallback={<p>Loading…</p>}>
        <LeaderboardContent searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function LeaderboardContent({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const me = await requireMember();
  const asked = Number((await searchParams).year);
  await connection();
  const now = new Date();
  // Each year is its own race; the newest is shown unless one is picked.
  const years = await loadPointYears(now);
  const year = years.includes(asked) ? asked : years[0];
  const isAdmin = me.role === "admin";

  const supabase = await createClient();
  const [ledger, values, { data: members }] = await Promise.all([
    loadLedger(year),
    loadPointValues(),
    supabase
      .from("members")
      .select("id, display_name, pack_name, avatar_path")
      .eq("status", "active")
      .returns<MemberRow[]>(),
  ]);

  const totals = new Map<string, number>();
  for (const r of ledger) totals.set(r.member_id, (totals.get(r.member_id) ?? 0) + r.points);
  const rows = (members ?? [])
    .map((m) => ({ ...m, name: fullName(m), points: totals.get(m.id) ?? 0 }))
    .sort((a, b) => b.points - a.points || a.name.localeCompare(b.name));
  // Ties share a place: 1, 2, 2, 4.
  const ranked = rows.map((r) => ({ ...r, place: rows.findIndex((x) => x.points === r.points) + 1 }));

  const mine = ledger.filter((r) => r.member_id === me.id);
  const label = new Map(values.map((v) => [v.key, v.label]));

  const tab = (active: boolean) =>
    `inline-flex min-h-9 items-center rounded-md px-3 text-sm font-semibold ${
      active ? "bg-ink text-paper" : "border border-line"
    }`;

  return (
    <>
      {years.length > 1 ? (
        <nav aria-label="Year" className="flex flex-wrap gap-2">
          {years.map((y) => (
            <Link
              key={y}
              href={y === years[0] ? "/leaderboard" : `/leaderboard?year=${y}`}
              className={tab(y === year)}
              aria-current={y === year ? "page" : undefined}
            >
              {y}
            </Link>
          ))}
        </nav>
      ) : (
        <p className="font-semibold">{year}</p>
      )}

      <ol className="flex flex-col divide-y divide-line rounded-lg border border-line bg-card">
        {ranked.map((r) => (
          <li
            key={r.id}
            className={`flex items-center gap-3 px-3 py-2.5 ${r.id === me.id ? "bg-blaze/10" : ""}`}
          >
            <span className="w-7 text-right font-bold tabular-nums text-muted">{r.place}</span>
            <Avatar name={r.display_name} url={avatarUrl(r.avatar_path)} size={36} />
            <span className="min-w-0 flex-1 truncate font-semibold">
              {r.name}
              {r.id === me.id && <span className="font-normal text-muted"> (you)</span>}
            </span>
            <span className="font-bold tabular-nums">{r.points}</span>
          </li>
        ))}
      </ol>

      <Suspense fallback={null}>
        <MyPoints rows={mine} label={label} now={now} year={year} />
      </Suspense>

      <Fold title="Leaderboard points and rules">
        {isAdmin ? (
          <PointValuesForm values={values} />
        ) : (
          <ul className="flex flex-col divide-y divide-line rounded-lg border border-line bg-card">
            {values.map((v) => (
              <li key={v.key} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                <span>{v.label}</span>
                <span className="font-bold tabular-nums">{v.points > 0 ? `+${v.points}` : v.points}</span>
              </li>
            ))}
          </ul>
        )}
        <ul className="flex list-disc flex-col gap-1.5 pl-5 text-sm">
          <li>
            Showing up to an event counts when you check in on the event&apos;s page. Check-in opens when
            the event starts and stays open until 48 hours after it ends.
          </li>
          <li>Anyone can set who hosted an event, or who was chef or sous chef.</li>
          <li>
            Points for a trip report go to the year the trip happened, even if you write it up the next
            year.
          </li>
          <li>Points from a circle&apos;s events and reports only show to people in that circle.</li>
          {isAdmin && (
            <li>Changing a point value above changes every year&apos;s totals, including past years.</li>
          )}
        </ul>
      </Fold>
    </>
  );
}

/** This person's points, event by event, newest first, and any they've taken off. */
async function MyPoints({
  rows,
  label,
  now,
  year,
}: {
  rows: LedgerRow[];
  label: Map<string, string>;
  now: Date;
  year: number;
}) {
  const heading = `Your points in ${year}`;
  const supabase = await createClient();
  // Only this person's own rows come back (row-level security).
  const { data: removed } = await supabase
    .from("points_removed")
    .select("event_id, report_id")
    .order("created_at", { ascending: false })
    .returns<{ event_id: string | null; report_id: string | null }[]>();

  const eventIds = [
    ...new Set([...rows.map((r) => r.event_id), ...(removed ?? []).map((r) => r.event_id)].filter((id) => id !== null)),
  ];
  // Trip reports that aren't about an event get their own entry.
  const reportIds = [
    ...new Set([
      ...rows.flatMap((r) => (r.event_id ? [] : r.report_id ? [r.report_id] : [])),
      ...(removed ?? []).flatMap((r) => (r.report_id ? [r.report_id] : [])),
    ]),
  ];
  const [{ data: events }, { data: reports }] = await Promise.all([
    eventIds.length
      ? supabase.from("events").select("id, title").in("id", eventIds).returns<{ id: string; title: string }[]>()
      : Promise.resolve({ data: [] as { id: string; title: string }[] }),
    reportIds.length
      ? supabase.from("trip_reports").select("id, title").in("id", reportIds).returns<{ id: string; title: string }[]>()
      : Promise.resolve({ data: [] as { id: string; title: string }[] }),
  ]);
  const titleOf = new Map([...(events ?? []), ...(reports ?? [])].map((e) => [e.id, e.title]));

  const byPlace = new Map<string, LedgerRow[]>();
  for (const r of rows) {
    const key = r.event_id ?? `report:${r.report_id}`;
    if (!byPlace.has(key)) byPlace.set(key, []);
    byPlace.get(key)!.push(r);
  }
  const groups = [...byPlace.values()].sort((a, b) => b[0].earned_at.localeCompare(a[0].earned_at));
  const removedRows = (removed ?? []).filter((r) => titleOf.has(r.event_id ?? r.report_id ?? ""));

  return (
    <section className="flex flex-col gap-2">
      <h2 className="label">{heading}</h2>
      {groups.length === 0 && <p className="text-muted">None yet. Check in at the next thing you go to.</p>}
      <ul className="flex flex-col gap-3">
        {groups.map((g) => {
          const { event_id: eventId, report_id: reportId } = g[0];
          const id = eventId ?? reportId ?? "";
          const title = titleOf.get(id) ?? (eventId ? "An event" : "A trip report");
          const sum = g.reduce((n, r) => n + r.points, 0);
          // A no-show always counts, so there's nothing to take off when that's all there is.
          const removable = g.some((r) => r.reason !== "no_show");
          return (
            <li key={id} className="flex flex-col gap-1 rounded-md border border-line bg-card p-3">
              <div className="flex items-baseline justify-between gap-3">
                <Link href={eventId ? `/events/${eventId}` : `/reports/${reportId}`} className="min-w-0 font-semibold underline">
                  {title}
                </Link>
                <span className="font-bold tabular-nums">{sum}</span>
              </div>
              <p className="text-xs text-muted">{formatDay(g[0].earned_at, now)}</p>
              <ul className="flex flex-col text-sm">
                {g.map((r) => (
                  <li key={r.reason} className="flex justify-between gap-3">
                    <span>
                      {label.get(r.reason) ?? r.reason}
                      {r.times > 1 && ` ×${r.times}`}
                    </span>
                    <span className="tabular-nums">{r.points > 0 ? `+${r.points}` : r.points}</span>
                  </li>
                ))}
              </ul>
              {removable && (
                <div className="mt-1 self-end">
                  <ActionButton
                    action={removeMyPoints.bind(null, eventId ? { eventId } : { reportId: reportId ?? "" })}
                    label="Remove"
                    pendingLabel="Removing…"
                    confirmText={`Take the points from "${title}" off your total? You can put them back below.`}
                  />
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {removedRows.length > 0 && (
        <details className="rounded-md border border-line bg-card px-3 py-2">
          <summary className="cursor-pointer font-semibold">Removed from your points ({removedRows.length})</summary>
          <ul className="mt-2 flex flex-col gap-2 text-sm">
            {removedRows.map((r) => {
              const id = r.event_id ?? r.report_id ?? "";
              return (
                <li key={id} className="flex items-center justify-between gap-3">
                  <span className="min-w-0 truncate">{titleOf.get(id)}</span>
                  <ActionButton
                    action={restoreMyPoints.bind(null, r.event_id ? { eventId: r.event_id } : { reportId: id })}
                    label="Count again"
                    pendingLabel="Saving…"
                  />
                </li>
              );
            })}
          </ul>
          <p className="mt-2 text-xs text-muted">
            Only you can see this. A no-show always counts, even on something you&apos;ve removed.
          </p>
        </details>
      )}
    </section>
  );
}
