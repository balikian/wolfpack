import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { requireMember } from "@/lib/members";
import { EventList } from "./events/event-list";
import { RsvpButtons } from "./events/[id]/rsvp-buttons";
import { CheckInButtons } from "./events/[id]/check-in-buttons";
import { loadCheckInsDue } from "@/lib/points-server";
import { dayStartIso, formatDay, formatWhen } from "@/lib/time";
import { NewDot, UnreadDot } from "@/components/unread";
import { EVENT_KINDS } from "@/lib/events";
import { REPORT_CARD_COLUMNS, type ReportCard } from "@/lib/trip-reports";
import { PlusIcon } from "@/components/icons";
import { InstallBanner } from "@/components/install-app";
import { SITE_TIME_ZONE } from "@/lib/time";
import { loadUpcoming } from "./events/data";
import { createClient } from "@/lib/supabase/server";
import type { JoinRequest } from "@/lib/circles";
import { fullName, greetingName } from "@/lib/names";
import { postPreview } from "@/lib/chat-types";

/**
 * Requests to join the circles this person manages (every circle, for
 * admins), oldest first. Row-level security returns only those, plus the
 * person's own requests, which are left out here.
 */
async function loadJoinRequests(meId: string) {
  const supabase = await createClient();
  const { data: requests } = await supabase
    .from("circle_join_requests")
    .select("circle_id, member_id, created_at")
    .neq("member_id", meId)
    .order("created_at")
    .returns<JoinRequest[]>();
  if (!requests?.length) return [];

  const [{ data: people }, { data: circles }] = await Promise.all([
    supabase
      .from("members")
      .select("id, display_name, pack_name")
      .in("id", [...new Set(requests.map((r) => r.member_id))])
      .eq("status", "active")
      .returns<{ id: string; display_name: string; pack_name: string | null }[]>(),
    supabase
      .from("circles")
      .select("id, name")
      .in("id", [...new Set(requests.map((r) => r.circle_id))])
      .returns<{ id: string; name: string }[]>(),
  ]);
  const nameOf = new Map((people ?? []).map((p) => [p.id, fullName(p)]));
  const circleOf = new Map((circles ?? []).map((c) => [c.id, c.name]));
  return requests.flatMap((r) => {
    const name = nameOf.get(r.member_id);
    const circleName = circleOf.get(r.circle_id);
    return name && circleName ? [{ circleId: r.circle_id, memberId: r.member_id, name, circleName }] : [];
  });
}

type NewChat = { href: string; room: string; who: string | null; body: string; at: string };

/**
 * Chats with messages this person hasn't seen: Pack chat and their circles
 * (my_unread, the same as the unread dots), each with its newest message.
 * Event chats show up as the event's own dot, so they're left out here.
 */
