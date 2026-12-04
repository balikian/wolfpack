// Spots: saved places such as fishing holes and mushroom patches. Shared by
// the server (form checks) and the browser (kind labels).

// `color` is the kind's trail-blaze color (a CSS color from globals.css).
export const SPOT_KINDS = {
  fishing: { label: "Fishing", emoji: "🎣", color: "var(--river)" },
  mushrooms: { label: "Mushrooms", emoji: "🍄", color: "var(--gold)" },
  berries: { label: "Berries", emoji: "🫐", color: "var(--berry)" },
  camping: { label: "Camping", emoji: "⛺", color: "var(--forest)" },
  swimming: { label: "Swimming", emoji: "🏊", color: "var(--river)" },
  viewpoint: { label: "Viewpoint", emoji: "🌄", color: "var(--blaze)" },
  other: { label: "Other", emoji: "📍", color: "var(--muted)" },
} as const;

/** Months for "when it's good", 1 = January. */
export const MONTHS = [
  { n: 1, short: "J", name: "January" },
  { n: 2, short: "F", name: "February" },
  { n: 3, short: "M", name: "March" },
  { n: 4, short: "A", name: "April" },
  { n: 5, short: "M", name: "May" },
  { n: 6, short: "J", name: "June" },
  { n: 7, short: "J", name: "July" },
  { n: 8, short: "A", name: "August" },
  { n: 9, short: "S", name: "September" },
  { n: 10, short: "O", name: "October" },
  { n: 11, short: "N", name: "November" },
  { n: 12, short: "D", name: "December" },
] as const;

/** "August to November", "March, May and July", or "" for none. */
export function describeMonths(months: number[]): string {
  const set = [...new Set(months)].filter((m) => m >= 1 && m <= 12).sort((a, b) => a - b);
  if (set.length === 0) return "";
  if (set.length === 12) return "All year";
  // Runs of consecutive months, wrapping from December into January.
  const runs: number[][] = [];
  for (const m of set) {
    const last = runs[runs.length - 1];
    if (last && last[last.length - 1] === m - 1) last.push(m);
    else runs.push([m]);
  }
  if (runs.length > 1 && runs[0][0] === 1 && runs[runs.length - 1].at(-1) === 12) {
    runs[0] = [...runs.pop()!, ...runs[0]];
  }
  const name = (m: number) => MONTHS[m - 1].name;
  const parts = runs.map((r) => (r.length >= 3 ? `${name(r[0])} to ${name(r.at(-1)!)}` : r.map(name).join(" and ")));
  return parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}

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
  good_months: number[];
  created_at: string;
};

export const SPOT_COLUMNS = "id, circle_id, created_by, kind, name, notes, lat, lng, good_months, created_at";

export const SPOT_NAME_MAX = 80;
export const SPOT_NOTES_MAX = 2000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const round = (n: number) => Math.round(n * 1e6) / 1e6;

export type SpotFields = Pick<SpotRow, "circle_id" | "kind" | "name" | "notes" | "lat" | "lng" | "good_months">;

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

  const months = formData.getAll("month").map((m) => Number(m));
  if (months.some((m) => !Number.isInteger(m) || m < 1 || m > 12)) {
    return { ok: false, error: "Pick months from the list." };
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
      good_months: [...new Set(months)].sort((a, b) => a - b),
    },
  };
}
