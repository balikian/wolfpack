"use server";

import { refresh } from "next/cache";
import { requireMember } from "@/lib/members";
import { createClient } from "@/lib/supabase/server";
import { POINTS_MAX } from "@/lib/points";
import { isUuid } from "@/lib/circles";

export type PointsResult = { error: string | null; saved?: boolean };

/**
 * An admin changes point values. Every total is worked out from them, so a
 * change shows on every year's leaderboard. Row-level security lets only
 * admins update (the check_ins_and_points migration).
 */
export async function savePointValues(_prev: PointsResult, formData: FormData): Promise<PointsResult> {
  const me = await requireMember();
  if (me.role !== "admin") return { error: "Only admins can change point values." };

  const supabase = await createClient();
  const { data: current } = await supabase
    .from("point_values")
    .select("key, points")
    .returns<{ key: string; points: number }[]>();

  const changes: { key: string; points: number }[] = [];
  for (const row of current ?? []) {
    const raw = String(formData.get(`pv:${row.key}`) ?? "").trim();
    const points = Number(raw);
    if (!raw || !Number.isInteger(points) || Math.abs(points) > POINTS_MAX) {
      return { error: `Use whole numbers between -${POINTS_MAX} and ${POINTS_MAX}.` };
    }
    if (points !== row.points) changes.push({ key: row.key, points });
  }
  if (changes.length === 0) return { error: null, saved: true };

  for (const c of changes) {
    const { data, error } = await supabase
      .from("point_values")
      .update({ points: c.points })
      .eq("key", c.key)
      .select("key");
    if (error || !data?.length) {
      if (error) console.error("savePointValues failed", error);
      return { error: "Couldn't save the point values. Try again." };
    }
  }
  refresh();
  return { error: null, saved: true };
}

type PointsPlace = { eventId: string } | { reportId: string };

function placeRow(place: PointsPlace) {
  if ("eventId" in place) return isUuid(place.eventId) ? { event_id: place.eventId } : null;
  return isUuid(place.reportId) ? { report_id: place.reportId } : null;
}

/**
 * Takes an event's (or a trip report's) points off your own total. Only
 * ever your own, and a no-show still counts (the points_removed migration).
 */
export async function removeMyPoints(place: PointsPlace): Promise<PointsResult> {
  const me = await requireMember();
  const row = placeRow(place);
  if (!row) return { error: "Couldn't find those points." };
  const supabase = await createClient();
  const { error } = await supabase.from("points_removed").insert({ member_id: me.id, ...row });
  // Already removed (23505) is fine.
  if (error && error.code !== "23505") {
    console.error("removeMyPoints failed", error);
    return { error: "Couldn't remove them. Try again." };
  }
  refresh();
  return { error: null };
}

/** Counts them again. */
export async function restoreMyPoints(place: PointsPlace): Promise<PointsResult> {
  const me = await requireMember();
  const row = placeRow(place);
  if (!row) return { error: "Couldn't find those points." };
  const supabase = await createClient();
  let q = supabase.from("points_removed").delete().eq("member_id", me.id);
  q = "event_id" in row ? q.eq("event_id", row.event_id) : q.eq("report_id", row.report_id);
  const { error } = await q;
  if (error) {
    console.error("restoreMyPoints failed", error);
    return { error: "Couldn't put them back. Try again." };
  }
  refresh();
  return { error: null };
}