async function loadNewChats(): Promise<NewChat[]> {
  const supabase = await createClient();
  const { data: unread } = await supabase.rpc("my_unread");
  const rows = (unread ?? []) as { place: string; place_id: string | null }[];
  const circleIds = rows.filter((r) => r.place === "circle" && r.place_id).map((r) => r.place_id!);
  const packChat = rows.some((r) => r.place === "everyone");
  if (!packChat && circleIds.length === 0) return [];

  type Msg = {
    room: string;
    circle_id: string | null;
    author_id: string | null;
    body: string;
    photo_count: number;
    created_at: string;
  };
  // The newest message in a room (one small query per room; people are in
  // a handful of circles).
  const latest = async (circleId: string | null) => {
    let q = supabase
      .from("chat_messages")
      .select("room, circle_id, author_id, body, photo_count, created_at")
      .is("deleted_at", null);
    q = circleId ? q.eq("room", "circle").eq("circle_id", circleId) : q.eq("room", "everyone");
    const { data } = await q.order("created_at", { ascending: false }).limit(1).maybeSingle<Msg>();
    return data;
  };
  const [msgs, { data: circles }] = await Promise.all([
    Promise.all([...(packChat ? [latest(null)] : []), ...circleIds.map((id) => latest(id))]),
    circleIds.length
      ? supabase.from("circles").select("id, name").in("id", circleIds).returns<{ id: string; name: string }[]>()
      : Promise.resolve({ data: [] as { id: string; name: string }[] }),
  ]);

  const newest = new Map<string, Msg>();
  for (const m of msgs) if (m) newest.set(m.room === "circle" ? m.circle_id! : "everyone", m);
  const authorIds = [...new Set([...newest.values()].flatMap((m) => (m.author_id ? [m.author_id] : [])))];
  const { data: authors } = authorIds.length
    ? await supabase
        .from("members")
        .select("id, display_name")
        .in("id", authorIds)
        .returns<{ id: string; display_name: string }[]>()
    : { data: [] as { id: string; display_name: string }[] };
  const firstNameOf = new Map((authors ?? []).map((a) => [a.id, a.display_name.split(" ")[0]]));
  const circleName = new Map((circles ?? []).map((c) => [c.id, c.name]));

  const chats: NewChat[] = [];
  for (const [key, m] of newest) {
    const room = key === "everyone" ? "Pack chat" : circleName.get(key);
    if (!room) continue;
    chats.push({
      href: key === "everyone" ? "/chat" : `/circles/${key}`,
      room,
      who: m.author_id ? (firstNameOf.get(m.author_id) ?? null) : null,
      body: postPreview(m.body, m.photo_count),
      at: m.created_at,
    });
  }
  return chats.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

/**
 * For Basecamp: the newest trip reports this person can see, and the most
 * recent event (in the last two weeks) they checked in to that has no
 * report yet, to nudge them to write it.
 */
async function loadReports(meId: string, now: Date) {
  const supabase = await createClient();
  const since = new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000).toISOString();
  const [{ data: reports }, { data: attended }] = await Promise.all([
    supabase
      .from("trip_reports")
      .select(REPORT_CARD_COLUMNS)
      .order("created_at", { ascending: false })
      .limit(3)
      .returns<ReportCard[]>(),
    supabase
      .from("event_check_ins")
      .select("event_id")
      .eq("member_id", meId)
      .eq("attended", true)
      .returns<{ event_id: string }[]>(),
  ]);

  const attendedIds = (attended ?? []).map((a) => a.event_id);
  const [{ data: authors }, { data: recent }, { data: written }] = await Promise.all([
    supabase
      .from("members")
      .select("id, display_name, pack_name")
      .in("id", [...new Set((reports ?? []).flatMap((r) => (r.author_id ? [r.author_id] : [])))])
      .returns<{ id: string; display_name: string; pack_name: string | null }[]>(),
    attendedIds.length
      ? supabase
          .from("events")
          .select("id, title, starts_at")
          .in("id", attendedIds)
          .gte("starts_at", since)
          .lte("starts_at", now.toISOString())
          .order("starts_at", { ascending: false })
          .returns<{ id: string; title: string; starts_at: string }[]>()
      : Promise.resolve({ data: [] as { id: string; title: string; starts_at: string }[] }),
    attendedIds.length
      ? supabase.from("trip_reports").select("event_id").in("event_id", attendedIds).returns<{ event_id: string }[]>()
      : Promise.resolve({ data: [] as { event_id: string }[] }),
  ]);
  const hasReport = new Set((written ?? []).map((w) => w.event_id));
  const nameOf = new Map((authors ?? []).map((a) => [a.id, fullName(a)]));
  return {
    reports: (reports ?? []).map((r) => ({ ...r, author: r.author_id ? (nameOf.get(r.author_id) ?? null) : null })),
    toWrite: (recent ?? []).find((e) => !hasReport.has(e.id)) ?? null,
  };
}

/** Whether this person has checked in to an event: true, false or not yet. */
async function myCheckIn(eventId: string, meId: string): Promise<boolean | null> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("event_check_ins")
    .select("attended")
    .eq("event_id", eventId)
    .eq("member_id", meId)
    .maybeSingle<{ attended: boolean }>();
  return data?.attended ?? null;
}

// "Fri, Dec 4"
const todayFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: SITE_TIME_ZONE,
  weekday: "short",
  month: "short",
  day: "numeric",
});

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export default function HomePage() {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-6 px-4 py-6">
      <Suspense fallback={<p>Loading…</p>}>
        <Welcome />
      </Suspense>
    </main>
  );
}

