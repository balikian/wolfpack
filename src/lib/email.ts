import "server-only";

const FROM = "Wolfpack <no-reply@mail.wolfpackindustries.club>";

export type Email = { to: string; subject: string; html: string; text: string };

/** Sends one email through Resend. Returns false (and logs) on any failure. */
export async function sendEmail(email: Email): Promise<boolean> {
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    console.error("sendEmail: RESEND_API_KEY is not set");
    return false;
  }

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ from: FROM, ...email }),
    });
    if (!res.ok) {
      console.error("sendEmail: Resend returned", res.status, await res.text());
      return false;
    }
    return true;
  } catch (err) {
    console.error("sendEmail: request failed", err);
    return false;
  }
}

/**
 * Whether notification emails really go out. Only the live site sends them;
 * everywhere else (localhost shares the real database, so a test event would
 * otherwise email the whole pack) they're printed to the server log instead.
 * EMAIL_NOTIFICATIONS=on sends them anyway, for testing on purpose.
 */
export function notificationsLive(): boolean {
  return process.env.VERCEL_ENV === "production" || process.env.EMAIL_NOTIFICATIONS === "on";
}

/**
 * Sends notification emails through Resend's batch endpoint, 100 at a time.
 * Returns how many were accepted. Off the live site it only logs them.
 */
export async function sendNotificationEmails(emails: Email[]): Promise<number> {
  if (emails.length === 0) return 0;
  if (!notificationsLive()) {
    for (const e of emails) {
      console.log(`[email not sent: not the live site] to ${e.to}: ${e.subject}\n${e.text}\n`);
    }
    return 0;
  }
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    console.error("sendNotificationEmails: RESEND_API_KEY is not set");
    return 0;
  }

  let sent = 0;
  for (let i = 0; i < emails.length; i += 100) {
    const chunk = emails.slice(i, i + 100);
    try {
      const res = await fetch("https://api.resend.com/emails/batch", {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify(chunk.map((e) => ({ from: FROM, ...e }))),
      });
      if (res.ok) sent += chunk.length;
      else console.error("sendNotificationEmails: Resend returned", res.status, await res.text());
    } catch (err) {
      console.error("sendNotificationEmails: request failed", err);
    }
  }
  return sent;
}

/** Escapes text for use inside HTML. */
export function escapeHtml(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
