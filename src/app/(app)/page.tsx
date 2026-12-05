import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { requireMember } from "@/lib/members";
import { EventList } from "./events/event-list";
import { RsvpButtons } from "./events/[id]/rsvp-buttons";
import { CheckInButtons } from "./events/[id]/check-in-buttons";
import { loadCheckInsDue } from "@/lib/points-server";
import { formatWhen } from "@/lib/time";
import { PlusIcon } from "@/components/icons";
import { InstallBanner } from "@/components/install-app";
import { SITE_TIME_ZONE } from "@/lib/time";
import { loadUpcoming } from "./events/data";
import { createClient } from "@/lib/supabase/server";
import type { JoinRequest } from "@/lib/circles";
import { fullName, greetingName } from "@/lib/names";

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
  const [upcoming, asking, due] = await Promise.all([
    loadUpcoming(me.id, now, 4),
    loadJoinRequests(me.id),
    loadCheckInsDue(me.id, now),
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
