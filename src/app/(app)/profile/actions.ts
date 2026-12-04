"use server";

import { refresh } from "next/cache";
import { requireMember } from "@/lib/members";
import { createClient } from "@/lib/supabase/server";
import { PHONE_ERROR, parseProfile } from "@/lib/profile";
import { PACK_NAME_TAKEN } from "@/lib/names";

export type ProfileState = { error: string | null; saved: boolean };

/** Saves the signed-in person's names and phone. Row-level security limits it to their own row. */
export async function updateProfile(_prev: ProfileState, formData: FormData): Promise<ProfileState> {
  const me = await requireMember();
  const fields = parseProfile(formData);
  if (!fields.ok) return { error: fields.error, saved: false };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("members")
    .update({ display_name: fields.display_name, pack_name: fields.pack_name, phone: fields.phone })
    .eq("id", me.id)
    .select("id")
    .returns<{ id: string }[]>();
  if (error) {
    if (error.code === "23505") return { error: PACK_NAME_TAKEN, saved: false };
    if (error.code === "23514") {
      return { error: PHONE_ERROR, saved: false };
    }
    console.error("updateProfile failed", error);
    return { error: "Couldn't save. Try again.", saved: false };
  }
  if (!data?.length) return { error: "Couldn't save your profile.", saved: false };

  refresh();
  return { error: null, saved: true };
}
