"use server";

import { refresh } from "next/cache";
import { requireMember } from "@/lib/members";
import { createClient } from "@/lib/supabase/server";
import { PHONE_ERROR, parseProfile } from "@/lib/profile";
import { PACK_NAME_TAKEN } from "@/lib/names";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  parseEmailSettings,
  parsePushSettings,
  type EmailSettings,
  type PushSettings,
} from "@/lib/notification-settings";
import { parseSubscription, pushConfigured, sendPush } from "@/lib/push";
import { isOwnAvatarPath } from "@/lib/avatars";
import { emptyPhotoTrashLater } from "@/lib/photos";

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

/**
 * Makes a file the signed-in person just uploaded their profile photo, or
 * (with null) removes it. The database checks the file is theirs and is in
 * the bucket, and queues the old one for deletion.
 */
export async function setMyAvatar(path: string | null): Promise<{ error: string | null }> {
  const me = await requireMember();
  if (path !== null && !isOwnAvatarPath(path, me.id)) return { error: "Couldn't save your photo." };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("members")
    .update({ avatar_path: path })
    .eq("id", me.id)
    .select("id")
    .returns<{ id: string }[]>();
  if (error || !data?.length) {
    console.error("setMyAvatar failed", error);
    return { error: path ? "Couldn't save your photo. Try again." : "Couldn't remove your photo. Try again." };
  }
  emptyPhotoTrashLater();
  refresh();
  return { error: null };
}

export type SettingsState = { error: string | null; saved: boolean };

/**
 * Saves some of the signed-in person's notification choices: their row is
 * updated, or made the first time with the rest left at the defaults. (An
 * upsert would need the right to rewrite member_id, which nobody gets.)
 * Row-level security limits it to their own row.
 */
async function saveSettings(memberId: string, settings: EmailSettings | PushSettings): Promise<boolean> {
  const supabase = await createClient();
  const { data: updated, error: updateError } = await supabase
    .from("notification_settings")
    .update(settings)
    .eq("member_id", memberId)
    .select("member_id")
    .returns<{ member_id: string }[]>();
  let error = updateError;
  if (!error && !updated?.length) {
    ({ error } = await supabase.from("notification_settings").insert({ member_id: memberId, ...settings }));
  }
  if (error) console.error("saving notification settings failed", error);
  return !error;
}

/** Which emails the signed-in person gets. */
export async function saveEmailSettings(_prev: SettingsState, formData: FormData): Promise<SettingsState> {
  const me = await requireMember();
  if (!(await saveSettings(me.id, parseEmailSettings(formData)))) {
    return { error: "Couldn't save your email choices. Try again.", saved: false };
  }
  refresh();
  return { error: null, saved: true };
}

/** What the signed-in person gets pushed to their phones. */
export async function savePushSettings(_prev: SettingsState, formData: FormData): Promise<SettingsState> {
  const me = await requireMember();
  if (!(await saveSettings(me.id, parsePushSettings(formData)))) {
    return { error: "Couldn't save your notification choices. Try again.", saved: false };
  }
  refresh();
  return { error: null, saved: true };
}

/**
 * Remembers this device for push notifications. The secret-key client is
 * used so a phone that was set up for someone else moves to whoever is
 * signed in now.
 */
export async function savePushDevice(raw: unknown): Promise<{ ok: boolean }> {
  const me = await requireMember();
  const sub = parseSubscription(raw);
  if (!sub) return { ok: false };
  const { error } = await createAdminClient()
    .from("push_subscriptions")
    .upsert(
      { endpoint: sub.endpoint, member_id: me.id, p256dh: sub.keys.p256dh, auth: sub.keys.auth },
      { onConflict: "endpoint" },
    );
  if (error) console.error("savePushDevice failed", error);
  return { ok: !error };
}

/** Forgets this device (only if it's the signed-in person's). */
export async function forgetPushDevice(endpoint: string): Promise<void> {
  const me = await requireMember();
  if (typeof endpoint !== "string" || endpoint.length > 1000) return;
  await createAdminClient().from("push_subscriptions").delete().eq("endpoint", endpoint).eq("member_id", me.id);
}

// A few test notifications a minute per person is plenty.
const recentTests = new Map<string, number[]>();

/** Sends a notification to the signed-in person's own devices, even from localhost. */
export async function sendTestPush(): Promise<{ sent: number; error: string | null }> {
  const me = await requireMember();
  if (!pushConfigured()) return { sent: 0, error: "Notifications aren't set up on the server yet." };
  const now = Date.now();
  const times = (recentTests.get(me.id) ?? []).filter((t) => now - t < 60_000);
  if (times.length >= 3) return { sent: 0, error: "Give it a minute." };
  recentTests.set(me.id, [...times, now]);

  const sent = await sendPush(
    [
      {
        memberId: me.id,
        message: { title: "Wolfpack", body: "Notifications are working. Awoo!", url: "/profile#notifications", tag: "test" },
      },
    ],
    { force: true },
  );
  return sent > 0 ? { sent, error: null } : { sent, error: "Couldn't reach this phone. Try turning notifications off and on." };
}
