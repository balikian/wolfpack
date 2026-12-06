"use server";

import { refresh } from "next/cache";
import { requireMember } from "@/lib/members";
import { createClient } from "@/lib/supabase/server";
import { isUuid } from "@/lib/circles";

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
