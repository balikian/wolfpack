// Trip reports: shared by the pages, the form (browser) and the actions.
// The rules live in the database (the trip_reports migration).

import type { EventKind } from "@/lib/events";

export type TripReport = {
  id: string;
  event_id: string | null;
  circle_id: string | null;
  album_id: string | null;
  author_id: string | null;
  kind: EventKind;
  /** The trip's day, "2026-12-06". */
  trip_date: string;
  title: string;
  place_name: string | null;
  body: string;
  cond_road: string | null;
  cond_trail: string | null;
  cond_snow: string | null;
  cond_water: string | null;
  cond_bugs: string | null;
  cond_crowds: string | null;
  miles: number | null;
  gain_ft: number | null;
  duration_minutes: number | null;
  difficulty: number | null;
  rating: number | null;
  haul: string | null;
  created_at: string;
  updated_at: string;
};

export const REPORT_COLUMNS =
  "id, event_id, circle_id, album_id, author_id, kind, trip_date, title, place_name, body, cond_road, cond_trail, cond_snow, cond_water, cond_bugs, cond_crowds, miles, gain_ft, duration_minutes, difficulty, rating, haul, created_at, updated_at";

/** For lists: enough to show a card. */
export const REPORT_CARD_COLUMNS =
  "id, event_id, circle_id, author_id, kind, trip_date, title, place_name, rating, miles, created_at";

export type ReportCard = Pick<
  TripReport,
  "id" | "event_id" | "circle_id" | "author_id" | "kind" | "trip_date" | "title" | "place_name" | "rating" | "miles" | "created_at"
>;

export type ConditionKey = "cond_road" | "cond_trail" | "cond_snow" | "cond_water" | "cond_bugs" | "cond_crowds";

export const CONDITIONS: { key: ConditionKey; label: string; placeholder: string }[] = [
  { key: "cond_road", label: "Road and parking", placeholder: "Potholes after the bridge; lot full by 9" },
  { key: "cond_trail", label: "Trail", placeholder: "Muddy first mile, one big blowdown" },
  { key: "cond_snow", label: "Snow and ice", placeholder: "Patchy above 4,000 ft; spikes helped" },
  { key: "cond_water", label: "Water", placeholder: "Creek running high; filled up at the lake" },
  { key: "cond_bugs", label: "Bugs", placeholder: "Mosquitoes at camp after dusk" },
  { key: "cond_crowds", label: "Crowds", placeholder: "Busy on top, quiet on the way down" },
];

export const DIFFICULTIES = ["Easy", "Moderate", "Hard", "Brutal"] as const;

export const TEXT_MAX = {
  title: 100,
  place_name: 120,
  body: 20000,
  condition: 500,
  haul: 2000,
  comment: 4000,
} as const;

/** Which parts of the form a kind of trip gets. Rating and the write-up are on every one. */
export function reportSections(kind: string): { stats: boolean; conditions: boolean; haul: string | null } {
  const outdoors = kind !== "party" && kind !== "hangout";
  const haul =
    kind === "fishing" ? "What you caught" : kind === "mushrooms" ? "What you found" : kind === "other" ? "Haul" : null;
  return { stats: outdoors, conditions: outdoors, haul };
}

/** "3 h 20 min", "45 min", "2 days 4 h". */
export function formatDuration(minutes: number): string {
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  const parts = [days && `${days} ${days === 1 ? "day" : "days"}`, hours && `${hours} h`, mins && `${mins} min`];
  return parts.filter(Boolean).join(" ");
}

/** The stats on one line: "8.4 mi · 2,300 ft gain · 5 h · Hard". */
export function statsLine(r: Pick<TripReport, "miles" | "gain_ft" | "duration_minutes" | "difficulty">): string {
  return [
    r.miles !== null && `${Number(r.miles)} mi`,
    r.gain_ft !== null && `${r.gain_ft.toLocaleString("en-US")} ft gain`,
    r.duration_minutes !== null && formatDuration(r.duration_minutes),
    r.difficulty !== null && DIFFICULTIES[r.difficulty - 1],
  ]
    .filter(Boolean)
    .join(" · ");
}

/** "★★★★☆" */
export function stars(rating: number): string {
  return "★".repeat(rating) + "☆".repeat(5 - rating);
}

/** The values the form starts with. */
export type ReportFormValues = {
  kind: string;
  trip_date: string;
  audience: string;
  title: string;
  place_name: string;
  body: string;
  conditions: Record<ConditionKey, string>;
  miles: string;
  gain_ft: string;
  hours: string;
  minutes: string;
  difficulty: string;
  rating: string;
  haul: string;
};

export function formValuesFrom(r: TripReport): ReportFormValues {
  const d = r.duration_minutes;
  return {
    kind: r.kind,
    trip_date: r.trip_date,
    audience: r.circle_id ?? "everyone",
    title: r.title,
    place_name: r.place_name ?? "",
    body: r.body,
    conditions: Object.fromEntries(CONDITIONS.map((c) => [c.key, r[c.key] ?? ""])) as Record<ConditionKey, string>,
    miles: r.miles === null ? "" : String(Number(r.miles)),
    gain_ft: r.gain_ft === null ? "" : String(r.gain_ft),
    hours: d === null ? "" : String(Math.floor(d / 60)),
    minutes: d === null ? "" : String(d % 60),
    difficulty: r.difficulty === null ? "" : String(r.difficulty),
    rating: r.rating === null ? "" : String(r.rating),
    haul: r.haul ?? "",
  };
}

// ---------------------------------------------------------------------------
// Photos in the story
// ---------------------------------------------------------------------------
//
// A photo sits on a line of its own in the story. Saved, it's
// "[photo:<photo id>]"; in the form it shows as "[Photo 3]", numbered for
// the strip of thumbnails under the box. A photo picked in the form but not
// uploaded yet is saved for a moment as "[photo:new-3]", until its upload
// finishes (finishReportPhotos).

const SAVED_MARKER = /^\s*\[photo:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|new-\d+)\]\s*$/i;
const FORM_MARKER = /^\s*\[photo (\d+)\]\s*$/i;

/** "[photo:<id>]" for a saved photo, "new-3" for one waiting to upload. */
export function photoMarker(id: string): string {
  return `[photo:${id}]`;
}

/** The marker on a line, if it is one: a photo id, or "new-<n>". */
export function markerOnLine(line: string): string | null {
  return SAVED_MARKER.exec(line)?.[1].toLowerCase() ?? null;
}

/** "[Photo 3]" on a line of the form: 3. */
export function formNumberOnLine(line: string): number | null {
  const m = FORM_MARKER.exec(line);
  return m ? Number(m[1]) : null;
}

/** The saved photo ids in a story, in order, once each. */
export function storyPhotoIds(body: string): string[] {
  const ids = body.split("\n").flatMap((line) => {
    const id = markerOnLine(line);
    return id && !id.startsWith("new-") ? [id] : [];
  });
  return [...new Set(ids)];
}

/** The story in pieces: runs of text, and photos where they sit. */
export function storyParts(body: string): ({ text: string } | { photoId: string })[] {
  const parts: ({ text: string } | { photoId: string })[] = [];
  let text: string[] = [];
  const flush = () => {
    const t = text.join("\n").trim();
    if (t) parts.push({ text: t });
    text = [];
  };
  for (const line of body.split("\n")) {
    const id = markerOnLine(line);
    if (id && !id.startsWith("new-")) {
      flush();
      parts.push({ photoId: id });
    } else if (!id) {
      text.push(line);
    }
  }
  flush();
  return parts;
}
