import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { escapeHtml, notificationsLive, sendNotificationEmails, type Email } from "@/lib/email";
import { EVENT_COLUMNS, EVENT_KINDS, type EventRow } from "@/lib/events";
import { fullName } from "@/lib/names";
import { DEFAULT_SETTINGS, type NotificationSettings } from "@/lib/notification-settings";
import { addDays, dayStartIso, formatDay, formatTime, formatWhen, siteDay, weekdayOf } from "@/lib/time";

// Email notifications about events. Who gets one follows the same rule as
// who can see the event (Everyone, or only that circle's members), then each
// person's settings (notification_settings; no row means the defaults).
// The secret-key client is used because people's addresses live in the
// sign-in accounts; callers have already checked the person acting.
//
// Each sender catches its own errors: a failed email never breaks the page.

type Person = { id: string; email: string; name: string; settings: NotificationSettings };
type People = Map<string, Person>;
type Admin = SupabaseClient;

/** The live site's address for links in emails. */
function siteUrl(): string {
  const prod = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  if (process.env.VERCEL_ENV === "production" && prod) return `https://${prod}`;
  return process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
}

/** Active members with an email address, and their settings. */
async function loadPeople(admin: Admin): Promise<People> {
  const [{ data: members, error: mErr }, { data: settings, error: sErr }, { data: users, error: uErr }] =
    await Promise.all([
      admin
        .from("members")
        .select("id, display_name, pack_name")
        .eq("status", "active")
        .returns<{ id: string; display_name: string; pack_name: string | null }[]>(),
      admin
        .from("notification_settings")
        .select("member_id, new_events, event_changes, reminders")
        .returns<(NotificationSettings & { member_id: string })[]>(),
      // A few dozen accounts: one page covers everyone.
      admin.auth.admin.listUsers({ page: 1, perPage: 1000 }),
    ]);
  if (mErr || sErr || uErr) throw new Error(`loadPeople failed: ${(mErr ?? sErr ?? uErr)?.message}`);

  const emailOf = new Map(users.users.map((u) => [u.id, u.email ?? ""]));
  const settingsOf = new Map((settings ?? []).map((s) => [s.member_id, s]));
  const people: People = new Map();
  for (const m of members ?? []) {
    const email = emailOf.get(m.id);
    if (!email) continue;
    const s = settingsOf.get(m.id);
    people.set(m.id, {
      id: m.id,
      email,
      name: fullName(m),
      settings: s
        ? { new_events: s.new_events, event_changes: s.event_changes, reminders: s.reminders }
        : DEFAULT_SETTINGS,
    });
  }
  return people;
}

/** Circle id → its members' ids. */
async function loadCircleMembers(admin: Admin): Promise<Map<string, Set<string>>> {
  const { data, error } = await admin
    .from("circle_members")
    .select("circle_id, member_id")
    .returns<{ circle_id: string; member_id: string }[]>();
  if (error) throw new Error(`loadCircleMembers failed: ${error.message}`);
  const map = new Map<string, Set<string>>();
  for (const r of data ?? []) {
    if (!map.has(r.circle_id)) map.set(r.circle_id, new Set());
    map.get(r.circle_id)!.add(r.member_id);
  }
  return map;
}

function canSee(personId: string, circleId: string | null, circles: Map<string, Set<string>>): boolean {
  return circleId === null || (circles.get(circleId)?.has(personId) ?? false);
}

async function circleName(admin: Admin, circleId: string | null): Promise<string | null> {
  if (!circleId) return null;
  const { data } = await admin.from("circles").select("name").eq("id", circleId).maybeSingle<{ name: string }>();
  return data?.name ?? null;
}

// ---------------------------------------------------------------------------
// Email layout
// ---------------------------------------------------------------------------

type Line = { label: string; value: string };

function eventLines(e: EventRow, circle: string | null): Line[] {
  const lines: Line[] = [{ label: "When", value: formatWhen(e.starts_at, e.ends_at) }];
  if (e.location_name) lines.push({ label: "Where", value: e.location_name });
  const meetup = meetupText(e);
  if (meetup) lines.push({ label: "Meet", value: meetup });
  if (circle) lines.push({ label: "Who", value: `Only the ${circle} circle` });
  return lines;
}

function meetupText(e: Pick<EventRow, "meetup_name" | "meetup_at">): string | null {
  const parts = [e.meetup_name, e.meetup_at ? formatTime(e.meetup_at) : null].filter(Boolean);
  return parts.length ? parts.join(" at ") : null;
}

