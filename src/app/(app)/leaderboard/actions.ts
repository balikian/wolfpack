"use server";

import { refresh } from "next/cache";
import { requireMember } from "@/lib/members";
import { createClient } from "@/lib/supabase/server";
import { POINTS_MAX } from "@/lib/points";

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
