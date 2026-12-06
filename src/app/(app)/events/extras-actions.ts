"use server";

import { refresh } from "next/cache";
import { after } from "next/server";
import { requireMember } from "@/lib/members";
import { createClient } from "@/lib/supabase/server";
import { isUuid } from "@/lib/circles";
import { localInputToIso } from "@/lib/time";
import { notifyCarpool, notifyRsvp, type CarpoolChange } from "@/lib/notify";
import { BRING_ITEM_MAX, CAR_MAX_SEATS, CAR_NOTE_MAX, CAR_PLACE_MAX } from "@/lib/event-extras";

// Carpools and bring lists. Every write runs as the signed-in person, so
// row-level security and the database's own checks decide (see the
// carpools_and_bring_lists migration); their messages are shown as they are.

export type ExtrasResult = { error: string | null };

type DbError = { code?: string; message: string };

function explain(error: DbError, fallback: string): string {
  // Raised by the database's checks in plain words ("That car is full.").
  if (error.code === "P0001") return error.message;
  if (error.code === "42501") return "You can't do that here.";
  return fallback;
}

const ok = (): ExtrasResult => {
  refresh();
  return { error: null };
};

function tell(change: CarpoolChange, actorId: string) {
  after(() => notifyCarpool(change, actorId));
}

/** Sorting out a ride counts as going, unless they've already answered. */
async function markGoing(supabase: Awaited<ReturnType<typeof createClient>>, eventId: string, memberId: string) {
  // Only a new answer comes back (ignoreDuplicates); tell the event's maker.
  const { data } = await supabase
    .from("event_rsvps")
    .upsert({ event_id: eventId, member_id: memberId, status: "going" }, { onConflict: "event_id,member_id", ignoreDuplicates: true })
    .select("member_id");
  if (data?.length) after(() => notifyRsvp(eventId, { memberId }, "going"));
}

type CarFields = { seats: number; leaving_from: string | null; leaving_at: string | null; note: string | null };

function parseCar(formData: FormData): { ok: true; fields: CarFields } | { ok: false; error: string } {
  const seats = Number(formData.get("seats"));
  if (!Number.isInteger(seats) || seats < 1 || seats > CAR_MAX_SEATS) {
    return { ok: false, error: `Pick between 1 and ${CAR_MAX_SEATS} seats.` };
  }
  const text = (name: string) => String(formData.get(name) ?? "").trim().replace(/\s+/g, " ") || null;
  const leaving_from = text("leaving_from");
  if (leaving_from && leaving_from.length > CAR_PLACE_MAX) return { ok: false, error: "That place name is too long." };
  const note = String(formData.get("note") ?? "").trim() || null;
  if (note && note.length > CAR_NOTE_MAX) return { ok: false, error: `Keep the note under ${CAR_NOTE_MAX} characters.` };
  const at = String(formData.get("leaving_at") ?? "").trim();
  const leaving_at = at ? localInputToIso(at) : null;
  if (at && !leaving_at) return { ok: false, error: "That time doesn't look right." };
  return { ok: true, fields: { seats, leaving_from, leaving_at, note } };
}

// ---------------------------------------------------------------------------
// Cars
// ---------------------------------------------------------------------------

export async function offerCar(eventId: string, _prev: ExtrasResult, formData: FormData): Promise<ExtrasResult> {
  const me = await requireMember();
  if (!isUuid(eventId)) return { error: "That event doesn't exist." };
  const parsed = parseCar(formData);
  if (!parsed.ok) return { error: parsed.error };

  const supabase = await createClient();
  const { error } = await supabase.from("event_cars").insert({ event_id: eventId, driver_id: me.id, ...parsed.fields });
  if (error) {
    if (error.code === "23505") return { error: "You've already offered your car to this." };
    console.error("offerCar failed", error);
    return { error: explain(error, "Couldn't add your car. Try again.") };
  }
  await markGoing(supabase, eventId, me.id);
  return ok();
}

export async function updateCar(carId: string, _prev: ExtrasResult, formData: FormData): Promise<ExtrasResult> {
  const me = await requireMember();
  if (!isUuid(carId)) return { error: "That car isn't going any more." };
  const parsed = parseCar(formData);
  if (!parsed.ok) return { error: parsed.error };

  const supabase = await createClient();
  const { data: before } = await supabase
    .from("event_cars")
    .select("leaving_from, leaving_at")
    .eq("id", carId)
    .maybeSingle<{ leaving_from: string | null; leaving_at: string | null }>();
  const { data, error } = await supabase.from("event_cars").update(parsed.fields).eq("id", carId).select("id");
  if (error) {
    console.error("updateCar failed", error);
    return { error: explain(error, "Couldn't save your car. Try again.") };
  }
  if (!data?.length) return { error: "Only the driver can change a car." };

  const moved =
    before &&
    (before.leaving_from !== parsed.fields.leaving_from ||
      (before.leaving_at ? Date.parse(before.leaving_at) : null) !==
        (parsed.fields.leaving_at ? Date.parse(parsed.fields.leaving_at) : null));
  if (moved) tell({ kind: "car-changed", carId }, me.id);
  return ok();
}

