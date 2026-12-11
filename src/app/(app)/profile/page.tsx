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
import { LookName, LookPicker } from "@/components/theme";
import {
  DEFAULT_SETTINGS,
  NEW_EVENTS_CHOICES,
  PUSH_CHOICES,
  SETTINGS_COLUMNS,
  type NotificationSettings,
} from "@/lib/notification-settings";
import { EmailSettings } from "./email-settings";
import { PushSettings } from "./push-settings";
import { Fold } from "@/components/fold";
import { AvatarEditor } from "@/components/avatar-editor";
import { avatarUrl } from "@/lib/avatars";
import { fullName } from "@/lib/names";

export const metadata: Metadata = { title: "Your profile" };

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
  const settings = { ...DEFAULT_SETTINGS, ...notifySettings };
  const role = me.role === "admin" ? "Admin" : "Member";

  // The line under each card's title: what's inside, at a glance.
  const pushOn = PUSH_CHOICES.filter((c) => settings[c.name]).length;
  const newEvents = NEW_EVENTS_CHOICES.find((c) => c.value === settings.new_events)?.label ?? "";
  const summary = {
    photo: me.avatar_path ? "Shown next to your name" : "None yet",
    about: [fullName(me), profile?.phone ?? "No phone number"].join(" · "),
    push: pushOn === 0 ? "All off" : pushOn === PUSH_CHOICES.length ? "All on" : `${pushOn} of ${PUSH_CHOICES.length} on`,
    emails: `New events: ${newEvents.charAt(0).toLowerCase()}${newEvents.slice(1)}`,
    account: [email, role].filter(Boolean).join(" · "),
    circles: circles.length === 0 ? "None yet" : circles.map((c) => c.circles.name).join(", "),
    going: going.length === 0 ? "Nothing coming up" : `${going.length} coming up`,
  };

  return (
    <>
      <div className="flex flex-col gap-3">
        <Fold card title="Your photo" summary={summary.photo}>
          <AvatarEditor meId={me.id} name={me.display_name} url={avatarUrl(me.avatar_path)} />
          <p className="text-xs text-muted">
            Everyone in the pack sees it: next to your name, your chat messages and your RSVPs.
          </p>
        </Fold>

        <Fold card title="About you" summary={summary.about}>
          <ProfileForm name={me.display_name} packName={me.pack_name} phone={profile?.phone ?? null} />
        </Fold>

        <Fold card title="Look" summary={<LookName />}>
          <LookPicker />
        </Fold>

        {/* Test notifications open #notifications. */}
        <Fold card id="notifications" title="Phone notifications" summary={summary.push}>
          <PushSettings settings={settings} />
        </Fold>

        {/* Every notification email links here. */}
        <Fold card id="emails" title="Emails" summary={summary.emails}>
          <EmailSettings settings={settings} />
        </Fold>

        <Fold card title="Account" summary={summary.account}>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            {email && (
              <>
                <dt className="text-muted">Signs in with</dt>
                <dd className="min-w-0 break-all">{email}</dd>
              </>
            )}
            <dt className="text-muted">Role</dt>
            <dd>{role}</dd>
            {since && (
              <>
                <dt className="text-muted">In the pack since</dt>
                <dd>{since}</dd>
              </>
            )}
          </dl>
        </Fold>

        <Fold card title="Your circles" summary={summary.circles}>
          {circles.length === 0 ? (
            <p className="text-muted">
              You&apos;re not in any circles yet. <Link href="/circles" className="underline">See circles</Link>
            </p>
          ) : (
            <ul className="-my-2 flex flex-col divide-y divide-line">
              {circles.map(({ circles: c, is_manager }) => (
                <li key={c.id}>
                  <Link href={`/circles/${c.id}`} className="flex items-center gap-3 py-2.5">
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
        </Fold>

        <Fold card title={<>You&apos;re going</>} summary={summary.going}>
          {going.length === 0 ? (
            <p className="text-muted">
              No RSVPs for upcoming events. <Link href="/events" className="underline">See events</Link>
            </p>
          ) : (
            <EventList events={going} now={now} />
          )}
        </Fold>
      </div>

      <form action="/auth/signout" method="post">
        <button type="submit" className="min-h-11 rounded-md border border-line px-4">
          Sign out
        </button>
      </form>
    </>
  );
}
