import "server-only";
import { isUuid } from "@/lib/circles";
import { localInputToIso, siteDay } from "@/lib/time";
import { normalizeTrailUrl } from "@/lib/trails";

// `color` is the kind's trail-blaze color (a CSS color from globals.css).
// `startTime` is what a new event's start time is set to when that kind is
// picked: outdoor trips start early, parties in the evening. `carpools` and
// `bringList` say whether its page has those. `crew` is who gets named on
// it for points: chefs and sous chefs each night of a campout, or the
// hosts of a party. The labels read naturally in emails ("posted a
// mushroom hunt").
export const EVENT_KINDS = {
  hike: { label: "Hike", emoji: "🥾", color: "var(--blaze)", startTime: "08:00", carpools: true, bringList: true, crew: null },
  fishing: { label: "Fishing trip", emoji: "🎣", color: "var(--river)", startTime: "08:00", carpools: true, bringList: true, crew: null },
  mushrooms: { label: "Mushroom hunt", emoji: "🍄", color: "var(--gold)", startTime: "08:00", carpools: true, bringList: true, crew: null },
  camping: { label: "Camping trip", emoji: "⛺", color: "var(--forest)", startTime: "08:00", carpools: true, bringList: true, crew: "kitchen" },
  party: { label: "Party", emoji: "🎉", color: "var(--berry)", startTime: "18:00", carpools: false, bringList: true, crew: "hosts" },
  hangout: { label: "Get-together", emoji: "🍻", color: "var(--gold)", startTime: "18:00", carpools: false, bringList: true, crew: "hosts" },
  other: { label: "Other", emoji: "📅", color: "var(--river)", startTime: "08:00", carpools: true, bringList: true, crew: null },
} as const;

export type EventKind = keyof typeof EVENT_KINDS;
export type RsvpStatus = "going" | "maybe" | "no";

export type EventRow = {
  id: string;
  circle_id: string | null;
  created_by: string | null;
  kind: EventKind;
  title: string;
  description: string | null;
  starts_at: string;
  ends_at: string | null;
  location_name: string | null;
  lat: number | null;
  lng: number | null;
  meetup_name: string | null;
  meetup_lat: number | null;
  meetup_lng: number | null;
  meetup_at: string | null;
  trail_url: string | null;
};

export const EVENT_COLUMNS =
  "id, circle_id, created_by, kind, title, description, starts_at, ends_at, location_name, lat, lng, meetup_name, meetup_lat, meetup_lng, meetup_at, trail_url";

export type Rsvp = { event_id: string; member_id: string; status: RsvpStatus };

/**
 * When an event counts as over: its end, or 4 hours after it starts. (The
 * database uses the same rule: event_ends_at in the check_ins_and_points
 * migration.)
 */
export function eventEndMs(e: Pick<EventRow, "starts_at" | "ends_at">): number {
  return e.ends_at
    ? new Date(e.ends_at).getTime()
    : new Date(e.starts_at).getTime() + 4 * 60 * 60 * 1000;
}

/** Check-in stays open this long after an event ends. */
export const CHECK_IN_HOURS = 48;

/**
 * Where an event is in its life: "before" it starts (RSVPs can change),
 * "check-in" from the start until 48 hours after it ends, then "after".
 */
export function eventPhase(e: Pick<EventRow, "starts_at" | "ends_at">, now: Date): "before" | "check-in" | "after" {
  const t = now.getTime();
  if (t < new Date(e.starts_at).getTime()) return "before";
  return t < eventEndMs(e) + CHECK_IN_HOURS * 60 * 60 * 1000 ? "check-in" : "after";
}

/**
 * How many nights an event spans, in site time: Fri to Sun is 2. Same day,
 * or no end time, is 1. (The database: event_nights.)
 */
export function eventNights(e: Pick<EventRow, "starts_at" | "ends_at">): number {
  const day = (iso: string) => Date.parse(`${siteDay(new Date(iso))}T00:00Z`);
  const days = Math.round((day(e.ends_at ?? e.starts_at) - day(e.starts_at)) / 86_400_000);
  return Math.max(1, days);
}

export type EventFields = Omit<EventRow, "id" | "created_by">;

