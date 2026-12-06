import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { EVENT_COLUMNS, EVENT_KINDS, type EventRow, type RsvpStatus } from "@/lib/events";
import { firstName, isLinkToken, withExtra } from "@/lib/guests";

// What guests see. Guests aren't signed in, so these use the secret key,
// and each starts from a link token: the share link (event_shares) or the
// guest's own link (event_guests.token). They only ever read the one event
// the token is for, and only what guests may see (see the event_sharing
// migration): no circle, chat, photos, rides or points, and first names only.

export type GuestRow = {
  id: string;
  event_id: string;
  name: string;
  email: string;
  /** null: invited, no answer yet. */
  status: RsvpStatus | null;
  extra: number;
  link_sent_at: string | null;
  token: string;
  unsubscribed: boolean;
};

const GUEST_COLUMNS = "id, event_id, name, email, status, extra, link_sent_at, token, unsubscribed";

/** The event a share link is for, or null if the link is off or made up. */
export async function findShare(token: string): Promise<{ eventId: string } | null> {
  if (!isLinkToken(token)) return null;
  const { data } = await createAdminClient()
    .from("event_shares")
    .select("event_id")
    .eq("token", token)
    .maybeSingle<{ event_id: string }>();
  return data ? { eventId: data.event_id } : null;
}

/** The guest with this personal link, or null. */
export async function findGuest(token: string): Promise<GuestRow | null> {
  if (!isLinkToken(token)) return null;
  const { data } = await createAdminClient()
    .from("event_guests")
    .select(GUEST_COLUMNS)
    .eq("token", token)
    .maybeSingle<GuestRow>();
  return data;
}

export async function findGuestById(id: string): Promise<GuestRow | null> {
  const { data } = await createAdminClient()
    .from("event_guests")
    .select(GUEST_COLUMNS)
    .eq("id", id)
    .maybeSingle<GuestRow>();
  return data;
}

export type GuestItem = {
  id: string;
  name: string;
  /** First name of whoever is bringing it. */
  bringer: string | null;
  /** Claimed by the guest looking at the page. */
  mine: boolean;
  /** Added by the guest looking at the page (so they can remove it). */
  addedByMe: boolean;
};

export type GuestEventView = {
  event: EventRow;
  /** First name of the member who posted it. */
  postedBy: string | null;
  /** "Scott", "Ann +2": members and guests going, by first name. */
  going: string[];
  maybe: string[];
  /** Heads going, counting the people guests bring. */
  goingCount: number;
  items: GuestItem[];
  hasBringList: boolean;
};

/** One event as a guest sees it. `meGuestId` marks that guest's claims. */
export async function loadGuestView(eventId: string, meGuestId: string | null): Promise<GuestEventView | null> {
  const admin = createAdminClient();
  const { data: event } = await admin.from("events").select(EVENT_COLUMNS).eq("id", eventId).maybeSingle<EventRow>();
  if (!event) return null;

  const [{ data: members }, { data: rsvps }, { data: guests }, { data: items }] = await Promise.all([
    admin
      .from("members")
      .select("id, display_name, status")
      .returns<{ id: string; display_name: string; status: string }[]>(),
    admin.from("event_rsvps").select("member_id, status").eq("event_id", eventId).returns<{ member_id: string; status: RsvpStatus }[]>(),
    admin
      .from("event_guests")
      .select("id, name, status, extra")
      .eq("event_id", eventId)
      .order("created_at")
      .returns<{ id: string; name: string; status: RsvpStatus | null; extra: number }[]>(),
    admin
      .from("event_bring_items")
      .select("id, name, claimed_by, claimed_by_guest, added_by_guest")
      .eq("event_id", eventId)
      .order("created_at")
      .returns<{ id: string; name: string; claimed_by: string | null; claimed_by_guest: string | null; added_by_guest: string | null }[]>(),
  ]);

  const memberFirst = new Map(
    (members ?? []).filter((m) => m.status === "active").map((m) => [m.id, firstName(m.display_name)]),
  );
  const guestFirst = new Map((guests ?? []).map((g) => [g.id, firstName(g.name)]));
  const byName = (a: string, b: string) => a.localeCompare(b);

  const answered = (status: RsvpStatus) => [
    ...(rsvps ?? []).filter((r) => r.status === status).flatMap((r) => memberFirst.get(r.member_id) ?? []),
    ...(guests ?? []).filter((g) => g.status === status).map((g) => withExtra(firstName(g.name), g.extra)),
  ];
  const goingMembers = (rsvps ?? []).filter((r) => r.status === "going" && memberFirst.has(r.member_id)).length;
  const goingGuests = (guests ?? []).filter((g) => g.status === "going");

  return {
    event,
    postedBy: event.created_by ? (memberFirst.get(event.created_by) ?? null) : null,
    going: answered("going").sort(byName),
    maybe: answered("maybe").sort(byName),
    goingCount: goingMembers + goingGuests.reduce((n, g) => n + 1 + g.extra, 0),
    items: (items ?? []).map((i) => ({
      id: i.id,
      name: i.name,
      bringer: i.claimed_by
        ? (memberFirst.get(i.claimed_by) ?? "Someone")
        : i.claimed_by_guest
          ? (guestFirst.get(i.claimed_by_guest) ?? "Someone")
          : null,
      mine: meGuestId !== null && i.claimed_by_guest === meGuestId,
      addedByMe: meGuestId !== null && i.added_by_guest === meGuestId,
    })),
    hasBringList: EVENT_KINDS[event.kind].bringList,
  };
}
