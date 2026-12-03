import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { requireMember } from "@/lib/members";
import { devSwitcherEnabled } from "@/lib/dev";
import { EventList } from "./events/event-list";
import { loadUpcoming } from "./events/data";
import { createClient } from "@/lib/supabase/server";
import type { JoinRequest } from "@/lib/circles";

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
      .select("id, display_name")
      .in("id", [...new Set(requests.map((r) => r.member_id))])
      .eq("status", "active")
      .returns<{ id: string; display_name: string }[]>(),
    supabase
      .from("circles")
      .select("id, name")
      .in("id", [...new Set(requests.map((r) => r.circle_id))])
      .returns<{ id: string; name: string }[]>(),
  ]);
  const nameOf = new Map((people ?? []).map((p) => [p.id, p.display_name]));
  const circleOf = new Map((circles ?? []).map((c) => [c.id, c.name]));
  return requests.flatMap((r) => {
    const name = nameOf.get(r.member_id);
    const circleName = circleOf.get(r.circle_id);
    return name && circleName ? [{ circleId: r.circle_id, memberId: r.member_id, name, circleName }] : [];
  });
}

const navButton =
  "inline-flex min-h-11 items-center rounded-md bg-forest px-4 font-semibold text-on-forest";

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-xl flex-col gap-6 px-4 py-6">
      <h1 className="text-3xl font-black uppercase tracking-wide">Wolfpack</h1>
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
  const [upcoming, asking] = await Promise.all([loadUpcoming(me.id, now, 3), loadJoinRequests(me.id)]);

  return (
    <>
      <p className="text-xl">Hey {me.display_name}.</p>

      {asking.length > 0 && (
        <section className="flex flex-col gap-2 rounded-md border border-blaze bg-card p-3">
          <h2 className="text-sm font-bold uppercase tracking-wider text-muted">Asking to join</h2>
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

      <section className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-sm font-bold uppercase tracking-wider text-muted">Coming up</h2>
          <Link href="/events/new" className="text-sm font-semibold underline">
            New event
          </Link>
        </div>
        {upcoming.length === 0 ? (
          <p className="text-muted">Nothing planned yet.</p>
        ) : (
          <EventList events={upcoming} now={now} />
        )}
      </section>

      <nav className="flex flex-wrap gap-3">
        <Link href="/events" className={navButton}>
          Events
        </Link>
        <Link href="/spots" className={navButton}>
          Spots
        </Link>
        <Link href="/chat" className={navButton}>
          Chat
        </Link>
        <Link href="/circles" className={navButton}>
          Circles
        </Link>
        <Link href="/members" className={navButton}>
          {me.role === "admin" ? "Members & invites" : "Members"}
        </Link>
        <Link href="/profile" className={navButton}>
          Profile
        </Link>
        {devSwitcherEnabled && (
          <Link href="/dev/switch" className="inline-flex min-h-11 items-center rounded-md border border-blaze px-4 font-semibold">
            Switch account (dev)
          </Link>
        )}
        <form action="/auth/signout" method="post">
          <button type="submit" className="min-h-11 rounded-md border border-line px-4">
            Sign out
          </button>
        </form>
      </nav>
    </>
  );
}