function text(formData: FormData, name: string, max: number): string | null | false {
  const v = String(formData.get(name) ?? "").trim();
  if (v.length > max) return false;
  return v || null;
}

function pin(
  formData: FormData,
  latName: string,
  lngName: string,
): { lat: number | null; lng: number | null } | null {
  const latRaw = String(formData.get(latName) ?? "").trim();
  const lngRaw = String(formData.get(lngName) ?? "").trim();
  if (!latRaw && !lngRaw) return { lat: null, lng: null };
  const lat = Number(latRaw);
  const lng = Number(lngRaw);
  if (!latRaw || !lngRaw || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { lat, lng };
}

/** Reads and checks the event form. */
export function parseEventForm(
  formData: FormData,
): { ok: true; fields: EventFields } | { ok: false; error: string } {
  const kind = String(formData.get("kind") ?? "");
  if (!Object.hasOwn(EVENT_KINDS, kind)) return { ok: false, error: "Choose what kind of event it is." };

  const title = String(formData.get("title") ?? "").trim();
  if (title.length < 1 || title.length > 100) {
    return { ok: false, error: "Give it a title of up to 100 characters." };
  }

  const description = text(formData, "description", 5000);
  if (description === false) return { ok: false, error: "Keep the details under 5,000 characters." };

  const audience = String(formData.get("audience") ?? "");
  if (audience !== "everyone" && !isUuid(audience)) {
    return { ok: false, error: "Choose who it's for." };
  }

  // The form has separate date and time boxes, in site time.
  const field = (name: string) => String(formData.get(name) ?? "").trim();
  // Time boxes send HH:mm (some browsers add :ss, which is dropped).
  const at = (date: string, time: string) => localInputToIso(`${date}T${time.slice(0, 5)}`);

  const startDate = field("starts_date");
  const startTime = field("starts_time");
  if (!startDate) return { ok: false, error: "Choose the date." };
  if (!startTime) return { ok: false, error: "Enter when it starts." };
  const starts_at = at(startDate, startTime);
  if (!starts_at) return { ok: false, error: "The start date or time isn't valid." };

  // An end is optional. Without its own date it ends the same day.
  const endDate = field("ends_date");
  const endTime = field("ends_time");
  if (endDate && !endTime) return { ok: false, error: "Add an end time, or clear the end date." };
  const ends_at = endTime ? at(endDate || startDate, endTime) : null;
  if (endTime && !ends_at) return { ok: false, error: "The end date or time isn't valid." };
  if (ends_at && ends_at <= starts_at) {
    return {
      ok: false,
      error: endDate
        ? "It has to end after it starts."
        : "It has to end after it starts. For an overnight trip, add the end date.",
    };
  }

  const location_name = text(formData, "location_name", 200);
  const meetup_name = text(formData, "meetup_name", 200);
  if (location_name === false || meetup_name === false) {
    return { ok: false, error: "Keep place names under 200 characters." };
  }

  const where = pin(formData, "lat", "lng");
  const meetup = pin(formData, "meetup_lat", "meetup_lng");
  if (!where || !meetup) return { ok: false, error: "A map pin isn't valid. Clear it and drop it again." };

  // The meetup is on the start date.
  const meetupTime = field("meetup_time");
  const meetup_at = meetupTime ? at(startDate, meetupTime) : null;
  if (meetupTime && !meetup_at) return { ok: false, error: "The meetup time isn't valid." };

  // Only hikes have a trail link; the field isn't shown for other kinds.
  const trail_url = kind === "hike" ? normalizeTrailUrl(String(formData.get("trail_url") ?? "")) : null;
  if (trail_url === false) {
    return { ok: false, error: "The trail link should be a web address, like https://www.wta.org/go-hiking/hikes/…" };
  }

  return {
    ok: true,
    fields: {
      circle_id: audience === "everyone" ? null : audience,
      kind: kind as EventKind,
      title,
      description,
      starts_at,
      ends_at,
      location_name,
      lat: where.lat,
      lng: where.lng,
      meetup_name,
      meetup_lat: meetup.lat,
      meetup_lng: meetup.lng,
      meetup_at,
      trail_url,
    },
  };
}

/** Google Maps directions to a point; opens the maps app on phones. */
export function directionsUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
}
