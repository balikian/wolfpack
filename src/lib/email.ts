import "server-only";

const FROM = "Wolfpack <no-reply@mail.wolfpackindustries.club>";

/** Invites to people outside the pack come from here, as "Scott Balikian via Wolfpack". */
export const INVITES_ADDRESS = "invites@mail.wolfpackindustries.club";

export type Email = {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Instead of the usual Wolfpack no-reply address. */
  from?: string;
  /** Where replies go (a member's own address, for invites). */
  replyTo?: string;
  /** For guests: a link that stops these emails in one click (List-Unsubscribe). */
  unsubscribeUrl?: string;
};

/** The shape Resend's API takes. */
function forResend({ from, replyTo, unsubscribeUrl, ...rest }: Email) {
  return {
    ...rest,
    from: from ?? FROM,
    ...(replyTo ? { reply_to: replyTo } : {}),
    ...(unsubscribeUrl
      ? { headers: { "List-Unsubscribe": `<${unsubscribeUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } }
      : {}),
  };
}

/** A display name that's safe in a From line: no quotes, brackets or line breaks. */
export function fromName(name: string): string {
  return name.replace(/["<>\\\r\n]/g, "").replace(/\s+/g, " ").trim().slice(0, 60) || "Someone";
}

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
      body: JSON.stringify(forResend(email)),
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
 * SEND_NOTIFICATIONS=on sends them anyway, for testing on purpose.
 */
export function notificationsLive(): boolean {
  return process.env.VERCEL_ENV === "production" || process.env.SEND_NOTIFICATIONS === "on";
}

/**
 * Sends notification emails through Resend's batch endpoint, 100 at a time.
 * Returns how many were accepted. Off the live site it only logs them.
 */
export async function sendNotificationEmails(emails: Email[]): Promise<number> {
  if (emails.length === 0) return 0;
  if (!notificationsLive()) {
    for (const e of emails) {
      console.log(`[email not sent: not the live site] from ${e.from ?? FROM} to ${e.to}${e.replyTo ? ` (replies to ${e.replyTo})` : ""}: ${e.subject}\n${e.text}\n`);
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
        body: JSON.stringify(chunk.map(forResend)),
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
