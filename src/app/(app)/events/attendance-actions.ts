"use server";

import { refresh } from "next/cache";
import { requireMember } from "@/lib/members";
import { createClient } from "@/lib/supabase/server";
import { isUuid } from "@/lib/circles";
import { CREW_ROLES, type CrewRole } from "@/lib/points";

// Check-ins and chefs/hosts. Every write runs as the signed-in person, so
// row-level security and the database's own checks decide (see the
// check_ins_and_points migration); their messages are shown as they are.

export type AttendanceResult = { error: string | null };

type DbError = { code?: string; message: string };

function explain(error: DbError, fallback: string): string {
  if (error.code === "P0001") return error.message;
  return fallback;
}

/**
 * "I was there" or "Couldn't make it", for yourself; the event's maker or an
 * admin can also check someone else in.
 */
export async function checkIn(eventId: string, memberId: string, attended: boolean): Promise<AttendanceResult> {
  await requireMember();
  if (!isUuid(eventId) || !isUuid(memberId)) return { error: "Couldn't check in." };
  const supabase = await createClient();
  // Not an upsert: that would also set event_id and member_id on a conflict,
  // and only "attended" can be changed (the migration's column grants), so
  // the database refuses the whole thing. Change it if it's there, otherwise
  // add it; if a double tap added it in between, change it after all.
  const update = () =>
    supabase
      .from("event_check_ins")
      .update({ attended })
      .eq("event_id", eventId)
      .eq("member_id", memberId)
      .select("member_id");

  let { data, error } = await update();
  if (!error && !data?.length) {
    ({ error } = await supabase
      .from("event_check_ins")
      .insert({ event_id: eventId, member_id: memberId, attended }));
    if (error?.code === "23505") ({ data, error } = await update());
  }
  if (error) {
    console.error("checkIn failed", error);
    // Row-level security turns it down when check-in has closed.
    if (error.code === "42501" && error.message.includes("row-level security")) {
      return { error: "Check-in for this is closed." };
    }
    return { error: "Couldn't check in. Try again." };
  }
  refresh();
  return { error: null };
}

const isRole = (r: string): r is CrewRole => (CREW_ROLES as string[]).includes(r);

/** Names someone chef, sous chef or host (the person picked in the form). */
export async function addCrew(
  eventId: string,
  role: CrewRole,
  night: number,
  _prev: AttendanceResult,
  formData: FormData,
): Promise<AttendanceResult> {
  const me = await requireMember();
  const memberId = String(formData.get("member") ?? "");
  if (!isUuid(eventId) || !isRole(role) || !Number.isInteger(night) || night < 1) {
    return { error: "Couldn't save that." };
  }
  if (!isUuid(memberId)) return { error: "Pick someone." };
  const supabase = await createClient();
  const { error } = await supabase
    .from("event_roles")
    .insert({ event_id: eventId, role, night, member_id: memberId, added_by: me.id });
  if (error) {
    if (error.code === "23505") {
      return { error: role === "chef" ? "That night already has a chef. Take them off first." : "They're already on it." };
    }
    console.error("addCrew failed", error);
    if (error.code === "42501") return { error: "They can't see this event." };
    return { error: explain(error, "Couldn't save that. Try again.") };
  }
  refresh();
  return { error: null };
}

export async function removeCrew(eventId: string, role: CrewRole, night: number, memberId: string): Promise<AttendanceResult> {
  await requireMember();
  if (!isUuid(eventId) || !isUuid(memberId) || !isRole(role)) return { error: "Couldn't take them off." };
  const supabase = await createClient();
  const { error } = await supabase
    .from("event_roles")
    .delete()
    .eq("event_id", eventId)
    .eq("role", role)
    .eq("night", night)
    .eq("member_id", memberId);
  if (error) {
    console.error("removeCrew failed", error);
    return { error: "Couldn't take them off. Try again." };
  }
  refresh();
  return { error: null };
}
