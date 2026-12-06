import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { BringItem, Car, EventExtras } from "@/lib/event-extras";

type CarRow = Omit<Car, "riders">;
type RiderRow = { car_id: string; rider_id: string };

/**
 * An event's cars (with their riders), need-a-ride list and bring list.
 * Row-level security returns nothing for an event this person can't see.
 */
export async function loadEventExtras(eventId: string): Promise<EventExtras> {
  const supabase = await createClient();
  const [{ data: cars }, { data: riders }, { data: requests }, { data: items }] = await Promise.all([
    supabase
      .from("event_cars")
      .select("id, driver_id, seats, leaving_from, leaving_at, note")
      .eq("event_id", eventId)
      .order("created_at")
      .returns<CarRow[]>(),
    supabase
      .from("event_car_riders")
      .select("car_id, rider_id")
      .eq("event_id", eventId)
      .order("created_at")
      .returns<RiderRow[]>(),
    supabase
      .from("event_ride_requests")
      .select("member_id")
      .eq("event_id", eventId)
      .order("created_at")
      .returns<{ member_id: string }[]>(),
    supabase
      .from("event_bring_items")
      .select("id, name, added_by, claimed_by, added_by_guest, claimed_by_guest")
      .eq("event_id", eventId)
      .order("created_at")
      .returns<BringItem[]>(),
  ]);

  const ridersOf = new Map<string, string[]>();
  for (const r of riders ?? []) {
    if (!ridersOf.has(r.car_id)) ridersOf.set(r.car_id, []);
    ridersOf.get(r.car_id)!.push(r.rider_id);
  }
  return {
    cars: (cars ?? []).map((c) => ({ ...c, riders: ridersOf.get(c.id) ?? [] })),
    needRide: (requests ?? []).map((r) => r.member_id),
    items: items ?? [],
  };
}