async function Welcome() {
  const me = await requireMember();
  await connection();
  const now = new Date();
  const [upcoming, asking, due, newChats, { reports, toWrite }] = await Promise.all([
    loadUpcoming(me.id, now, 4),
    loadJoinRequests(me.id),
    loadCheckInsDue(me.id, now),
    loadNewChats(),
    loadReports(me.id, now),
  ]);
  const [next, ...later] = upcoming;
  // Once the next thing has started, its RSVP buttons become check-in.
  const nextStarted = next ? new Date(next.starts_at).getTime() <= now.getTime() : false;
  const nextCheckIn = nextStarted ? await myCheckIn(next.id, me.id) : null;
  const dueElsewhere = due.filter((e) => e.id !== next?.id);
  const thisWeek = upcoming.filter((e) => new Date(e.starts_at).getTime() - now.getTime() < WEEK_MS).length;
  const firstName = greetingName(me);

  return (
    <>
      <header className="flex items-end justify-between gap-3">
        <h1 className="font-hand text-[34px] leading-none font-bold [font-variation-settings:normal]">
          Hey {firstName},
        </h1>
        <p className="text-right text-[13px] text-muted">
          {todayFormatter.format(now)}
          <br />
          {thisWeek === 0 ? "Nothing this week" : thisWeek === 1 ? "1 thing this week" : `${thisWeek} things this week`}
        </p>
      </header>

      <InstallBanner />

      {asking.length > 0 && (
        <section className="flex flex-col gap-2 rounded-lg border border-blaze bg-card p-3">
          <h2 className="label">Asking to join</h2>
          <ul className="flex flex-col gap-1">
            {asking.slice(0, 5).map((r) => (
              <li key={`${r.circleId}:${r.memberId}`}>
                <Link href={`/circles/${r.circleId}`} className="underline">
                  {r.name} wants to join {r.circleName}
                </Link>
              </li>
            ))}
          </ul>
          {asking.length > 5 && (
            <Link href="/circles" className="text-sm font-semibold underline">
              {asking.length - 5} more
            </Link>
          )}
        </section>
      )}

      {newChats.length > 0 && (
        <section className="flex flex-col gap-2.5">
          <h2 className="label">New messages</h2>
          <ul className="flex flex-col divide-y divide-line rounded-lg border border-line bg-card">
            {newChats.map((c) => (
              <li key={c.href}>
                <Link href={c.href} className="flex min-h-14 items-center gap-3 px-3 py-2.5">
                  <NewDot />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="truncate font-semibold">{c.room}</span>
                      <span className="shrink-0 text-xs text-muted">{formatDay(c.at, now)}</span>
                    </span>
                    <span className="truncate text-sm text-muted">
                      {c.who && <span className="font-semibold">{c.who}: </span>}
                      {c.body}
                    </span>
                  </span>
                  <span className="text-muted" aria-hidden>
                    ›
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {dueElsewhere.length > 0 && (
        <section className="flex flex-col gap-3 rounded-lg border border-blaze bg-card p-3">
          <h2 className="label">Did you make it?</h2>
          {dueElsewhere.slice(0, 3).map((e) => (
            <div key={e.id} className="flex flex-col gap-2">
              <p>
                <Link href={`/events/${e.id}`} className="font-semibold underline">
                  {e.title}
                </Link>{" "}
                <span className="text-sm text-muted">{formatWhen(e.starts_at, e.ends_at, now)}</span>
              </p>
              <CheckInButtons eventId={e.id} memberId={me.id} current={null} />
            </div>
          ))}
          <p className="text-xs text-muted">Checking in counts for points.</p>
        </section>
      )}

      {next ? (
        <section className="flex flex-col gap-2.5">
          <h2 className="label">{nextStarted ? "Happening now" : "Next up"}</h2>
          <EventList events={[next]} now={now} />
          {nextStarted ? (
            <CheckInButtons eventId={next.id} memberId={me.id} current={nextCheckIn} />
          ) : (
            <RsvpButtons eventId={next.id} current={next.myStatus} />
          )}
        </section>
      ) : (
        <section className="flex flex-col gap-2.5">
          <h2 className="label">Next up</h2>
          <p className="text-muted">Nothing planned yet. Start something!</p>
        </section>
      )}

      {later.length > 0 && (
        <section className="flex flex-col gap-2.5">
          <h2 className="label">Coming up</h2>
          <EventList events={later} now={now} />
          <Link href="/events" className="self-start text-sm font-semibold underline">
            All events
          </Link>
        </section>
      )}

      {(reports.length > 0 || toWrite) && (
        <section className="flex flex-col gap-2.5">
          <h2 className="label">Trip reports</h2>
          {toWrite && (
            <Link
              href={`/reports/new?event=${toWrite.id}`}
              className="flex min-h-14 items-center gap-3 rounded-lg border border-blaze bg-card px-3 py-2.5"
            >
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="font-semibold">Write the trip report</span>
                <span className="truncate text-sm text-muted">
                  {toWrite.title} · {formatDay(toWrite.starts_at, now)}
                </span>
              </span>
              <span className="text-muted" aria-hidden>
                ›
              </span>
            </Link>
          )}
          {reports.length > 0 && (
            <ul className="flex flex-col divide-y divide-line rounded-lg border border-line bg-card">
              {reports.map((r) => (
                <li key={r.id}>
                  <Link href={`/reports/${r.id}`} className="flex min-h-14 items-center gap-3 px-3 py-2.5">
                    <span className="text-2xl" aria-hidden>
                      {EVENT_KINDS[r.kind].emoji}
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="flex items-center gap-2">
                        <span className="truncate font-semibold">{r.title}</span>
                        <UnreadDot place="report" id={r.id} />
                      </span>
                      <span className="truncate text-sm text-muted">
                        {r.author ?? "Someone"} · {formatDay(dayStartIso(r.trip_date), now)}
                        {r.place_name && ` · ${r.place_name}`}
                      </span>
                    </span>
                    <span className="text-muted" aria-hidden>
                      ›
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <Link href="/reports" className="self-start text-sm font-semibold underline">
            All trip reports
          </Link>
        </section>
      )}

      <Link
        href="/events/new"
        className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-blaze px-4 font-semibold text-on-blaze"
      >
        <PlusIcon />
        Plan something
      </Link>
    </>
  );
}
