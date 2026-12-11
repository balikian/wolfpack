import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { INVITES_ADDRESS, escapeHtml, fromName, notificationsLive, sendNotificationEmails, type Email } from "@/lib/email";
import { EVENT_COLUMNS, EVENT_KINDS, eventEndMs, type EventRow, type RsvpStatus } from "@/lib/events";
import { fullName } from "@/lib/names";
import { DEFAULT_SETTINGS, SETTINGS_COLUMNS, type NotificationSettings } from "@/lib/notification-settings";
import { clip, sendPush } from "@/lib/push";
import { postPreview, type ChatMessage } from "@/lib/chat-types";
import { addDays, dayStartIso, formatDay, formatTime, formatWhen, siteDay, weekdayOf } from "@/lib/time";

// Notifications about events and chat, by email and push. Who gets one
// follows the same rule as who can see the thing (Everyone, or only that
// circle's members), then each person's settings (notification_settings;
// no row means the defaults). The secret-key client is used because
// people's addresses and devices are private; callers have already checked
// the person acting.
//
// Each sender catches its own errors: a failed email never breaks the page.

/** `name` is "Real (Pack)"; `short` is the pack name, or the real name. */
type Person = { id: string; email: string; name: string; short: string; settings: NotificationSettings };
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
        .select(`member_id, ${SETTINGS_COLUMNS}`)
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
      short: m.pack_name || m.display_name,
      settings: s ? { ...DEFAULT_SETTINGS, ...withoutId(s) } : DEFAULT_SETTINGS,
    });
  }
  return people;
}