export async function cancelCar(eventId: string, carId: string, driverId: string): Promise<ExtrasResult> {
  const me = await requireMember();
  if (!isUuid(carId)) return { error: "That car isn't going any more." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("cancel_car", { car: carId });
  if (error) {
    console.error("cancelCar failed", error);
    return { error: explain(error, "Couldn't call the car off. Try again.") };
  }
  const riderIds = (data as string[] | null) ?? [];
  if (riderIds.length) tell({ kind: "car-cancelled", eventId, driverId, riderIds }, me.id);
  return ok();
}

export async function removeRider(eventId: string, carId: string, driverId: string, riderId: string): Promise<ExtrasResult> {
  const me = await requireMember();
  if (!isUuid(carId) || !isUuid(riderId)) return { error: "Couldn't take them out." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("remove_rider", { car: carId, rider: riderId });
  if (error) {
    console.error("removeRider failed", error);
    return { error: explain(error, "Couldn't take them out. Try again.") };
  }
  if (data) tell({ kind: "rider-removed", eventId, driverId, riderId }, me.id);
  return ok();
}

// ---------------------------------------------------------------------------
// Seats and the need-a-ride list
// ---------------------------------------------------------------------------

export async function takeSeat(eventId: string, carId: string): Promise<ExtrasResult> {
  const me = await requireMember();
  if (!isUuid(eventId) || !isUuid(carId)) return { error: "That car isn't going any more." };
  const supabase = await createClient();
  const { error } = await supabase.from("event_car_riders").insert({ car_id: carId, rider_id: me.id });
  if (error) {
    if (error.code === "23505") return { error: "You already have a seat in a car to this." };
    console.error("takeSeat failed", error);
    return { error: explain(error, "Couldn't get you a seat. Try again.") };
  }
  await markGoing(supabase, eventId, me.id);
  tell({ kind: "seat-taken", carId, riderId: me.id }, me.id);
  return ok();
}

export async function giveUpSeat(carId: string): Promise<ExtrasResult> {
  const me = await requireMember();
  if (!isUuid(carId)) return { error: "Couldn't give up your seat." };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("event_car_riders")
    .delete()
    .eq("car_id", carId)
    .eq("rider_id", me.id)
    .select("car_id");
  if (error || !data?.length) {
    if (error) console.error("giveUpSeat failed", error);
    return { error: "Couldn't give up your seat. Try again." };
  }
  tell({ kind: "seat-given-up", carId, riderId: me.id }, me.id);
  return ok();
}

export async function askForRide(eventId: string): Promise<ExtrasResult> {
  const me = await requireMember();
  if (!isUuid(eventId)) return { error: "That event doesn't exist." };
  const supabase = await createClient();
  const { error } = await supabase.from("event_ride_requests").insert({ event_id: eventId, member_id: me.id });
  if (error && error.code !== "23505") {
    console.error("askForRide failed", error);
    return { error: explain(error, "Couldn't add you to the list. Try again.") };
  }
  await markGoing(supabase, eventId, me.id);
  return ok();
}

export async function stopAskingForRide(eventId: string): Promise<ExtrasResult> {
  const me = await requireMember();
  if (!isUuid(eventId)) return { error: "That event doesn't exist." };
  const supabase = await createClient();
  const { error } = await supabase.from("event_ride_requests").delete().eq("event_id", eventId).eq("member_id", me.id);
  if (error) {
    console.error("stopAskingForRide failed", error);
    return { error: "Couldn't take you off the list. Try again." };
  }
  return ok();
}

// ---------------------------------------------------------------------------
// Bring list
// ---------------------------------------------------------------------------

export async function addBringItem(eventId: string, _prev: ExtrasResult, formData: FormData): Promise<ExtrasResult> {
  const me = await requireMember();
  if (!isUuid(eventId)) return { error: "That event doesn't exist." };
  const name = String(formData.get("name") ?? "").trim().replace(/\s+/g, " ");
  if (!name) return { error: "Say what to bring." };
  if (name.length > BRING_ITEM_MAX) return { error: `Keep it under ${BRING_ITEM_MAX} characters.` };
  const mine = formData.get("mine") === "on";

  const supabase = await createClient();
  const { error } = await supabase
    .from("event_bring_items")
    .insert({ event_id: eventId, added_by: me.id, name, claimed_by: mine ? me.id : null });
  if (error) {
    console.error("addBringItem failed", error);
    return { error: explain(error, "Couldn't add it. Try again.") };
  }
  return ok();
}

/** "I'll bring it" (claim) or "Not any more" (let go of your own claim). */
export async function claimBringItem(itemId: string, claim: boolean): Promise<ExtrasResult> {
  const me = await requireMember();
  if (!isUuid(itemId)) return { error: "That item is gone." };
  const supabase = await createClient();
  const query = supabase
    .from("event_bring_items")
    .update({ claimed_by: claim ? me.id : null })
    .eq("id", itemId);
  const { data, error } = await (claim ? query.is("claimed_by", null) : query.eq("claimed_by", me.id)).select("id");
  if (error) {
    console.error("claimBringItem failed", error);
    return { error: "Couldn't save that. Try again." };
  }
  if (!data?.length) return { error: claim ? "Someone else is already bringing it." : "That wasn't yours." };
  return ok();
}

export async function deleteBringItem(itemId: string): Promise<ExtrasResult> {
  await requireMember();
  if (!isUuid(itemId)) return { error: "That item is gone." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("event_bring_items").delete().eq("id", itemId).select("id");
  if (error || !data?.length) {
    if (error) console.error("deleteBringItem failed", error);
    return { error: "Only whoever added it, the event's maker or an admin can remove it." };
  }
  return ok();
}
