"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { requireMember } from "@/lib/members";
import { createClient } from "@/lib/supabase/server";
import { isUuid } from "@/lib/circles";
import { EVENT_COLUMNS, parseEventForm, type EventRow, type RsvpStatus } from "@/lib/events";
import { guestsForCancel, notifyEventCancelled, notifyEventChanged, notifyNewEvent, notifyRsvp } from "@/lib/notify";
import { emptyPhotoTrashLater } from "@/lib/photos";

// Every write runs as the signed-in person, so row-level security decides:
// anyone can post to Everyone or to a circle they're in; the creator and
// admins edit and delete; each person sets only their own RSVP.

export type FormResult = { error: string | null };

function writeError(error: { code?: string }): string {
  if (error.code === "42501") {
    return "You can't post to that circle. Pick Everyone or a circle you're in.";
  }
  return "Couldn't save the event. Try again.";
}

export async function createEvent(_prev: FormResult, formData: FormData): Promise<FormResult> {
  const me = await requireMember();
  const parsed = parseEventForm(formData);
  if (!parsed.ok) return { error: parsed.error };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("events")
    .insert({ ...parsed.fields, created_by: me.id })
    .select("id")
    .single<{ id: string }>();
  if (error) {
    console.error("createEvent failed", error);
    return { error: writeError(error) };
  }

  // The person who made it is going, unless they change it.
  await supabase
    .from("event_rsvps")
    .insert({ event_id: data.id, member_id: me.id, status: "going" });

  // Emails go out after the page has moved on.
  after(() => notifyNewEvent(data.id, me.id));
  redirect(`/events/${data.id}`);
}

export async function updateEvent(
  eventId: string,
  _prev: FormResult,
  formData: FormData,
): Promise<FormResult> {
  const me = await requireMember();
  if (!isUuid(eventId)) return { error: "That event doesn't exist." };
  const parsed = parseEventForm(formData);
  if (!parsed.ok) return { error: parsed.error };

  const supabase = await createClient();
  // The event as it was, to tell people what changed.
  const { data: before } = await supabase
    .from("events")
    .select(EVENT_COLUMNS)
    .eq("id", eventId)
    .maybeSingle<EventRow>();
  const { data, error } = await supabase
    .from("events")
    .update(parsed.fields)
    .eq("id", eventId)
    .select(EVENT_COLUMNS)
    .returns<EventRow[]>();
  if (error) {
    console.error("updateEvent failed", error);
    return { error: writeError(error) };
  }
  if (!data?.length) return { error: "Only the person who made this event or an admin can edit it." };

  const updated = data[0];
  if (before) after(() => notifyEventChanged(before, updated, me.id));
  redirect(`/events/${eventId}`);
}

export async function deleteEvent(eventId: string): Promise<FormResult> {
  const me = await requireMember();
  if (!isUuid(eventId)) return { error: "That event doesn't exist." };

  const supabase = await createClient();
  // Who was coming, read now because the RSVPs and guests are deleted with the event.
  const [{ data: event }, { data: rsvps }, guests] = await Promise.all([
    supabase.from("events").select(EVENT_COLUMNS).eq("id", eventId).maybeSingle<EventRow>(),
    supabase
      .from("event_rsvps")
      .select("member_id")
      .eq("event_id", eventId)
      .in("status", ["going", "maybe"])
      .returns<{ member_id: string }[]>(),
    guestsForCancel(eventId),
  ]);
  const { data, error } = await supabase.from("events").delete().eq("id", eventId).select("id");
  if (error || !data?.length) return { error: "Couldn't delete the event." };
  // Its photos went with it; their files go next.
  emptyPhotoTrashLater();

  // Only events that hadn't happened yet count as cancelled.
  if (event && new Date(event.starts_at) > new Date()) {
    const ids = (rsvps ?? []).map((r) => r.member_id);
    after(() => notifyEventCancelled(event, ids, me.id, guests));
  }

  redirect("/events");
}

/**
 * Makes one of the event's photos its poster, or (with null) removes the
 * poster. The database allows only the event's maker or an admin, and only
 * a photo of this event.
 */
export async function setEventPoster(eventId: string, photoId: string | null): Promise<FormResult> {
  await requireMember();
  if (!isUuid(eventId) || (photoId !== null && !isUuid(photoId))) return { error: "Couldn't change the poster." };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("events")
    .update({ poster_photo_id: photoId })
    .eq("id", eventId)
    .select("id");
  if (error) {
    console.error("setEventPoster failed", error);
    return {
      error: error.code === "23503" ? "That photo isn't from this event." : "Couldn't change the poster.",
    };
  }
  if (!data?.length) return { error: "Only the person who made this event or an admin can change its poster." };
  refresh();
  return { error: null };
}

export async function setRsvp(eventId: string, status: RsvpStatus): Promise<FormResult> {
  const me = await requireMember();
  if (!isUuid(eventId) || !["going", "maybe", "no"].includes(status)) {
    return { error: "Couldn't save your answer." };
  }

  const supabase = await createClient();
  // The answer before, so the event's maker hears only about a real change.
  const { data: before } = await supabase
    .from("event_rsvps")
    .select("status")
    .eq("event_id", eventId)
    .eq("member_id", me.id)
    .maybeSingle<{ status: RsvpStatus }>();
  const { error } = await supabase
    .from("event_rsvps")
    .upsert(
      { event_id: eventId, member_id: me.id, status },
      { onConflict: "event_id,member_id" },
    );
  if (error) {
    // RSVPs settle when the event starts; check-in takes over.
    if (error.code === "42501") return { error: "It's already started. Check in instead." };
    console.error("setRsvp failed", error);
    return { error: "Couldn't save your answer." };
  }

  if (before?.status !== status) after(() => notifyRsvp(eventId, { memberId: me.id }, status));
  refresh();
  return { error: null };
}
