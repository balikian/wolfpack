// Carpools and bring lists on an event page. Which kinds of event have them
// is EVENT_KINDS[kind].carpools and .bringList (src/lib/events.ts). Shared types; the loader
// is in event-extras-server.ts.

export type Car = {
  id: string;
  driver_id: string;
  /** Seats for riders, not counting the driver. */
  seats: number;
  leaving_from: string | null;
  leaving_at: string | null;
  note: string | null;
  /** Rider ids, in the order they took their seats. */
  riders: string[];
};

export type BringItem = {
  id: string;
  name: string;
  added_by: string | null;
  claimed_by: string | null;
  /** Guests (event_sharing migration): who added it, who's bringing it. */
  added_by_guest: string | null;
  claimed_by_guest: string | null;
};

export type EventExtras = {
  cars: Car[];
  /** Who's on the need-a-ride list, earliest first. */
  needRide: string[];
  items: BringItem[];
};

export const CAR_MAX_SEATS = 12;
export const CAR_PLACE_MAX = 120;
export const CAR_NOTE_MAX = 300;
export const BRING_ITEM_MAX = 80;