/**
 * One email in the site's plain style: an intro, label/value lines, an
 * optional paragraph, a button, and the footer about settings.
 */
function layout(opts: {
  to: string;
  subject: string;
  intro: string;
  lines?: Line[];
  extra?: string | null;
  link?: { href: string; label: string };
  sections?: { title: string; items: { title: string; when: string; href: string }[] }[];
}): Email {
  const settings = `${siteUrl()}/profile#emails`;
  const lines = opts.lines ?? [];
  const html = `<div style="font-family:system-ui,sans-serif;font-size:16px;line-height:1.5;color:#1a1f1a;max-width:560px">
<p>${escapeHtml(opts.intro)}</p>
${lines.length ? `<table style="border-collapse:collapse;margin:8px 0">${lines.map((l) => `<tr><td style="padding:2px 12px 2px 0;color:#5b6157;vertical-align:top">${escapeHtml(l.label)}</td><td style="padding:2px 0">${escapeHtml(l.value)}</td></tr>`).join("")}</table>` : ""}
${opts.extra ? `<p style="white-space:pre-line">${escapeHtml(opts.extra)}</p>` : ""}
${(opts.sections ?? []).map((s) => `<h3 style="margin:20px 0 6px;font-size:15px;text-transform:uppercase;letter-spacing:.06em;color:#5b6157">${escapeHtml(s.title)}</h3><ul style="padding-left:20px;margin:0">${s.items.map((i) => `<li style="margin:4px 0"><a href="${i.href}" style="color:#1e3a2b;font-weight:600">${escapeHtml(i.title)}</a><br><span style="color:#5b6157">${escapeHtml(i.when)}</span></li>`).join("")}</ul>`).join("")}
${opts.link ? `<p style="margin:20px 0"><a href="${opts.link.href}" style="display:inline-block;background:#d9541a;color:#fff;text-decoration:none;font-weight:600;padding:10px 18px;border-radius:6px">${escapeHtml(opts.link.label)}</a></p>` : ""}
<p style="margin-top:28px;font-size:13px;color:#5b6157">You're getting this because you're in the Wolfpack. <a href="${settings}" style="color:#5b6157">Choose which emails you get</a>.</p>
</div>`;

  const text = [
    opts.intro,
    "",
    ...lines.map((l) => `${l.label}: ${l.value}`),
    ...(opts.extra ? ["", opts.extra] : []),
    ...(opts.sections ?? []).flatMap((s) => ["", s.title.toUpperCase(), ...s.items.map((i) => `- ${i.title}, ${i.when}\n  ${i.href}`)]),
    ...(opts.link ? ["", `${opts.link.label}: ${opts.link.href}`] : []),
    "",
    `Choose which emails you get: ${settings}`,
  ].join("\n");

  return { to: opts.to, subject: opts.subject, html, text };
}

function kindWord(e: EventRow): string {
  return e.kind === "other" ? "event" : EVENT_KINDS[e.kind].label.toLowerCase();
}

function excerpt(s: string | null, max = 500): string | null {
  if (!s) return null;
  const t = s.trim();
  return t.length > max ? `${t.slice(0, max).trimEnd()}…` : t;
}

// ---------------------------------------------------------------------------
// Right away: new, changed, cancelled
// ---------------------------------------------------------------------------

/** "Air Wolf posted a hike": to everyone who can see it and wants each new event. */
export async function notifyNewEvent(eventId: string, actorId: string): Promise<void> {
  try {
    const admin = createAdminClient();
    const { data: e } = await admin.from("events").select(EVENT_COLUMNS).eq("id", eventId).maybeSingle<EventRow>();
    if (!e) return;
    const [people, circles, circle] = await Promise.all([
      loadPeople(admin),
      loadCircleMembers(admin),
      circleName(admin, e.circle_id),
    ]);
    const poster = people.get(actorId)?.name ?? "Someone";
    const href = `${siteUrl()}/events/${e.id}`;

    const emails = [...people.values()]
      .filter((p) => p.id !== actorId && p.settings.new_events === "each" && canSee(p.id, e.circle_id, circles))
      .map((p) =>
        layout({
          to: p.email,
          subject: `New ${kindWord(e)}: ${e.title} · ${formatDay(e.starts_at)}`,
          intro: `${poster} posted a ${kindWord(e)}: ${e.title}`,
          lines: eventLines(e, circle),
          extra: excerpt(e.description),
          link: { href, label: "See it and RSVP" },
        }),
      );
    await sendNotificationEmails(emails);
  } catch (err) {
    console.error("notifyNewEvent failed", err);
  }
}

