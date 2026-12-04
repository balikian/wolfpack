import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { Circle } from "@/lib/circles";

/** Circles first, since spots are shared with a circle by default; Everyone last. */
export function spotAudienceOptions(circles: Circle[]) {
  return [
    ...circles.map((c) => ({
      value: c.id,
      label: `${c.emoji ?? "◯"} ${c.name}${c.kind === "secret" ? " (secret)" : ""}`,
    })),
    { value: "everyone", label: "Everyone in the pack" },
  ];
}

/** Circles by id, for labelling whom each spot is shared with. */
export async function circlesById(ids: (string | null)[]): Promise<Map<string, Circle>> {
  const wanted = [...new Set(ids.filter((id): id is string => !!id))];
  if (wanted.length === 0) return new Map();
  const supabase = await createClient();
  const { data } = await supabase
    .from("circles")
    .select("id, name, emoji, kind")
    .in("id", wanted)
    .returns<Circle[]>();
  return new Map((data ?? []).map((c) => [c.id, c]));
}

export function audienceLabel(circle: Circle | null | undefined): string {
  return circle ? `${circle.emoji ?? "◯"} ${circle.name}` : "Everyone";
}
