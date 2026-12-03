// Spots: saved places such as fishing holes and mushroom patches. Shared by
// the server (form checks) and the browser (kind labels).

export const SPOT_KINDS = {
  fishing: { label: "Fishing", emoji: "🎣" },
  mushrooms: { label: "Mushrooms", emoji: "🍄" },
  berries: { label: "Berries", emoji: "🫐" },
  camping: { label: "Camping", emoji: "⛺" },
  swimming: { label: "Swimming", emoji: "🏊" },
  viewpoint: { label: "Viewpoint", emoji: "🌄" },
  other: { label: "Other", emoji: "📍" },
} as const;

export type SpotKind = keyof typeof SPOT_KINDS;

export type SpotRow = {
  id: string;
  circle_id: string | null;
  created_by: string | null;
  kind: SpotKind;
  name: string;
  notes: string | null;
  lat: number;
  lng: number;
  created_at: string;
};

export const SPOT_COLUMNS = "id, circle_id, created_by, kind, name, notes, lat, lng, created_at";

export const SPOT_NAME_MAX = 80;
export const SPOT_NOTES_MAX = 2000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const round = (n: number) => Math.round(n * 1e6) / 1e6;

export type SpotFields = Pick<SpotRow, "circle_id" | "kind" | "name" | "notes" | "lat" | "lng">;

/** Reads and checks the spot form. */
export function parseSpotForm(formData: FormData): { ok: true; fields: SpotFields } | { ok: false; error: string } {
  const name = String(formData.get("name") ?? "").trim().replace(/\s+/g, " ");
  if (name.length < 1 || name.length > SPOT_NAME_MAX) {
    return { ok: false, error: `Give the spot a name of up to ${SPOT_NAME_MAX} characters.` };
  }

  const kind = String(formData.get("kind") ?? "");
  if (!Object.hasOwn(SPOT_KINDS, kind)) return { ok: false, error: "Pick what kind of spot it is." };

  const audience = String(formData.get("audience") ?? "");
  if (audience !== "everyone" && !UUID.test(audience)) return { ok: false, error: "Pick who can see it." };

  const notes = String(formData.get("notes") ?? "").trim();
  if (notes.length > SPOT_NOTES_MAX) {
    return { ok: false, error: `Keep the notes under ${SPOT_NOTES_MAX.toLocaleString()} characters.` };
  }

  const latRaw = String(formData.get("lat") ?? "").trim();
  const lngRaw = String(formData.get("lng") ?? "").trim();
  const lat = Number(latRaw);
  const lng = Number(lngRaw);
  if (!latRaw || !lngRaw || !Number.isFinite(lat) || !Number.isFinite(lng)) {
    return { ok: false, error: "Drop a pin on the map where the spot is." };
  }
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return { ok: false, error: "That pin isn't on the map. Drop it again." };
  }

  return {
    ok: true,
    fields: {
      circle_id: audience === "everyone" ? null : audience,
      kind: kind as SpotKind,
      name,
      notes: notes || null,
      lat: round(lat),
      lng: round(lng),
    },
  };
}