/** What changed that people would want to hear about: time, place, meetup. */
export function describeChanges(before: EventRow, after: EventRow): Line[] {
  const changes: Line[] = [];
  if (before.starts_at !== after.starts_at || before.ends_at !== after.ends_at) {
    changes.push({
      label: "When",
      value: `${formatWhen(after.starts_at, after.ends_at)} (was ${formatWhen(before.starts_at, before.ends_at)})`,
    });
  }
  if ((before.location_name ?? "") !== (after.location_name ?? "")) {
    changes.push({
      label: "Where",
      value: `${after.location_name ?? "No place set"} (was ${before.location_name ?? "not set"})`,
    });
  } else if (before.lat !== after.lat || before.lng !== after.lng) {
    changes.push({ label: "Where", value: "The map pin moved" });
  }
  const meetBefore = meetupText(before);
  const meetAfter = meetupText(after);
  if (meetBefore !== meetAfter) {
    changes.push({ label: "Meet", value: `${meetAfter ?? "No meetup"} (was ${meetBefore ?? "none"})` });
  } else if (before.meetup_lat !== after.meetup_lat || before.meetup_lng !== after.meetup_lng) {
    changes.push({ label: "Meet", value: "The meetup pin moved" });
  }
  return changes;
}

/** To people who said "I'm in" or "Maybe", when the time, place or meetup changed. */
export async function notifyEventChanged(before: EventRow, after: EventRow, actorId: string): Promise<void> {
  try {
    const changes = describeChanges(before, after);
    if (changes.length === 0) return;
    const admin = createAdminClient();
    const [people, circles, { data: rsvps }] = await Promise.all([
      loadPeople(admin),
      loadCircleMembers(admin),
      admin
        .from("event_rsvps")
        .select("member_id")
        .eq("event_id", after.id)
        .in("status", ["going", "maybe"])
        .returns<{ member_id: string }[]>(),
    ]);
    const who = people.get(actorId)?.name ?? "Someone";
    const href = `${siteUrl()}/events/${after.id}`;

    const emails = (rsvps ?? [])
      .map((r) => people.get(r.member_id))
      .filter((p): p is Person => !!p && p.id !== actorId && p.settings.event_changes && canSee(p.id, after.circle_id, circles))
      .map((p) =>
        layout({
          to: p.email,
          subject: `Changed: ${after.title} · ${formatDay(after.starts_at)}`,
          intro: `${who} changed ${after.title}. Here's what's different:`,
          lines: changes,
          link: { href, label: "See the event" },
        }),
      );
    await sendNotificationEmails(emails);
  } catch (err) {
    console.error("notifyEventChanged failed", err);
  }
}

/**
 * To people who said "I'm in" or "Maybe" to a deleted event. The caller
 * reads the event and its RSVPs before deleting, since they go with it.
 */
export async function notifyEventCancelled(
  e: EventRow,
  rsvpMemberIds: string[],
  actorId: string,
): Promise<void> {
  try {
    if (rsvpMemberIds.length === 0) return;
    const admin = createAdminClient();
    const people = await loadPeople(admin);
    const who = people.get(actorId)?.name ?? "Someone";

    const emails = rsvpMemberIds
      .map((id) => people.get(id))
      .filter((p): p is Person => !!p && p.id !== actorId && p.settings.event_changes)
      .map((p) =>
        layout({
          to: p.email,
          subject: `Cancelled: ${e.title} · ${formatDay(e.starts_at)}`,
          intro: `${who} cancelled ${e.title}. It's off.`,
          lines: [{ label: "Was", value: formatWhen(e.starts_at, e.ends_at) }],
          link: { href: `${siteUrl()}/events`, label: "See other events" },
        }),
      );
    await sendNotificationEmails(emails);
  } catch (err) {
    console.error("notifyEventCancelled failed", err);
  }
}

// ---------------------------------------------------------------------------
// Once a day: reminders, and the Monday roundup
// ---------------------------------------------------------------------------

/**
 * Marks scheduled emails as sent and returns the member ids that weren't
 * already marked, so a job that runs twice sends each email once.
 */
