import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import type { Metadata } from "next";
import { requireMember } from "@/lib/members";
import { createClient } from "@/lib/supabase/server";
import type { Circle } from "@/lib/circles";
import { EventList } from "../events/event-list";
import { loadUpcoming } from "../events/data";
import { ProfileForm } from "./profile-form";
import { LookPicker } from "@/components/theme";
import { DEFAULT_SETTINGS, SETTINGS_COLUMNS, type NotificationSettings } from "@/lib/notification-settings";
import { EmailSettings } from "./email-settings";
import { PushSettings } from "./push-settings";
import { AvatarEditor } from "@/components/avatar-editor";
import { avatarUrl } from "@/lib/avatars";

export const metadata: Metadata = { title: "Your profile" };

const heading = "label";

export default function ProfilePage() {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-6 px-4 py-6">
      <header className="flex items-center justify-between gap-4">
        <h1 className="display text-4xl">Your profile</h1>
      </header>
      <Suspense fallback={<p>Loading…</p>}>
        <ProfileContent />
      </Suspense>
    </main>
  );
}

type Profile = { phone: string | null; created_at: string };
type MyCircle = { is_manager: boolean; circles: Circle | null };

async function ProfileContent() {
  const me = await requireMember();
  await connection();
  const now = new Date();
  const supabase = await createClient();

  const [{ data: claims }, { data: profile }, { data: circleRows }, upcoming, { data: notifySettings }] = await Promise.all([
    supabase.auth.getClaims(),
    supabase.from("members").select("phone, created_at").eq("id", me.id).single<Profile>(),
    supabase
      .from("circle_members")
      .select("is_manager, circles(id, name, emoji, kind)")
      .eq("member_id", me.id)
      .returns<MyCircle[]>(),
    loadUpcoming(me.id, now),
    supabase
      .from("notification_settings")
      .select(SETTINGS_COLUMNS)
      .eq("member_id", me.id)
      .maybeSingle<NotificationSettings>(),
  ]);

  const email = typeof claims?.claims?.email === "string" ? claims.claims.email : null;
  const circles = (circleRows ?? [])
    .filter((r): r is MyCircle & { circles: Circle } => r.circles !== null)
    .sort((a, b) => Number(b.is_manager) - Number(a.is_manager) || a.circles.name.localeCompare(b.circles.name));
  const going = upcoming.filter((e) => e.myStatus === "going" || e.myStatus === "maybe");
  const since = profile
    ? new Date(profile.created_at).toLocaleDateString("en-US", { month: "long", year: "numeric" })
    : null;

  return (
    <>
      <section className="flex flex-col gap-3">
        <h2 className={heading}>Your photo</h2>
        <div className="rounded-md border border-line bg-card p-3">
          <AvatarEditor meId={me.id} name={me.display_name} url={avatarUrl(me.avatar_path)} />
          <p className="mt-3 text-xs text-muted">
            Everyone in the pack sees it: next to your name, your chat messages and your RSVPs.
          </p>
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className={heading}>About you</h2>
        <div className="rounded-md border border-line bg-card p-3">
          <ProfileForm name={me.display_name} packName={me.pack_name} phone={profile?.phone ?? null} />
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className={heading}>Look</h2>
        <LookPicker />
      </section>

      {/* Test notifications open #notifications. */}
      <section id="notifications" className="flex scroll-mt-20 flex-col gap-3">
        <h2 className={heading}>Phone notifications</h2>
        <div className="rounded-md border border-line bg-card p-3">
          <PushSettings settings={{ ...DEFAULT_SETTINGS, ...notifySettings }} />
        </div>
      </section>

      {/* Every notification email links here. */}
      <section id="emails" className="flex scroll-mt-20 flex-col gap-3">
        <h2 className={heading}>Emails</h2>
        <div className="rounded-md border border-line bg-card p-3">
          <EmailSettings settings={{ ...DEFAULT_SETTINGS, ...notifySettings }} />
        </div>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className={heading}>Account</h2>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-md border border-line bg-card p-3 text-sm">
          {email && (
            <>
              <dt className="text-muted">Signs in with</dt>
              <dd className="min-w-0 break-all">{email}</dd>
            </>
          )}
          <dt className="text-muted">Role</dt>
          <dd>{me.role === "admin" ? "Admin" : "Member"}</dd>
          {since && (
            <>
              <dt className="text-muted">In the pack since</dt>
              <dd>{since}</dd>
            </>
          )}
        </dl>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className={heading}>Your circles</h2>
        {circles.length === 0 ? (
          <p className="text-muted">
            You&apos;re not in any circles yet. <Link href="/circles" className="underline">See circles</Link>
          </p>
        ) : (
          <ul className="flex flex-col divide-y divide-line rounded-md border border-line bg-card">
            {circles.map(({ circles: c, is_manager }) => (
              <li key={c.id}>
                <Link href={`/circles/${c.id}`} className="flex items-center gap-3 p-3">
                  <span className="w-8 text-center text-2xl" aria-hidden>
                    {c.emoji ?? "◯"}
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-semibold">{c.name}</span>
                    <span className="text-xs text-muted">
                      {c.kind === "secret" ? "Secret" : "Open"}
                      {is_manager && " · You manage it"}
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
      </section>

      <section className="flex flex-col gap-2">
        <h2 className={heading}>You&apos;re going</h2>
        {going.length === 0 ? (
          <p className="text-muted">
            No RSVPs for upcoming events. <Link href="/events" className="underline">See events</Link>
          </p>
        ) : (
          <EventList events={going} now={now} />
        )}
      </section>

      <form action="/auth/signout" method="post">
        <button type="submit" className="min-h-11 rounded-md border border-line px-4">
          Sign out
        </button>
      </form>
    </>
  );
}