function withoutId<T extends { member_id: string }>({ member_id: _, ...rest }: T): Omit<T, "member_id"> {
  void _;
  return rest;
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
  /** For guests: why they're getting it, and their link for stopping these emails. */
  guest?: { token: string | null; reason: string };
}): Email {
  const settings = `${siteUrl()}/profile#emails`;
  const stop = opts.guest?.token ? `${siteUrl()}/g/${opts.guest.token}/stop` : null;
  const lines = opts.lines ?? [];
  const html = `<div style="font-family:system-ui,sans-serif;font-size:16px;line-height:1.5;color:#1a1f1a;max-width:560px">
<p>${escapeHtml(opts.intro)}</p>
${lines.length ? `<table style="border-collapse:collapse;margin:8px 0">${lines.map((l) => `<tr><td style="padding:2px 12px 2px 0;color:#5b6157;vertical-align:top">${escapeHtml(l.label)}</td><td style="padding:2px 0">${escapeHtml(l.value)}</td></tr>`).join("")}</table>` : ""}
${opts.extra ? `<p style="white-space:pre-line">${escapeHtml(opts.extra)}</p>` : ""}
${(opts.sections ?? []).map((s) => `<h3 style="margin:20px 0 6px;font-size:15px;text-transform:uppercase;letter-spacing:.06em;color:#5b6157">${escapeHtml(s.title)}</h3><ul style="padding-left:20px;margin:0">${s.items.map((i) => `<li style="margin:4px 0"><a href="${i.href}" style="color:#1e3a2b;font-weight:600">${escapeHtml(i.title)}</a><br><span style="color:#5b6157">${escapeHtml(i.when)}</span></li>`).join("")}</ul>`).join("")}
${opts.link ? `<p style="margin:20px 0"><a href="${opts.link.href}" style="display:inline-block;background:#d9541a;color:#fff;text-decoration:none;font-weight:600;padding:10px 18px;border-radius:6px">${escapeHtml(opts.link.label)}</a></p>` : ""}
<p style="margin-top:28px;font-size:13px;color:#5b6157">${opts.guest ? `${escapeHtml(opts.guest.reason)}${stop ? ` <a href="${stop}" style="color:#5b6157">Stop these emails</a>.` : ""}` : `You're getting this because you're in the Wolfpack. <a href="${settings}" style="color:#5b6157">Choose which emails you get</a>.`}</p>
</div>`;

  const text = [
    opts.intro,
    "",
    ...lines.map((l) => `${l.label}: ${l.value}`),
    ...(opts.extra ? ["", opts.extra] : []),
    ...(opts.sections ?? []).flatMap((s) => ["", s.title.toUpperCase(), ...s.items.map((i) => `- ${i.title}, ${i.when}\n  ${i.href}`)]),
    ...(opts.link ? ["", `${opts.link.label}: ${opts.link.href}`] : []),
    "",
    opts.guest ? `${opts.guest.reason}${stop ? `
Stop these emails: ${stop}` : ""}` : `Choose which emails you get: ${settings}`,
  ].join("\n");

  return {
    to: opts.to,
    subject: opts.subject,
    html,
    text,
    ...(opts.guest?.token ? { unsubscribeUrl: `${siteUrl()}/g/${opts.guest.token}/unsubscribe` } : {}),
  };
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
    const pushes = [...people.values()]
      .filter((p) => p.id !== actorId && p.settings.push_new_events && canSee(p.id, e.circle_id, circles))
      .map((p) => ({
        memberId: p.id,
        message: {
          title: `New ${kindWord(e)}: ${e.title}`,
          body: `${formatWhen(e.starts_at, e.ends_at)} · from ${poster}`,
          url: `/events/${e.id}`,
          tag: `event-${e.id}`,
        },
      }));
    await Promise.all([sendNotificationEmails(emails), sendPush(pushes)]);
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

    const coming = (rsvps ?? [])
      .map((r) => people.get(r.member_id))
      .filter((p): p is Person => !!p && p.id !== actorId && canSee(p.id, after.circle_id, circles));
    const pushes = coming
      .filter((p) => p.settings.push_event_changes)
      .map((p) => ({
        memberId: p.id,
        message: {
          title: `Changed: ${after.title}`,
          body: clip(changes.map((c) => `${c.label}: ${c.value}`).join(" · "), 180),
          url: `/events/${after.id}`,
          tag: `event-${after.id}`,
        },
      }));
    const emails = coming
      .filter((p) => p.settings.event_changes)
      .map((p) =>
        layout({
          to: p.email,
          subject: `Changed: ${after.title} · ${formatDay(after.starts_at)}`,
          intro: `${who} changed ${after.title}. Here's what's different:`,
          lines: changes,
          link: { href, label: "See the event" },
        }),
      );
    await Promise.all([sendNotificationEmails(emails), sendPush(pushes), emailGuestsChanged(admin, after, changes, who)]);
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
  guests: GuestContact[] = [],
): Promise<void> {
  try {
    if (rsvpMemberIds.length === 0 && guests.length === 0) return;
    const admin = createAdminClient();
    const people = await loadPeople(admin);
    const who = people.get(actorId)?.name ?? "Someone";

    const coming = rsvpMemberIds
      .map((id) => people.get(id))
      .filter((p): p is Person => !!p && p.id !== actorId);
    const pushes = coming
      .filter((p) => p.settings.push_event_changes)
      .map((p) => ({
        memberId: p.id,
        message: {
          title: `Cancelled: ${e.title}`,
          body: `${formatWhen(e.starts_at, e.ends_at)} is off. ${who} cancelled it.`,
          url: "/events",
          tag: `event-${e.id}`,
        },
      }));
    const emails = coming
      .filter((p) => p.settings.event_changes)
      .map((p) =>
        layout({
          to: p.email,
          subject: `Cancelled: ${e.title} · ${formatDay(e.starts_at)}`,
          intro: `${who} cancelled ${e.title}. It's off.`,
          lines: [{ label: "Was", value: formatWhen(e.starts_at, e.ends_at) }],
          link: { href: `${siteUrl()}/events`, label: "See other events" },
        }),
      );
    // Guests have no event page left to visit.
    for (const g of guests) {
      emails.push(
        layout({
          to: g.email,
          subject: `Cancelled: ${e.title} · ${formatDay(e.starts_at)}`,
          intro: `${who.split(" ")[0]} cancelled ${e.title}. It's off.`,
          lines: [{ label: "Was", value: formatWhen(e.starts_at, e.ends_at) }],
          // No stop link: the guest list went with the event.
          guest: { token: null, reason: GUEST_REASON(e.title) },
        }),
      );
    }
    await Promise.all([sendNotificationEmails(emails), sendPush(pushes)]);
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

type DailyResult = { reminders: number; weekly: number; checkIns: number };

/**
 * The daily job: reminders for tomorrow's events, a check-in nudge for
 * yesterday's, and on Mondays the roundup.
 */
export async function sendDailyEmails(now = new Date()): Promise<DailyResult> {
  const admin = createAdminClient();
  const [people, circles] = await Promise.all([loadPeople(admin), loadCircleMembers(admin)]);
  const today = siteDay(now);
  const result: DailyResult = { reminders: 0, weekly: 0, checkIns: 0 };

  result.checkIns = await sendCheckInNudges(admin, people, circles, today);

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
    // One claim covers both the email and the push for each person.
    const wanting = (rsvps ?? [])
      .map((r) => people.get(r.member_id))
      .filter(
        (p): p is Person =>
          !!p && (p.settings.reminders || p.settings.push_reminders) && canSee(p.id, e.circle_id, circles),
      );
    const claimed = await claim(admin, "reminder", `${e.id}:${tomorrow}`, wanting.map((p) => p.id));
    const circle = await circleName(admin, e.circle_id);
    const mine = wanting.filter((p) => claimed.has(p.id));
    const when = formatTime(e.meetup_at ?? e.starts_at);
    await sendPush(
      mine
        .filter((p) => p.settings.push_reminders)
        .map((p) => ({
          memberId: p.id,
          message: {
            title: `Tomorrow: ${e.title}`,
            body: e.meetup_at && e.meetup_name ? `Meet at ${e.meetup_name}, ${when}` : `${when}${e.location_name ? ` · ${e.location_name}` : ""}`,
            url: `/events/${e.id}`,
            tag: `event-${e.id}`,
          },
        })),
    );
    const emails = mine
      .filter((p) => p.settings.reminders)
      .map((p) =>
        layout({
          to: p.email,
          subject: `Tomorrow: ${e.title} at ${when}`,
          intro: `Reminder: you're in for ${e.title} tomorrow.`,
          lines: eventLines(e, circle),
          link: { href: `${siteUrl()}/events/${e.id}`, label: "See the event" },
        }),
      );
    result.reminders += await sendNotificationEmails(emails);
    result.reminders += await remindGuests(admin, e);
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

/**
 * "Did you make it?": a push the morning after an event ends, to whoever
 * said I'm in or Maybe and hasn't checked in. Check-in stays open 48 hours
 * after the end, so there's a day or more left. Push only, for people with
 * reminders on. Returns how many were sent.
 */
async function sendCheckInNudges(
  admin: Admin,
  people: People,
  circles: Map<string, Set<string>>,
  today: string,
): Promise<number> {
  const yesterdayStart = Date.parse(dayStartIso(addDays(today, -1)));
  const todayStart = Date.parse(dayStartIso(today));
  // Trips can run a couple of weeks, so look back that far for starts.
  const { data: events, error } = await admin
    .from("events")
    .select(EVENT_COLUMNS)
    .gte("starts_at", dayStartIso(addDays(today, -16)))
    .lt("starts_at", dayStartIso(today))
    .returns<EventRow[]>();
  if (error) throw new Error(`check-ins: events failed: ${error.message}`);

  let sent = 0;
  for (const e of (events ?? []).filter((ev) => {
    const end = eventEndMs(ev);
    return end >= yesterdayStart && end < todayStart;
  })) {
    const [{ data: rsvps }, { data: done }] = await Promise.all([
      admin
        .from("event_rsvps")
        .select("member_id")
        .eq("event_id", e.id)
        .in("status", ["going", "maybe"])
        .returns<{ member_id: string }[]>(),
      admin.from("event_check_ins").select("member_id").eq("event_id", e.id).returns<{ member_id: string }[]>(),
    ]);
    const checked = new Set((done ?? []).map((d) => d.member_id));
    const wanting = (rsvps ?? [])
      .filter((r) => !checked.has(r.member_id))
      .map((r) => people.get(r.member_id))
      .filter((p): p is Person => !!p && p.settings.push_reminders && canSee(p.id, e.circle_id, circles));
    const claimed = await claim(admin, "reminder", `${e.id}:check-in`, wanting.map((p) => p.id));
    const mine = wanting.filter((p) => claimed.has(p.id));
    await sendPush(
      mine.map((p) => ({
        memberId: p.id,
        message: {
          title: `Did you make it to ${e.title}?`,
          body: "Check in for your points before check-in closes.",
          url: `/events/${e.id}`,
          tag: `event-${e.id}`,
        },
      })),
    );
    sent += mine.length;
  }
  return sent;
}

// ---------------------------------------------------------------------------
// Chat: push only (an email per message would be too much)
// ---------------------------------------------------------------------------

/**
 * A new chat message, pushed to the room's people who want it: the circle's
 * members, the people going to the event (I'm in or Maybe), or everyone for
 * the Pack chat. Notifications from one room replace each other on a phone.
 */
export async function notifyChatMessage(m: ChatMessage, authorId: string): Promise<void> {
  try {
    const admin = createAdminClient();
    const people = await loadPeople(admin);
    const author = people.get(authorId)?.short ?? "Someone";
    const body = clip(postPreview(m.body, m.photo_count));

    let title: string;
    let url: string;
    let tag: string;
    let to: Person[];
    if (m.room === "circle" && m.circle_id) {
      const [{ data: rows }, name] = await Promise.all([
        admin.from("circle_members").select("member_id").eq("circle_id", m.circle_id).returns<{ member_id: string }[]>(),
        circleName(admin, m.circle_id),
      ]);
      title = `${author} in ${name ?? "your circle"}`;
      url = `/circles/${m.circle_id}#chat`;
      tag = `chat-circle-${m.circle_id}`;
      to = (rows ?? []).map((r) => people.get(r.member_id)).filter((p): p is Person => !!p && p.settings.push_chat_circles);
    } else if (m.room === "event" && m.event_id) {
      const [{ data: event }, { data: rsvps }, circles] = await Promise.all([
        admin.from("events").select("title, circle_id").eq("id", m.event_id).maybeSingle<{ title: string; circle_id: string | null }>(),
        admin
          .from("event_rsvps")
          .select("member_id")
          .eq("event_id", m.event_id)
          .in("status", ["going", "maybe"])
          .returns<{ member_id: string }[]>(),
        loadCircleMembers(admin),
      ]);
      if (!event) return;
      title = `${author} · ${event.title}`;
      url = `/events/${m.event_id}#chat`;
      tag = `chat-event-${m.event_id}`;
      to = (rsvps ?? [])
        .map((r) => people.get(r.member_id))
        .filter((p): p is Person => !!p && p.settings.push_chat_events && canSee(p.id, event.circle_id, circles));
    } else {
      title = `${author} in Pack chat`;
      url = "/chat";
      tag = "chat-everyone";
      to = [...people.values()].filter((p) => p.settings.push_chat_everyone);
    }

    await sendPush(
      to.filter((p) => p.id !== authorId).map((p) => ({ memberId: p.id, message: { title, body, url, tag } })),
    );
  } catch (err) {
    console.error("notifyChatMessage failed", err);
  }
}

// ---------------------------------------------------------------------------
// Carpools: push only, to the people in the car
// ---------------------------------------------------------------------------

export type CarpoolChange =
  /** Someone took a seat: tell the driver. */
  | { kind: "seat-taken"; carId: string; riderId: string }
  /** Someone gave up their seat: tell the driver. */
  | { kind: "seat-given-up"; carId: string; riderId: string }
  /** The driver (or an admin) took someone out: tell them. */
  | { kind: "rider-removed"; eventId: string; driverId: string; riderId: string }
  /** The car is off: tell its riders. */
  | { kind: "car-cancelled"; eventId: string; driverId: string; riderIds: string[] }
  /** Where or when it leaves changed: tell its riders. */
  | { kind: "car-changed"; carId: string };

type CarInfo = {
  event_id: string;
  driver_id: string;
  seats: number;
  leaving_from: string | null;
  leaving_at: string | null;
};

/**
 * Pushes a carpool change to whoever it affects, if they have carpool
 * notifications on (they're on unless turned off). The person who made the
 * change isn't told. Notifications about one event's rides replace each
 * other on a phone.
 */
export async function notifyCarpool(change: CarpoolChange, actorId: string): Promise<void> {
  try {
    const admin = createAdminClient();
    const people = await loadPeople(admin);
    const actor = people.get(actorId)?.short ?? "Someone";

    let eventId: string;
    let to: string[];
    let title: string;
    let body: string;

    const loadCar = async (carId: string) => {
      const [{ data: car }, { data: riders }] = await Promise.all([
        admin
          .from("event_cars")
          .select("event_id, driver_id, seats, leaving_from, leaving_at")
          .eq("id", carId)
          .maybeSingle<CarInfo>(),
        admin.from("event_car_riders").select("rider_id").eq("car_id", carId).returns<{ rider_id: string }[]>(),
      ]);
      return car ? { ...car, riders: (riders ?? []).map((r) => r.rider_id) } : null;
    };

    if (change.kind === "seat-taken" || change.kind === "seat-given-up") {
      const car = await loadCar(change.carId);
      if (!car) return;
      eventId = car.event_id;
      to = [car.driver_id];
      const rider = people.get(change.riderId)?.short ?? "Someone";
      title = change.kind === "seat-taken" ? `${rider} took a seat in your car` : `${rider} gave up their seat`;
      body = `${car.riders.length} of ${car.seats} seats taken`;
    } else if (change.kind === "car-changed") {
      const car = await loadCar(change.carId);
      if (!car) return;
      eventId = car.event_id;
      to = car.riders;
      title = `${people.get(car.driver_id)?.short ?? "Your driver"} changed the plan`;
      const when = car.leaving_at ? `${formatTime(car.leaving_at)} ${formatDay(car.leaving_at)}` : null;
      body = [car.leaving_from && `Leaving from ${car.leaving_from}`, when && `at ${when}`].filter(Boolean).join(" ") || "Check the event for details";
    } else {
      eventId = change.eventId;
      const driver = people.get(change.driverId)?.short ?? "Someone";
      const byDriver = actorId === change.driverId;
      if (change.kind === "rider-removed") {
        to = [change.riderId];
        title = byDriver ? `${driver} took you out of their car` : `${actor} took you out of ${driver}'s car`;
      } else {
        to = change.riderIds;
        title = byDriver ? `${driver}'s car is off` : `${actor} called off ${driver}'s car`;
      }
      body = "You're on the need-a-ride list.";
    }

    const { data: event } = await admin.from("events").select("title").eq("id", eventId).maybeSingle<{ title: string }>();
    if (!event) return;
    const message = {
      title,
      body: clip(`${event.title} · ${body}`),
      url: `/events/${eventId}#rides`,
      tag: `carpool-${eventId}`,
    };
    await sendPush(
      [...new Set(to)]
        .filter((id) => id !== actorId && people.get(id)?.settings.push_carpools)
        .map((memberId) => ({ memberId, message })),
    );
  } catch (err) {
    console.error("notifyCarpool failed", err);
  }
}

// ---------------------------------------------------------------------------
// Answers: push only, to the person who made the event
// ---------------------------------------------------------------------------

const ANSWER_WORDS: Record<RsvpStatus, string> = { going: "is in", maybe: "says maybe", no: "can't make it" };

/**
 * "Air Wolf is in": to the event's maker when someone answers or changes
 * their answer, if they have answer notifications on (on unless turned
 * off). Each person's latest answer replaces their earlier one on a phone.
 */
export async function notifyRsvp(
  eventId: string,
  who: { memberId: string } | { guestName: string },
  status: RsvpStatus,
): Promise<void> {
  try {
    const admin = createAdminClient();
    const [{ data: e }, { data: answers }, people] = await Promise.all([
      admin.from("events").select("title, created_by").eq("id", eventId).maybeSingle<{ title: string; created_by: string }>(),
      admin.from("event_rsvps").select("status").eq("event_id", eventId).returns<{ status: RsvpStatus }[]>(),
      loadPeople(admin),
    ]);
    const memberId = "memberId" in who ? who.memberId : null;
    if (!e || e.created_by === memberId || !people.get(e.created_by)?.settings.push_rsvps) return;
    // Guests count too, with the people they bring.
    const { data: guests } = await admin
      .from("event_guests")
      .select("status, extra")
      .eq("event_id", eventId)
      .returns<{ status: RsvpStatus; extra: number }[]>();
    const all = [...(answers ?? []).map((a) => ({ ...a, extra: 0 })), ...(guests ?? [])];
    const count = (s: RsvpStatus) => all.filter((a) => a.status === s).reduce((n, a) => n + 1 + a.extra, 0);
    const name = "memberId" in who ? (people.get(who.memberId)?.short ?? "Someone") : `${who.guestName} (guest)`;
    const tally = [`${count("going")} in`, count("maybe") && `${count("maybe")} maybe`, count("no") && `${count("no")} can't`]
      .filter(Boolean)
      .join(", ");
    await sendPush([
      {
        memberId: e.created_by,
        message: {
          title: `${name} ${ANSWER_WORDS[status]}`,
          body: clip(`${e.title} · ${tally}`),
          url: `/events/${eventId}`,
          tag: `rsvp-${eventId}-${memberId ?? name}`,
        },
      },
    ]);
  } catch (err) {
    console.error("notifyRsvp failed", err);
  }
}

// ---------------------------------------------------------------------------
// Trip reports: push only
// ---------------------------------------------------------------------------

type ReportInfo = { title: string; circle_id: string | null; author_id: string | null; event_id: string | null };

async function loadReport(admin: Admin, reportId: string): Promise<ReportInfo | null> {
  const { data } = await admin
    .from("trip_reports")
    .select("title, circle_id, author_id, event_id")
    .eq("id", reportId)
    .maybeSingle<ReportInfo>();
  return data;
}

/**
 * "Air Wolf wrote a trip report": to everyone who can see it and has
 * trip report notifications on (on unless turned off).
 */
export async function notifyNewReport(reportId: string, authorId: string): Promise<void> {
  try {
    const admin = createAdminClient();
    const [report, people, circles] = await Promise.all([loadReport(admin, reportId), loadPeople(admin), loadCircleMembers(admin)]);
    if (!report) return;
    const author = people.get(authorId)?.short ?? "Someone";
    const message = {
      title: `${author} wrote a trip report`,
      body: clip(report.title),
      url: `/reports/${reportId}`,
      tag: `report-${reportId}`,
    };
    await sendPush(
      [...people.values()]
        .filter((p) => p.id !== authorId && p.settings.push_trip_reports && canSee(p.id, report.circle_id, circles))
        .map((p) => ({ memberId: p.id, message })),
    );
  } catch (err) {
    console.error("notifyNewReport failed", err);
  }
}

/**
 * A comment on a trip report: to its author and everyone else who has
 * commented on it, if they can still see it and have comment notifications
 * on. Comments on one report replace each other on a phone.
 */
export async function notifyReportComment(reportId: string, commenterId: string, body: string): Promise<void> {
  try {
    const admin = createAdminClient();
    const [report, people, circles, { data: earlier }] = await Promise.all([
      loadReport(admin, reportId),
      loadPeople(admin),
      loadCircleMembers(admin),
      admin.from("trip_report_comments").select("author_id").eq("report_id", reportId).returns<{ author_id: string | null }[]>(),
    ]);
    if (!report) return;
    const who = people.get(commenterId)?.short ?? "Someone";
    const ids = new Set([report.author_id, ...(earlier ?? []).map((c) => c.author_id)]);
    const message = {
      title: `${who} on ${clip(report.title, 60)}`,
      body: clip(body),
      url: `/reports/${reportId}#comments`,
      tag: `report-comments-${reportId}`,
    };
    await sendPush(
      [...ids].flatMap((id) => {
        const p = id ? people.get(id) : undefined;
        return p && p.id !== commenterId && p.settings.push_report_comments && canSee(p.id, report.circle_id, circles)
          ? [{ memberId: p.id, message }]
          : [];
      }),
    );
  } catch (err) {
    console.error("notifyReportComment failed", err);
  }
}

// ---------------------------------------------------------------------------
// Guests: their own link, by email
// ---------------------------------------------------------------------------

/**
 * Emails a guest their own link: after they answer ("new"), or when their
 * address is typed in again on the share page ("again"). At most once every
 * 10 minutes per guest, so typing someone's address in over and over can't
 * flood them. Returns whether it went (or would have, off the live site).
 */
export async function sendGuestLink(guestId: string, why: "new" | "again"): Promise<boolean> {
  try {
    const admin = createAdminClient();
    const since = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    const { data: g } = await admin
      .from("event_guests")
      .update({ link_sent_at: new Date().toISOString() })
      .eq("id", guestId)
      .or(`link_sent_at.is.null,link_sent_at.lt.${since}`)
      .select("event_id, name, email, status, extra, token")
      .maybeSingle<{ event_id: string; name: string; email: string; status: RsvpStatus | null; extra: number; token: string }>();
    if (!g || !(await emailable(admin, guestId))) return false;
    const { data: e } = await admin.from("events").select(EVENT_COLUMNS).eq("id", g.event_id).maybeSingle<EventRow>();
    if (!e) return false;

    const answer =
      g.status === "going" ? "You're in" : g.status === "maybe" ? "You said maybe" : "You said you can't make it";
    const bringing = g.status !== "no" && g.extra > 0 ? ` (bringing ${g.extra} more)` : "";
    const email = layout({
      to: g.email,
      subject: why === "new" ? `${answer}: ${e.title}` : `Your link for ${e.title}`,
      intro:
        why === "new"
          ? `${answer} for ${e.title}${bringing}. Use the button below to change your answer or sign up to bring something.`
          : `Here's your link for ${e.title}, to change your answer or sign up to bring something. Someone typed your email on the event's page; if it wasn't you, you can ignore this.`,
      lines: eventLines(e, null),
      link: { href: `${siteUrl()}/g/${g.token}`, label: "Your page for this event" },
      guest: {
        token: g.token,
        reason: "You're getting this because your email was used to answer on the Wolfpack's page for this event. Keep it: the button is your way back.",
      },
    });
    await sendNotificationEmails([email]);
    return true;
  } catch (err) {
    console.error("sendGuestLink failed", err);
    return false;
  }
}

/** May this guest get emails (not stopped for the event, not opted out of everything)? */
async function emailable(admin: Admin, guestId: string): Promise<boolean> {
  const { data, error } = await admin.rpc("guest_emailable", { guest: guestId });
  if (error) throw new Error(`guest_emailable failed: ${error.message}`);
  return data === true;
}

type GuestContact = { id: string; name: string; email: string; token: string };

/** An event's guests with these answers who still take emails. */
async function guestsToEmail(admin: Admin, eventId: string, statuses: RsvpStatus[]): Promise<GuestContact[]> {
  const { data, error } = await admin
    .from("event_guests")
    .select("id, name, email, token")
    .eq("event_id", eventId)
    .eq("unsubscribed", false)
    .in("status", statuses)
    .returns<GuestContact[]>();
  if (error) throw new Error(`guestsToEmail failed: ${error.message}`);
  return withoutOptOuts(admin, data ?? []);
}

async function withoutOptOuts<T extends { email: string }>(admin: Admin, list: T[]): Promise<T[]> {
  if (list.length === 0) return list;
  const { data, error } = await admin
    .from("email_opt_outs")
    .select("email")
    .in("email", [...new Set(list.map((g) => g.email))])
    .returns<{ email: string }[]>();
  if (error) throw new Error(`opt-outs failed: ${error.message}`);
  const out = new Set((data ?? []).map((o) => o.email));
  return list.filter((g) => !out.has(g.email));
}

const GUEST_REASON = (title: string) => `You're getting this because you're on the guest list for ${title}.`;

/**
 * Email invites from a member: "Scott Balikian via Wolfpack", replies to
 * Scott's own address, each with the guest's own link. Someone already
 * emailed in the last 10 minutes isn't emailed again. Returns how many went
 * (or would have, off the live site).
 */
export async function sendInvites(eventId: string, inviterId: string, guestIds: string[], note: string | null): Promise<number> {
  try {
    if (guestIds.length === 0) return 0;
    const admin = createAdminClient();
    const [{ data: e }, { data: inviter }, { data: user }] = await Promise.all([
      admin.from("events").select(EVENT_COLUMNS).eq("id", eventId).maybeSingle<EventRow>(),
      admin.from("members").select("display_name").eq("id", inviterId).maybeSingle<{ display_name: string }>(),
      admin.auth.admin.getUserById(inviterId),
    ]);
    if (!e || !inviter) return 0;

    const since = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    const { data: claimed, error } = await admin
      .from("event_guests")
      .update({ link_sent_at: new Date().toISOString() })
      .in("id", guestIds)
      .eq("event_id", eventId)
      .eq("unsubscribed", false)
      .or(`link_sent_at.is.null,link_sent_at.lt.${since}`)
      .select("id, name, email, token")
      .returns<GuestContact[]>();
    if (error) throw new Error(`claiming invites failed: ${error.message}`);
    const guests = await withoutOptOuts(admin, claimed ?? []);

    const name = fromName(inviter.display_name);
    const first = name.split(" ")[0];
    const replyTo = user.user?.email ?? undefined;
    const emails = guests.map((g) => ({
      ...layout({
        to: g.email,
        subject: `${first} invited you: ${e.title} · ${formatDay(e.starts_at)}`,
        intro: `Hi ${g.name.split(" ")[0]}, ${name} invited you to ${e.title}.`,
        lines: eventLines(e, null),
        extra: note ? `${note}\n– ${first}` : excerpt(e.description),
        link: { href: `${siteUrl()}/g/${g.token}`, label: "See it and RSVP" },
        guest: {
          token: g.token,
          reason: `${name} invited you through the Wolfpack, a group of friends who plan things together. Replying to this email reaches ${first}.`,
        },
      }),
      from: `"${name} via Wolfpack" <${INVITES_ADDRESS}>`,
      replyTo,
    }));
    await sendNotificationEmails(emails);
    return emails.length;
  } catch (err) {
    console.error("sendInvites failed", err);
    return 0;
  }
}

/** Guests who said I'm in or Maybe hear about changes to the time, place or meetup. */
async function emailGuestsChanged(admin: Admin, after: EventRow, changes: Line[], who: string): Promise<void> {
  const guests = await guestsToEmail(admin, after.id, ["going", "maybe"]);
  await sendNotificationEmails(
    guests.map((g) =>
      layout({
        to: g.email,
        subject: `Changed: ${after.title} · ${formatDay(after.starts_at)}`,
        intro: `${who.split(" ")[0]} changed ${after.title}. Here's what's different:`,
        lines: changes,
        link: { href: `${siteUrl()}/g/${g.token}`, label: "See the event" },
        guest: { token: g.token, reason: GUEST_REASON(after.title) },
      }),
    ),
  );
}

/**
 * Before an event is deleted: its guests who said I'm in or Maybe, or who
 * were invited and haven't answered, who still take emails. Read before
 * deleting, since they go with it.
 */
export async function guestsForCancel(eventId: string): Promise<GuestContact[]> {
  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("event_guests")
      .select("id, name, email, token, status")
      .eq("event_id", eventId)
      .eq("unsubscribed", false)
      .or("status.is.null,status.in.(going,maybe)")
      .returns<(GuestContact & { status: RsvpStatus | null })[]>();
    if (error) throw new Error(error.message);
    return withoutOptOuts(admin, data ?? []);
  } catch (err) {
    console.error("guestsForCancel failed", err);
    return [];
  }
}

/** Guests' reminders for an event tomorrow: those who said I'm in, once each. */
async function remindGuests(admin: Admin, e: EventRow): Promise<number> {
  let guests = await guestsToEmail(admin, e.id, ["going"]);
  if (notificationsLive()) {
    // Mark them first, so a job that runs twice reminds each guest once.
    // (Off the live site nothing is really sent, so nothing is marked.)
    const { data, error } = await admin
      .from("event_guests")
      .update({ reminded_at: new Date().toISOString() })
      .in("id", guests.map((g) => g.id))
      .is("reminded_at", null)
      .select("id")
      .returns<{ id: string }[]>();
    if (error) throw new Error(`guest reminders failed: ${error.message}`);
    const marked = new Set((data ?? []).map((r) => r.id));
    guests = guests.filter((g) => marked.has(g.id));
  }
  const when = formatTime(e.meetup_at ?? e.starts_at);
  return sendNotificationEmails(
    guests.map((g) =>
      layout({
        to: g.email,
        subject: `Tomorrow: ${e.title} at ${when}`,
        intro: `Reminder: you're in for ${e.title} tomorrow.`,
        lines: eventLines(e, null),
        link: { href: `${siteUrl()}/g/${g.token}`, label: "See the event" },
        guest: { token: g.token, reason: GUEST_REASON(e.title) },
      }),
    ),
  );
}