async function claim(admin: Admin, kind: "reminder" | "weekly", key: string, memberIds: string[]): Promise<Set<string>> {
  if (memberIds.length === 0) return new Set();
  // Off the live site nothing is really sent, so nothing is marked either:
  // a test run must not use up tomorrow's real reminder.
  if (!notificationsLive()) return new Set(memberIds);
  const { data, error } = await admin
    .from("notifications_sent")
    .upsert(
      memberIds.map((member_id) => ({ kind, member_id, key })),
      { onConflict: "kind,member_id,key", ignoreDuplicates: true },
    )
    .select("member_id")
    .returns<{ member_id: string }[]>();
  if (error) throw new Error(`claim failed: ${error.message}`);
  return new Set((data ?? []).map((r) => r.member_id));
}

type DailyResult = { reminders: number; weekly: number };

/** The daily job: reminders for tomorrow's events, and on Mondays the roundup. */
export async function sendDailyEmails(now = new Date()): Promise<DailyResult> {
  const admin = createAdminClient();
  const [people, circles] = await Promise.all([loadPeople(admin), loadCircleMembers(admin)]);
  const today = siteDay(now);
  const result: DailyResult = { reminders: 0, weekly: 0 };

  // Reminders: events starting tomorrow (site time), to everyone who's in.
  const tomorrow = addDays(today, 1);
  const { data: events, error } = await admin
    .from("events")
    .select(EVENT_COLUMNS)
    .gte("starts_at", dayStartIso(tomorrow))
    .lt("starts_at", dayStartIso(addDays(tomorrow, 1)))
    .returns<EventRow[]>();
  if (error) throw new Error(`reminders: events failed: ${error.message}`);

  for (const e of events ?? []) {
    const { data: rsvps } = await admin
      .from("event_rsvps")
      .select("member_id")
      .eq("event_id", e.id)
      .eq("status", "going")
      .returns<{ member_id: string }[]>();
    const wanting = (rsvps ?? [])
      .map((r) => people.get(r.member_id))
      .filter((p): p is Person => !!p && p.settings.reminders && canSee(p.id, e.circle_id, circles));
    const claimed = await claim(admin, "reminder", `${e.id}:${tomorrow}`, wanting.map((p) => p.id));
    const circle = await circleName(admin, e.circle_id);
    const emails = wanting
      .filter((p) => claimed.has(p.id))
      .map((p) =>
        layout({
          to: p.email,
          subject: `Tomorrow: ${e.title} at ${formatTime(e.meetup_at ?? e.starts_at)}`,
          intro: `Reminder: you're in for ${e.title} tomorrow.`,
          lines: eventLines(e, circle),
          link: { href: `${siteUrl()}/events/${e.id}`, label: "See the event" },
        }),
      );
    result.reminders += await sendNotificationEmails(emails);
  }

  // The Monday roundup, for people who chose it instead of an email each.
  if (weekdayOf(today) === 1) {
    const weekly = [...people.values()].filter((p) => p.settings.new_events === "weekly");
    if (weekly.length > 0) {
      const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
      const twoWeeks = dayStartIso(addDays(today, 15));
      const { data: upcoming, error: upErr } = await admin
        .from("events")
        .select(`${EVENT_COLUMNS}, created_at`)
        .gte("starts_at", now.toISOString())
        .order("starts_at")
        .returns<(EventRow & { created_at: string })[]>();
      if (upErr) throw new Error(`weekly: events failed: ${upErr.message}`);

      const claimed = await claim(admin, "weekly", today, weekly.map((p) => p.id));
      const emails: Email[] = [];
      for (const p of weekly.filter((w) => claimed.has(w.id))) {
        const visible = (upcoming ?? []).filter((e) => canSee(p.id, e.circle_id, circles));
        const item = (e: EventRow) => ({
          title: e.title,
          when: formatWhen(e.starts_at, e.ends_at),
          href: `${siteUrl()}/events/${e.id}`,
        });
        const fresh = visible.filter((e) => e.created_at >= weekAgo);
        const soon = visible.filter((e) => e.created_at < weekAgo && e.starts_at < twoWeeks);
        if (fresh.length === 0 && soon.length === 0) continue;
        const sections = [];
        if (fresh.length) sections.push({ title: "New this week", items: fresh.map(item) });
        if (soon.length) sections.push({ title: "Coming up", items: soon.map(item) });
        emails.push(
          layout({
            to: p.email,
            subject: fresh.length
              ? `This week in the Wolfpack: ${fresh.length} new ${fresh.length === 1 ? "event" : "events"}`
              : "This week in the Wolfpack",
            intro: "Here's what's happening in the pack.",
            sections,
            link: { href: `${siteUrl()}/events`, label: "See all events" },
          }),
        );
      }
      result.weekly = await sendNotificationEmails(emails);
    }
  }

  return result;
}
