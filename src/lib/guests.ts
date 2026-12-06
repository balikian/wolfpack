// Guests: people outside the Wolfpack who open an event's share link (or,
// later, an emailed invite) and RSVP with a name and email. The rules are in
// the event_sharing migration; the loaders are in guests-server.ts.

import type { RsvpStatus } from "@/lib/events";

/** status null: invited by email, no answer yet. */
export type Guest = { id: string; name: string; status: RsvpStatus | null; extra: number };

export const GUEST_NAME_MAX = 60;
export const GUEST_EXTRA_MAX = 10;

/** Share links and guests' own links: 32 hex characters. */
export function isLinkToken(s: string): boolean {
  return /^[0-9a-f]{32}$/.test(s);
}

/** The cookie that remembers which guest a browser answered as, per event. */
export function guestCookieName(eventId: string): string {
  return `wpg-${eventId}`;
}

/** What outsiders see of anyone's name: the first word. */
export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || "Someone";
}

/** "Ann +2" */
export function withExtra(name: string, extra: number): string {
  return extra > 0 ? `${name} +${extra}` : name;
}

/** Reads and checks the RSVP fields guests fill in. */
export function parseGuestAnswer(
  formData: FormData,
): { ok: true; status: RsvpStatus; extra: number } | { ok: false; error: string } {
  const status = String(formData.get("status") ?? "");
  if (status !== "going" && status !== "maybe" && status !== "no") return { ok: false, error: "Pick an answer." };
  const extra = status === "no" ? 0 : Number(formData.get("extra") ?? 0);
  if (!Number.isInteger(extra) || extra < 0 || extra > GUEST_EXTRA_MAX) {
    return { ok: false, error: `Bring up to ${GUEST_EXTRA_MAX} people.` };
  }
  return { ok: true, status, extra };
}
