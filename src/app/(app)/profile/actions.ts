"use server";

import { refresh } from "next/cache";
import { requireMember } from "@/lib/members";
import { createClient } from "@/lib/supabase/server";
import { PHONE_ERROR, parseProfile } from "@/lib/profile";
import { PACK_NAME_TAKEN } from "@/lib/names";
import { parseNotificationSettings } from "@/lib/notification-settings";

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

export type EmailSettingsState = { error: string | null; saved: boolean };

/** Saves which emails the signed-in person gets. Row-level security limits it to their own row. */
export async function saveEmailSettings(_prev: EmailSettingsState, formData: FormData): Promise<EmailSettingsState> {
  const me = await requireMember();
  const settings = parseNotificationSettings(formData);

  const supabase = await createClient();
  // Update the row, or make it the first time. (An upsert would need the
  // right to rewrite member_id, which nobody gets.)
  const { data: updated, error: updateError } = await supabase
    .from("notification_settings")
    .update(settings)
    .eq("member_id", me.id)
    .select("member_id")
    .returns<{ member_id: string }[]>();
  let error = updateError;
  if (!error && !updated?.length) {
    ({ error } = await supabase.from("notification_settings").insert({ member_id: me.id, ...settings }));
  }
  if (error) {
    console.error("saveEmailSettings failed", error);
    return { error: "Couldn't save your email choices. Try again.", saved: false };
  }
  refresh();
  return { error: null, saved: true };
}
