import "server-only";
import { createClient } from "@/lib/supabase/server";
import { CHECK_IN_HOURS, EVENT_COLUMNS, eventPhase, type EventRow } from "@/lib/events";
import type { CheckIn, CrewEntry, LedgerRow, PointValue } from "@/lib/points";
import { dayStartIso, siteDay } from "@/lib/time";

/** An event's check-ins and its chefs or hosts. */
export async function loadAttendance(eventId: string): Promise<{ checkIns: CheckIn[]; crew: CrewEntry[] }> {
  const supabase = await createClient();
  const [{ data: checkIns }, { data: crew }] = await Promise.all([
    supabase.from("event_check_ins").select("member_id, attended").eq("event_id", eventId).returns<CheckIn[]>(),
    supabase
      .from("event_roles")
      .select("role, night, member_id")
      .eq("event_id", eventId)
      .order("created_at")
      .returns<CrewEntry[]>(),
  ]);
  return { checkIns: checkIns ?? [], crew: crew ?? [] };
}

/**
 * Point rows from events that started in a year (site time), and trip
 * reports from trips in it. Only what
 * this person can see: a circle's events count only for people in that
 * circle.
 */
export async function loadLedger(year: number): Promise<LedgerRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("points_ledger")
    .select("member_id, event_id, earned_at, reason, times, points, report_id")
    .gte("earned_at", dayStartIso(`${year}-01-01`))
    .lt("earned_at", dayStartIso(`${year + 1}-01-01`))
    .returns<LedgerRow[]>();
  if (error) console.error("loadLedger failed", error);
  return data ?? [];
}

/** The years with events, from the first one this person can see to now. */
export async function loadPointYears(now: Date): Promise<number[]> {
  const supabase = await createClient();
  const thisYear = Number(siteDay(now).slice(0, 4));
  const { data } = await supabase
    .from("events")
    .select("starts_at")
    .order("starts_at")
    .limit(1)
    .maybeSingle<{ starts_at: string }>();
  const first = data ? Math.min(Number(siteDay(new Date(data.starts_at)).slice(0, 4)), thisYear) : thisYear;
  return Array.from({ length: thisYear - first + 1 }, (_, i) => thisYear - i);
}

export async function loadPointValues(): Promise<PointValue[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("point_values").select("key, points, label").order("sort").returns<PointValue[]>();
  return data ?? [];
}

/**
 * Events this person said they'd go to (or might), where check-in is open
 * and they haven't checked in yet. Earliest first.
 */
export async function loadCheckInsDue(meId: string, now: Date): Promise<EventRow[]> {
  const supabase = await createClient();
  // Multi-day trips can run a couple of weeks; check-in is open 48 hours past the end.
  const since = new Date(now.getTime() - (16 * 24 + CHECK_IN_HOURS) * 60 * 60 * 1000).toISOString();
  const { data } = await supabase
    .from("events")
    .select(EVENT_COLUMNS)
    .gte("starts_at", since)
    .lte("starts_at", now.toISOString())
    .order("starts_at")
    .returns<EventRow[]>();
  const open = (data ?? []).filter((e) => eventPhase(e, now) === "check-in");
  if (open.length === 0) return [];

  const ids = open.map((e) => e.id);
  const [{ data: rsvps }, { data: done }] = await Promise.all([
    supabase
      .from("event_rsvps")
      .select("event_id")
      .eq("member_id", meId)
      .in("event_id", ids)
      .in("status", ["going", "maybe"])
      .returns<{ event_id: string }[]>(),
    supabase.from("event_check_ins").select("event_id").eq("member_id", meId).in("event_id", ids).returns<{ event_id: string }[]>(),
  ]);
  const said = new Set((rsvps ?? []).map((r) => r.event_id));
  const checked = new Set((done ?? []).map((d) => d.event_id));
  return open.filter((e) => said.has(e.id) && !checked.has(e.id));
}
