"use server";

import { redirect } from "next/navigation";
import { getCurrentMember, requireMember, type Member } from "@/lib/members";
import { createClient } from "@/lib/supabase/server";
import { isUuid } from "@/lib/circles";
import { parseSpotForm } from "@/lib/spots";

// Every write runs as the signed-in person, so row-level security decides:
// anyone can add a spot for Everyone or a circle they're in; the person who
// added it and admins edit and delete it, if they can see it.

export type FormResult = { error: string | null; id?: string; queued?: boolean };

function writeError(error: { code?: string }): string {
  if (error.code === "42501") return "You can't share a spot with that circle. Pick one you're in.";
  return "Couldn't save the spot. Try again.";
}

type InsertResult = { id: string } | { error: string; permanent: boolean };

/**
 * Adds a spot as `me`. A spot whose offline key was already saved (an upload
 * that went through but whose answer never reached the phone) returns the
 * spot saved the first time instead of making a second copy.
 */
async function insertSpot(me: Member, formData: FormData): Promise<InsertResult> {
  const parsed = parseSpotForm(formData);
  if (!parsed.ok) return { error: parsed.error, permanent: true };
  const rawKey = String(formData.get("client_key") ?? "");
  const clientKey = isUuid(rawKey) ? rawKey : null;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("spots")
    .insert({ ...parsed.fields, created_by: me.id, client_key: clientKey })
    .select("id")
    .single<{ id: string }>();
  if (!error) return { id: data.id };

  if (error.code === "23505" && clientKey) {
    const { data: existing } = await supabase
      .from("spots")
      .select("id")
      .eq("created_by", me.id)
      .eq("client_key", clientKey)
      .maybeSingle<{ id: string }>();
    // Saved before, though perhaps no longer visible (say, its circle was
    // deleted). Either way it mustn't be saved again.
    return existing ? { id: existing.id } : { error: "This spot was already uploaded.", permanent: true };
  }
  console.error("insertSpot failed", error);
  return { error: writeError(error), permanent: error.code === "42501" };
}

/** The new-spot form. Returns the new spot's id, and the form opens it. */
export async function createSpot(_prev: FormResult, formData: FormData): Promise<FormResult> {
  const me = await requireMember();
  const result = await insertSpot(me, formData);
  return "id" in result ? { error: null, id: result.id } : { error: result.error };
}

export type UploadResult =
  | { status: "uploaded"; id: string }
  | { status: "signed-out" | "other-account" }
  | { status: "retry" | "refused"; error: string };

/**
 * Uploads a spot saved on the phone while offline. Called in the background,
 * so it never redirects: it says what happened, and the phone keeps the spot
 * until it's uploaded.
 */
export async function uploadQueuedSpot(memberId: string, formData: FormData): Promise<UploadResult> {
  const { member } = await getCurrentMember();
  if (!member) return { status: "signed-out" };
  if (member.id !== memberId) return { status: "other-account" };
  const result = await insertSpot(member, formData);
  if ("id" in result) return { status: "uploaded", id: result.id };
  return { status: result.permanent ? "refused" : "retry", error: result.error };
}

export async function updateSpot(spotId: string, _prev: FormResult, formData: FormData): Promise<FormResult> {
  await requireMember();
  if (!isUuid(spotId)) return { error: "That spot doesn't exist." };
  const parsed = parseSpotForm(formData);
  if (!parsed.ok) return { error: parsed.error };

  const supabase = await createClient();
  const { data, error } = await supabase.from("spots").update(parsed.fields).eq("id", spotId).select("id");
  if (error) {
    console.error("updateSpot failed", error);
    return { error: writeError(error) };
  }
  if (!data?.length) return { error: "Only the person who added this spot or an admin can edit it." };

  redirect(`/spots/${spotId}`);
}

export async function deleteSpot(spotId: string): Promise<FormResult> {
  await requireMember();
  if (!isUuid(spotId)) return { error: "That spot doesn't exist." };

  const supabase = await createClient();
  const { data, error } = await supabase.from("spots").delete().eq("id", spotId).select("id");
  if (error || !data?.length) return { error: "Couldn't delete the spot." };

  redirect("/spots");
}
