import "server-only";
import { isUuid } from "@/lib/circles";
import { EVENT_KINDS } from "@/lib/events";
import { siteDay } from "@/lib/time";
import { CONDITIONS, TEXT_MAX, reportSections, type ConditionKey } from "@/lib/trip-reports";

export type ReportFields = {
  title: string;
  place_name: string | null;
  body: string;
  miles: number | null;
  gain_ft: number | null;
  duration_minutes: number | null;
  difficulty: number | null;
  rating: number | null;
  haul: string | null;
} & Record<ConditionKey, string | null>;

/** A standalone report also says what kind of trip, when, and who sees it. */
export type StandaloneFields = { kind: string; trip_date: string; circle_id: string | null };

type Parsed<T> = { ok: true; fields: T } | { ok: false; error: string };

function text(formData: FormData, name: string, max: number): string | null | false {
  const v = String(formData.get(name) ?? "").trim();
  if (v.length > max) return false;
  return v || null;
}

/** A whole number (or one decimal for miles) in range, blank for none, false if it's not a number. */
function num(formData: FormData, name: string, min: number, max: number, decimals = 0): number | null | false {
  const raw = String(formData.get(name) ?? "").trim().replace(/,/g, "");
  if (!raw) return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < min || n > max) return false;
  const f = 10 ** decimals;
  return Math.round(n * f) / f;
}

/**
 * Reads and checks the report form. `kind` is the trip's kind (the event's,
 * or the one picked on the form): it says which parts apply, and the rest
 * are cleared.
 */
export function parseReportForm(formData: FormData, kind: string): Parsed<ReportFields> {
  const title = String(formData.get("title") ?? "").trim();
  if (title.length < 1 || title.length > TEXT_MAX.title) {
    return { ok: false, error: `Give it a title of up to ${TEXT_MAX.title} characters.` };
  }
  const body = String(formData.get("body") ?? "").trim();
  if (!body) return { ok: false, error: "Write a few lines about how it went." };
  if (body.length > TEXT_MAX.body) return { ok: false, error: "Keep the write-up under 20,000 characters." };

  const place_name = text(formData, "place_name", TEXT_MAX.place_name);
  if (place_name === false) return { ok: false, error: `Keep the place under ${TEXT_MAX.place_name} characters.` };

  const sections = reportSections(kind);
  const conditions = {} as Record<ConditionKey, string | null>;
  for (const c of CONDITIONS) {
    const v = sections.conditions ? text(formData, c.key, TEXT_MAX.condition) : null;
    if (v === false) return { ok: false, error: `Keep "${c.label}" under ${TEXT_MAX.condition} characters.` };
    conditions[c.key] = v;
  }

  let miles: number | null = null;
  let gain_ft: number | null = null;
  let duration_minutes: number | null = null;
  let difficulty: number | null = null;
  if (sections.stats) {
    const m = num(formData, "miles", 0.1, 1000, 1);
    if (m === false) return { ok: false, error: "Miles should be a number, like 8.4." };
    const g = num(formData, "gain_ft", 0, 50000);
    if (g === false) return { ok: false, error: "Elevation gain should be feet, like 2300." };
    const h = num(formData, "hours", 0, 720);
    const min = num(formData, "minutes", 0, 59);
    if (h === false || min === false) return { ok: false, error: "Check the hours and minutes." };
    const total = (h ?? 0) * 60 + (min ?? 0);
    const d = num(formData, "difficulty", 1, 4);
    if (d === false) return { ok: false, error: "Pick how hard it was." };
    miles = m;
    gain_ft = g;
    duration_minutes = total > 0 ? total : null;
    difficulty = d;
  }

  const rating = num(formData, "rating", 1, 5);
  if (rating === false) return { ok: false, error: "Pick 1 to 5 stars, or none." };

  const haul = sections.haul ? text(formData, "haul", TEXT_MAX.haul) : null;
  if (haul === false) return { ok: false, error: `Keep "${sections.haul}" under ${TEXT_MAX.haul} characters.` };

  return {
    ok: true,
    fields: { title, place_name, body, ...conditions, miles, gain_ft, duration_minutes, difficulty, rating, haul },
  };
}

/** The kind, date and audience of a standalone report. */
export function parseStandalone(formData: FormData, now: Date): Parsed<StandaloneFields> {
  const kind = String(formData.get("kind") ?? "");
  if (!Object.hasOwn(EVENT_KINDS, kind)) return { ok: false, error: "Choose what kind of trip it was." };
  const trip_date = String(formData.get("trip_date") ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trip_date) || Number.isNaN(Date.parse(trip_date))) {
    return { ok: false, error: "Choose the date of the trip." };
  }
  if (trip_date > siteDay(now)) return { ok: false, error: "A trip report is for a trip that has happened." };
  const audience = String(formData.get("audience") ?? "");
  if (audience !== "everyone" && !isUuid(audience)) return { ok: false, error: "Choose who can see it." };
  return { ok: true, fields: { kind, trip_date, circle_id: audience === "everyone" ? null : audience } };
}
