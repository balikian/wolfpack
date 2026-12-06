"use server";

import { refresh } from "next/cache";
import { after } from "next/server";
import { requireMember } from "@/lib/members";
import { createClient } from "@/lib/supabase/server";
import { isUuid } from "@/lib/circles";
import { sendInvites } from "@/lib/notify";

// Share links and guests, from the members' side. Every write runs as the
// signed-in person; the database decides who may (event_sharing migration).

export type ShareResult = { error: string | null; token?: string | null };

/** Makes the event's share link if it doesn't have one; anyone who can see the event. */
export async function makeShareLink(eventId: string): Promise<ShareResult> {
  await requireMember();
  if (!isUuid(eventId)) return { error: "Couldn't make a link." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("share_event", { event: eventId });
  if (error || typeof data !== "string") {
    if (error) console.error("makeShareLink failed", error);
    return { error: "Couldn't make a link. Try again." };
  }
  refresh();
  return { error: null, token: data };
}

/** The event's maker or an admin turns the link off, or swaps it for a new one. */
export async function changeShareLink(eventId: string, renew: boolean): Promise<ShareResult> {
  await requireMember();
  if (!isUuid(eventId)) return { error: "Couldn't change the link." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("unshare_event", { event: eventId, renew });
  if (error) {
    if (error.code !== "42501") console.error("changeShareLink failed", error);
    return {
      error: error.code === "42501" ? "Only the person who made this event or an admin can do that." : "Couldn't change the link.",
    };
  }
  refresh();
  return { error: null, token: typeof data === "string" ? data : null };
}

/** The event's maker or an admin takes a guest off the list. */
export async function removeGuest(guestId: string): Promise<{ error: string | null }> {
  await requireMember();
  if (!isUuid(guestId)) return { error: "Couldn't remove them." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("event_guests").delete().eq("id", guestId).select("id");
  if (error || !data?.length) {
    if (error) console.error("removeGuest failed", error);
    return { error: "Only the person who made this event or an admin can remove a guest." };
  }
  refresh();
  return { error: null };
}

export type InviteResult = { error: string | null; notice?: string };

const MAX_INVITES = 30;
const NOTE_MAX = 500;
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/**
 * Invites people by email: picked from the member's saved contacts, or
 * typed in (names and emails). Each is added to the guest list and emailed
 * their own link, "Scott Balikian via Wolfpack", replies to the member. The
 * names and emails are saved to the member's contacts for next time.
 */
export async function inviteGuests(eventId: string, _prev: InviteResult, formData: FormData): Promise<InviteResult> {
  const me = await requireMember();
  if (!isUuid(eventId)) return { error: "Couldn't send the invites." };
  const supabase = await createClient();

  const picked = new Set(formData.getAll("contact").map((v) => String(v).toLowerCase()));
  const { data: contacts } = picked.size
    ? await supabase.from("member_contacts").select("email, name").in("email", [...picked]).returns<{ email: string; name: string }[]>()
    : { data: [] as { email: string; name: string }[] };

  const names = formData.getAll("name").map((v) => String(v).trim().replace(/\s+/g, " "));
  const emails = formData.getAll("email").map((v) => String(v).trim().toLowerCase());
  const people = new Map<string, string>();
  for (const c of contacts ?? []) people.set(c.email, c.name);
  for (let i = 0; i < Math.max(names.length, emails.length); i++) {
    const name = names[i] ?? "";
    const email = emails[i] ?? "";
    if (!name && !email) continue;
    if (!email || email.length > 254 || !EMAIL_RE.test(email)) return { error: `"${email || name}" needs a good email address.` };
    if (!name || name.length > 60) return { error: `Add a name for ${email}.` };
    people.set(email, name);
  }
  if (people.size === 0) return { error: "Pick someone or type in a name and email." };
  if (people.size > MAX_INVITES) return { error: `Up to ${MAX_INVITES} at a time.` };
  const note = String(formData.get("note") ?? "").trim().slice(0, NOTE_MAX) || null;

  const toEmail: string[] = [];
  const answered: string[] = [];
  const optedOut: string[] = [];
  const saved: { member_id: string; email: string; name: string; last_invited_at: string }[] = [];
  for (const [email, name] of people) {
    const { data, error } = await supabase
      .rpc("invite_guest", { event: eventId, guest_name: name, guest_email: email })
      .single<{ guest_id: string | null; outcome: "invited" | "waiting" | "answered" | "opted_out" }>();
    if (error || !data) {
      if (error?.code === "P0001") return { error: error.message };
      if (error?.code === "42501") return { error: "You can't invite people to this event." };
      console.error("inviteGuests failed", error);
      return { error: `Couldn't invite ${name}. Try again.` };
    }
    if (data.outcome === "opted_out") {
      optedOut.push(name);
      continue;
    }
    saved.push({ member_id: me.id, email, name, last_invited_at: new Date().toISOString() });
    if (data.outcome === "answered") answered.push(name);
    else if (data.guest_id) toEmail.push(data.guest_id);
  }

  if (saved.length) {
    const { error } = await supabase.from("member_contacts").upsert(saved, { onConflict: "member_id,email" });
    if (error) console.error("saving contacts failed", error);
  }
  if (toEmail.length) after(() => sendInvites(eventId, me.id, toEmail, note));
  refresh();

  const parts = [toEmail.length ? `Sent ${toEmail.length === 1 ? "1 invite" : `${toEmail.length} invites`}.` : ""];
  if (answered.length) parts.push(`${answered.join(", ")} already answered.`);
  if (optedOut.length) parts.push(`${optedOut.join(", ")} asked not to get Wolfpack emails, so ${optedOut.length === 1 ? "wasn't" : "weren't"} invited.`);
  return { error: null, notice: parts.filter(Boolean).join(" ") || "Nothing to send." };
}

/** Takes someone off the member's saved contacts. */
export async function forgetContact(email: string): Promise<{ error: string | null }> {
  const me = await requireMember();
  const supabase = await createClient();
  const { error } = await supabase.from("member_contacts").delete().eq("member_id", me.id).eq("email", email.toLowerCase());
  if (error) {
    console.error("forgetContact failed", error);
    return { error: "Couldn't forget them." };
  }
  refresh();
  return { error: null };
}
