// Chat types and limits shared by the server and the browser.

/** Which room: the Everyone room, a circle's room or an event's room. */
/** Someone who may have written in a room: their full name, real name (for initials) and photo link. */
export type ChatPerson = { name: string; realName: string; avatar: string | null };

export type ChatTarget =
  { room: "everyone" } | { room: "circle"; circleId: string } | { room: "event"; eventId: string };

export type ChatMessage = {
  id: string;
  room: "everyone" | "circle" | "event";
  circle_id: string | null;
  event_id: string | null;
  author_id: string | null;
  body: string;
  created_at: string;
  deleted_at: string | null;
  /** How many photos it came with (see the chat_photos migration). */
  photo_count: number;
};

export const CHAT_COLUMNS = "id, room, circle_id, event_id, author_id, body, created_at, deleted_at, photo_count";
/** The most photos one message (or trip report comment) can carry. */
export const POST_PHOTOS_MAX = 10;

/** One line for a notification or list: the words, or "📷 Photo" for photos alone. */
export function postPreview(body: string, photoCount: number): string {
  if (body.trim()) return body;
  if (photoCount > 1) return `📷 ${photoCount} photos`;
  return photoCount === 1 ? "📷 Photo" : "";
}
export const CHAT_MAX_LENGTH = 4000;
/**
 * How many messages a room loads at a time: the newest ones first, then
 * this many more each time someone scrolls near the top. To try that with
 * a quiet room, set NEXT_PUBLIC_CHAT_PAGE=5 in .env.local and restart.
 */
export const CHAT_PAGE = Number(process.env.NEXT_PUBLIC_CHAT_PAGE) || 50;

/** The Realtime filter for a room (Postgres Changes allow one column). */
export function realtimeFilter(target: ChatTarget): string {
  if (target.room === "circle") return `circle_id=eq.${target.circleId}`;
  if (target.room === "event") return `event_id=eq.${target.eventId}`;
  return "room=eq.everyone";
}

/** Oldest first, one copy of each message, the newest copy winning. */
export function mergeMessages(current: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
  const byId = new Map(current.map((m) => [m.id, m]));
  for (const m of incoming) byId.set(m.id, m);
  // Compare as times: Realtime and the REST API may format them differently.
  return [...byId.values()].sort(
    (a, b) => Date.parse(a.created_at) - Date.parse(b.created_at) || a.id.localeCompare(b.id),
  );
}
