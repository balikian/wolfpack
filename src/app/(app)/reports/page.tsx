import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import type { Metadata } from "next";
import { requireMember } from "@/lib/members";
import { createClient } from "@/lib/supabase/server";
import type { Circle } from "@/lib/circles";
import { EVENT_KINDS } from "@/lib/events";
import { dayStartIso, formatDay } from "@/lib/time";
import { REPORT_CARD_COLUMNS, stars, type ReportCard } from "@/lib/trip-reports";
import { signPhotoPaths } from "@/lib/photos";
import { fullName } from "@/lib/names";
import { PlusIcon } from "@/components/icons";
import { UnreadDot } from "@/components/unread";

/* eslint-disable @next/next/no-img-element -- private photos through signed links; see photo-grid.tsx */

export const metadata: Metadata = { title: "Trip reports" };

/** The newest this many trips. */
const LIMIT = 200;

type PhotoPick = { report_id: string; photos: { thumb_path: string; taken_at: string | null; created_at: string } | null };

export default function ReportsPage() {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-6 px-4 py-6">
      <header className="flex items-center justify-between gap-4">
        <h1 className="display text-4xl">Trip reports</h1>
        <Link
          href="/reports/new"
          className="inline-flex min-h-11 items-center gap-2 rounded-md bg-blaze px-4 font-semibold text-on-blaze"
        >
          <PlusIcon />
          Write one
        </Link>
      </header>
      <Suspense fallback={<p>Loading…</p>}>
        <ReportsContent />
      </Suspense>
    </main>
  );
}

async function ReportsContent() {
  await requireMember();
  await connection();
  const now = new Date();
  const supabase = await createClient();

  // Row-level security limits these to what this person can see.
  const { data: reports } = await supabase
    .from("trip_reports")
    .select(REPORT_CARD_COLUMNS)
    .order("trip_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(LIMIT)
    .returns<ReportCard[]>();
  if (!reports?.length) {
    return (
      <p className="text-muted">
        No trip reports yet. After a trip, write one from the event&apos;s page, or tap Write one for a trip that
        wasn&apos;t a Wolfpack event.
      </p>
    );
  }

  const ids = reports.map((r) => r.id);
  const circleIds = [...new Set(reports.flatMap((r) => (r.circle_id ? [r.circle_id] : [])))];
  const [{ data: people }, { data: circles }, { data: picks }, { data: comments }] = await Promise.all([
    supabase.from("members").select("id, display_name, pack_name").returns<{ id: string; display_name: string; pack_name: string | null }[]>(),
    circleIds.length
      ? supabase.from("circles").select("id, name, emoji").in("id", circleIds).returns<Circle[]>()
      : Promise.resolve({ data: [] as Circle[] }),
    supabase
      .from("trip_report_photos")
      .select("report_id, photos(thumb_path, taken_at, created_at)")
      .in("report_id", ids)
      .returns<PhotoPick[]>(),
    supabase.from("trip_report_comments").select("report_id").in("report_id", ids).returns<{ report_id: string }[]>(),
  ]);

  // Each report's cover: the first of its photos, in the order taken.
  const when = (p: NonNullable<PhotoPick["photos"]>) => Date.parse(p.taken_at ?? p.created_at);
  const coverPath = new Map<string, NonNullable<PhotoPick["photos"]>>();
  for (const pick of picks ?? []) {
    if (!pick.photos) continue;
    const current = coverPath.get(pick.report_id);
    if (!current || when(pick.photos) < when(current)) coverPath.set(pick.report_id, pick.photos);
  }
  const covers = await signPhotoPaths([...coverPath.values()].map((p) => p.thumb_path));

  const nameOf = new Map((people ?? []).map((p) => [p.id, fullName(p)]));
  const circleOf = new Map((circles ?? []).map((c) => [c.id, c]));
  const commentCount = new Map<string, number>();
  for (const c of comments ?? []) commentCount.set(c.report_id, (commentCount.get(c.report_id) ?? 0) + 1);

  return (
    <ul className="flex flex-col divide-y divide-line rounded-md border border-line bg-card">
      {reports.map((r) => {
        const kind = EVENT_KINDS[r.kind];
        const cover = coverPath.get(r.id);
        const coverUrl = cover ? covers.get(cover.thumb_path) : undefined;
        const circle = r.circle_id ? circleOf.get(r.circle_id) : undefined;
        const count = commentCount.get(r.id) ?? 0;
        return (
          <li key={r.id}>
            <Link href={`/reports/${r.id}`} className="relative flex items-center gap-3 p-3">
              <span className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-sm bg-line text-3xl">
                {coverUrl ? <img src={coverUrl} alt="" loading="lazy" className="size-full object-cover" /> : kind.emoji}
              </span>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="flex items-center gap-2">
                  <span className="truncate font-semibold">{r.title}</span>
                  <UnreadDot place="report" id={r.id} />
                </span>
                <span className="truncate text-xs text-muted">
                  {formatDay(dayStartIso(r.trip_date), now)}
                  {r.place_name && ` · ${r.place_name}`}
                </span>
                <span className="truncate text-xs text-muted">
                  {r.author_id ? (nameOf.get(r.author_id) ?? "Someone") : "Someone"}
                  {circle && ` · ${circle.emoji ?? "◯"} ${circle.name}`}
                  {r.rating !== null && (
                    <>
                      {" · "}
                      <span className="text-gold" aria-label={`${r.rating} out of 5 stars`}>
                        {stars(r.rating)}
                      </span>
                    </>
                  )}
                  {count > 0 && ` · ${count} ${count === 1 ? "comment" : "comments"}`}
                </span>
              </span>
              <span className="text-muted" aria-hidden>
                ›
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
