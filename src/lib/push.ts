import "server-only";
import webpush from "web-push";
import { createAdminClient } from "@/lib/supabase/admin";
import { notificationsLive } from "@/lib/email";

// Push notifications through the browsers' push services (Google for
// Chrome and Android, Apple for iPhones and Safari, Mozilla, Microsoft).
// Each message is encrypted for the device, so the push service can't read
// it. The VAPID keys identify this site to those services.

export type PushMessage = {
  title: string;
  body: string;
  /** A path on this site, opened when the notification is tapped. */
  url: string;
  /** Notifications with the same tag replace each other (one per chat room). */
  tag?: string;
};

export type DeviceSubscription = { endpoint: string; keys: { p256dh: string; auth: string } };

// Push services we'll send to. Anything else is refused when a device signs
// up, so nobody can make the server call an address of their choosing.
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^android\.googleapis\.com$/,
  /^(?:[a-z0-9-]+\.)*push\.apple\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /^(?:[a-z0-9-]+\.)*notify\.windows\.com$/,
];

/** Checks a subscription from the browser: a known push service and sane keys. */
export function parseSubscription(raw: unknown): DeviceSubscription | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
  if (typeof r.endpoint !== "string" || r.endpoint.length > 1000) return null;
  let url: URL;
  try {
    url = new URL(r.endpoint);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.port !== "" || !PUSH_HOSTS.some((h) => h.test(url.hostname))) return null;
  const p256dh = r.keys?.p256dh;
  const auth = r.keys?.auth;
  const b64url = /^[A-Za-z0-9_-]+=*$/;
  if (typeof p256dh !== "string" || p256dh.length > 200 || !b64url.test(p256dh)) return null;
  if (typeof auth !== "string" || auth.length > 100 || !b64url.test(auth)) return null;
  return { endpoint: r.endpoint, keys: { p256dh, auth } };
}

export function pushConfigured(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
}

let vapidSet = false;
function setVapid() {
  if (vapidSet) return;
  webpush.setVapidDetails(
    "https://www.wolfpackindustries.club",
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!,
    process.env.VAPID_PRIVATE_KEY!,
  );
  vapidSet = true;
}

type Row = { endpoint: string; member_id: string; p256dh: string; auth: string };

/**
 * Pushes one message per person to all of that person's devices. Devices
 * the push service says are gone (unsubscribed, app removed) are deleted.
 * Off the live site it only logs, unless `force` (a test to yourself).
 */
export async function sendPush(
  messages: { memberId: string; message: PushMessage }[],
  { force = false } = {},
): Promise<number> {
  if (messages.length === 0 || !pushConfigured()) return 0;
  if (!force && !notificationsLive()) {
    for (const m of messages) console.log(`[push not sent: not the live site] to ${m.memberId}: ${m.message.title} / ${m.message.body}`);
    return 0;
  }
  setVapid();

  const admin = createAdminClient();
  const { data: rows, error } = await admin
    .from("push_subscriptions")
    .select("endpoint, member_id, p256dh, auth")
    .in("member_id", [...new Set(messages.map((m) => m.memberId))])
    .returns<Row[]>();
  if (error) {
    console.error("sendPush: loading devices failed", error);
    return 0;
  }

  const devicesOf = new Map<string, Row[]>();
  for (const r of rows ?? []) {
    if (!devicesOf.has(r.member_id)) devicesOf.set(r.member_id, []);
    devicesOf.get(r.member_id)!.push(r);
  }

  const gone: string[] = [];
  let sent = 0;
  await Promise.all(
    messages.flatMap(({ memberId, message }) =>
      (devicesOf.get(memberId) ?? []).map(async (d) => {
        try {
          await webpush.sendNotification(
            { endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } },
            JSON.stringify(message),
            // A day: after that a reminder or chat ping isn't worth showing.
            { TTL: 24 * 60 * 60, urgency: "normal", timeout: 10_000 },
          );
          sent++;
        } catch (err) {
          const status = (err as { statusCode?: number }).statusCode;
          if (status === 404 || status === 410) gone.push(d.endpoint);
          else console.error("sendPush failed", status, (err as { body?: string }).body ?? err);
        }
      }),
    ),
  );

  if (gone.length) await admin.from("push_subscriptions").delete().in("endpoint", gone);
  return sent;
}

/** Cuts text to fit a notification. */
export function clip(s: string, max = 140): string {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}
