"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { refresh } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { BRING_ITEM_MAX } from "@/lib/event-extras";
import { GUEST_NAME_MAX, firstName, guestCookieName, isLinkToken, parseGuestAnswer } from "@/lib/guests";
import { findGuest } from "@/lib/guests-server";
import { notifyRsvp, sendGuestLink } from "@/lib/notify";
import type { GuestFormResult } from "@/components/guest/guest-answer-form";

// What guests do: answer from a share link, then change their answer and use
// the bring list from their own link. Guests aren't signed in, so these run
// with the secret key, but only through the guest_* database functions,
// which check the link and the rules themselves (event_sharing migration).

type Result = { error: string | null };
type DbError = { code?: string; message: string };

const COOKIE_DAYS = 180;

function explain(error: DbError, fallback: string): string {
  if (error.code === "P0001") return error.message;
  console.error("guest action failed", error);
  return fallback;
}

/** Someone with the share link answers, with their name and email. */
export async function answerFromShare(shareToken: string, _prev: GuestFormResult, formData: FormData): Promise<GuestFormResult> {
  // The bot trap: people never fill this in. Look like it worked.
  if (String(formData.get("website") ?? "") !== "") return { error: null, notice: "Thanks!" };
  if (!isLinkToken(shareToken)) return { error: "This link doesn't work." };

  const answer = parseGuestAnswer(formData);
  if (!answer.ok) return { error: answer.error };
  const name = String(formData.get("name") ?? "").trim().replace(/\s+/g, " ");
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  if (!name || name.length > GUEST_NAME_MAX) return { error: "Put in your name." };
  if (email.length > 254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { error: "That email doesn't look right." };

  const { data, error } = await createAdminClient()
    .rpc("guest_rsvp", { share: shareToken, guest_name: name, guest_email: email, answer: answer.status, extra_people: answer.extra })
    .single<{ guest_id: string; guest_token: string; already: boolean; event_id: string }>();
  if (error || !data) return { error: error ? explain(error, "Couldn't save your answer. Try again.") : "Couldn't save your answer." };

  const jar = await cookies();
  const cookieName = guestCookieName(data.event_id);
  if (data.already) {
    // Only the browser that answered as them goes straight to their page;
    // anyone else just gets the link emailed to that address.
    if (jar.get(cookieName)?.value === data.guest_token) redirect(`/g/${data.guest_token}`);
    after(() => sendGuestLink(data.guest_id, "again"));
    return {
      error: null,
      notice: `That email is already on the guest list. We've emailed its own link to ${email}, to answer from there.`,
    };
  }

  jar.set(cookieName, data.guest_token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: COOKIE_DAYS * 24 * 60 * 60,
    path: "/",
  });
  after(async () => {
    await Promise.all([
      sendGuestLink(data.guest_id, "new"),
      notifyRsvp(data.event_id, { guestName: firstName(name) }, answer.status),
    ]);
  });
  redirect(`/g/${data.guest_token}?new=1`);
}

/** A guest changes their answer from their own page. */
export async function changeGuestAnswer(guestToken: string, _prev: GuestFormResult, formData: FormData): Promise<GuestFormResult> {
  const answer = parseGuestAnswer(formData);
  if (!answer.ok) return { error: answer.error };
  const before = await findGuest(guestToken);
  if (!before) return { error: "That link doesn't work any more." };

  const { error } = await createAdminClient().rpc("guest_answer", {
    guest: guestToken,
    answer: answer.status,
    extra_people: answer.extra,
  });
  if (error) return { error: explain(error, "Couldn't save your answer. Try again.") };
  if (before.status !== answer.status) {
    after(() => notifyRsvp(before.event_id, { guestName: firstName(before.name) }, answer.status));
  }
  refresh();
  return { error: null, notice: "Saved." };
}

export async function guestClaimItem(guestToken: string, itemId: string, claim: boolean): Promise<Result> {
  const { error } = await createAdminClient().rpc("guest_claim_item", { guest: guestToken, item: itemId, claim });
  if (error) return { error: explain(error, "Couldn't save that. Try again.") };
  refresh();
  return { error: null };
}

export async function guestAddItem(guestToken: string, _prev: Result, formData: FormData): Promise<Result> {
  const name = String(formData.get("name") ?? "").trim();
  if (!name) return { error: "Say what to bring." };
  if (name.length > BRING_ITEM_MAX) return { error: `Keep it under ${BRING_ITEM_MAX} characters.` };
  const { error } = await createAdminClient().rpc("guest_add_item", {
    guest: guestToken,
    item_name: name,
    mine: formData.get("mine") === "on",
  });
  if (error) return { error: explain(error, "Couldn't add that. Try again.") };
  refresh();
  return { error: null };
}

export async function guestRemoveItem(guestToken: string, itemId: string): Promise<Result> {
  const { error } = await createAdminClient().rpc("guest_remove_item", { guest: guestToken, item: itemId });
  if (error) return { error: explain(error, "Couldn't remove that. Try again.") };
  refresh();
  return { error: null };
}

/**
 * A guest stops emails: about this event, or (everything) all Wolfpack
 * emails to their address, which also keeps anyone from inviting it again.
 */
export async function stopGuestEmails(guestToken: string, everything: boolean): Promise<Result> {
  if (!isLinkToken(guestToken)) return { error: "That link doesn't work." };
  const { error } = await createAdminClient().rpc("guest_unsubscribe", { guest: guestToken, everything });
  if (error) return { error: explain(error, "Couldn't save that. Try again.") };
  refresh();
  return { error: null };
}
