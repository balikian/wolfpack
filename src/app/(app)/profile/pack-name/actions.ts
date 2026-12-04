"use server";

import { refresh } from "next/cache";
import { requireMember } from "@/lib/members";
import { createClient } from "@/lib/supabase/server";
import { PACK_NAME_MAX, PACK_NAME_TAKEN, tidyPackName } from "@/lib/names";
import { ANSWER_MAX, PACK_NAME_QUESTIONS, type PackNameQuestionId } from "@/lib/pack-name-questions";
import { suggestPackNames, type GenerateResult } from "@/lib/pack-name-generator";

// A rough cap so nobody runs up the API bill by accident: 20 rounds of
// suggestions per person per hour, counted per server instance.
const LIMIT = 20;
const WINDOW_MS = 60 * 60 * 1000;
const recent = new Map<string, number[]>();

function overLimit(memberId: string): boolean {
  const now = Date.now();
  const times = (recent.get(memberId) ?? []).filter((t) => now - t < WINDOW_MS);
  if (times.length >= LIMIT) {
    recent.set(memberId, times);
    return true;
  }
  times.push(now);
  recent.set(memberId, times);
  return false;
}

/** Five pack name ideas from the answers in the form. The answers aren't saved. */
export async function generatePackNames(formData: FormData): Promise<GenerateResult> {
  const me = await requireMember();

  const answers: Partial<Record<PackNameQuestionId, string>> = {};
  for (const q of PACK_NAME_QUESTIONS) {
    const v = String(formData.get(q.id) ?? "").trim().replace(/\s+/g, " ");
    if (v) answers[q.id] = v.slice(0, ANSWER_MAX);
  }
  if (Object.keys(answers).length === 0) {
    return { ok: false, error: "Answer at least one question so there's something to go on." };
  }
  if (overLimit(me.id)) {
    return { ok: false, error: "That's a lot of names for one hour. Take a break and try again later." };
  }

  const avoid = formData
    .getAll("avoid")
    .map((v) => String(v).slice(0, PACK_NAME_MAX))
    .slice(0, 50);

  // Other members' pack names, so it doesn't suggest one that's taken.
  const supabase = await createClient();
  const { data } = await supabase
    .from("members")
    .select("pack_name")
    .not("pack_name", "is", null)
    .neq("id", me.id)
    .returns<{ pack_name: string }[]>();

  return suggestPackNames({
    answers,
    realName: me.display_name,
    taken: (data ?? []).map((m) => m.pack_name),
    avoid,
  });
}

export type ChooseResult = { ok: true; name: string } | { ok: false; error: string };

/** Makes `name` the signed-in person's pack name. */
export async function choosePackName(name: string): Promise<ChooseResult> {
  const me = await requireMember();
  const packName = tidyPackName(name);
  if (!packName || packName.length > PACK_NAME_MAX) return { ok: false, error: "That name won't fit. Pick another." };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("members")
    .update({ pack_name: packName })
    .eq("id", me.id)
    .select("id")
    .returns<{ id: string }[]>();
  if (error) {
    if (error.code === "23505") return { ok: false, error: PACK_NAME_TAKEN };
    console.error("choosePackName failed", error);
    return { ok: false, error: "Couldn't save it. Try again." };
  }
  if (!data?.length) return { ok: false, error: "Couldn't save it. Try again." };

  refresh();
  return { ok: true, name: packName };
}
