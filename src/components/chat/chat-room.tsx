"use client";

import { AutoGrowTextarea } from "@/components/auto-grow-textarea";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, useTransition } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  CHAT_COLUMNS,
  CHAT_MAX_LENGTH,
  CHAT_PAGE,
  mergeMessages,
  realtimeFilter,
  type ChatMessage,
  type ChatPerson,
  type ChatTarget,
} from "@/lib/chat-types";
import { formatDay, formatTime } from "@/lib/time";
import { deleteChatMessage, sendChatMessage } from "@/app/(app)/chat/actions";
import { useUnread } from "@/components/unread";
import { Avatar, colourFor } from "@/components/avatar";
import { EyeIcon } from "@/components/icons";
import { AttachButton, AttachStrip, useAttachments } from "@/components/photos/attach-photos";
import { PostPhotos } from "@/components/photos/post-photos";
import type { PhotoView } from "@/lib/photo-types";
import type { UploadedPhoto } from "@/lib/photo-upload";

// Messages from the same person within this long share one name line.
const GROUP_MS = 5 * 60 * 1000;
// How often "Seen by" asks again while the room is on screen.
const READERS_MS = 60 * 1000;
// Older messages load when you scroll within this many pixels of the top.
const OLDER_PX = 400;
// How long a signed photo link works (as on the server: src/lib/photos.ts).
const PHOTO_LINK_SECONDS = 6 * 60 * 60;

type PhotoRow = {
  id: string;
  message_id: string;
  path: string;
  thumb_path: string;
  width: number;
  height: number;
  taken_at: string | null;
  created_at: string;
};

/**
 * The photos in these messages, by message, with signed links. Row-level
 * security only returns photos in messages this person can see. A message
 * whose photos were all deleted gets an empty list.
 */
async function fetchMessagePhotos(ids: string[]): Promise<Record<string, PhotoView[]>> {
  const supabase = createClient();
  const { data: rows, error } = await supabase
    .from("photos")
    .select("id, message_id, path, thumb_path, width, height, taken_at, created_at")
    .in("message_id", ids)
    .order("created_at")
    .returns<PhotoRow[]>();
  if (error) throw error;
  const paths = (rows ?? []).flatMap((r) => [r.path, r.thumb_path]);
  const { data: signed } = paths.length
    ? await supabase.storage.from("photos").createSignedUrls(paths, PHOTO_LINK_SECONDS)
    : { data: [] };
  const link = new Map((signed ?? []).flatMap((d) => (d.path && d.signedUrl ? [[d.path, d.signedUrl] as const] : [])));

  const byMessage: Record<string, PhotoView[]> = Object.fromEntries(ids.map((id) => [id, []]));
  for (const r of rows ?? []) {
    const fullUrl = link.get(r.path);
    const thumbUrl = link.get(r.thumb_path);
    if (!fullUrl || !thumbUrl) continue;
    byMessage[r.message_id].push({
      id: r.id,
      fullUrl,
      thumbUrl,
      width: r.width,
      height: r.height,
      takenAt: r.taken_at,
      addedAt: r.created_at,
      uploader: null,
      // Deleting the message deletes its photos.
      canDelete: false,
    });
  }
  return byMessage;
}

type Reader = { member_id: string; seen_at: string };

/** The room as last_seen names it (see the chat_readers migration). */
function seenPlace(target: ChatTarget): { what: string; what_id: string | null } {
  if (target.room === "circle") return { what: "circle", what_id: target.circleId };
  if (target.room === "event") return { what: "event", what_id: target.eventId };
  return { what: "everyone", what_id: null };
}

/** A query for one room's messages (row-level security does the rest). */
function roomQuery(target: ChatTarget) {
  let query = createClient().from("chat_messages").select(CHAT_COLUMNS).eq("room", target.room);
  if (target.room === "circle") query = query.eq("circle_id", target.circleId);
  if (target.room === "event") query = query.eq("event_id", target.eventId);
  return query;
}

/**
 * A live chat room. It starts with the messages the server loaded, then
 * listens for new and deleted ones through Supabase Realtime, which only
 * delivers rows this person's row-level security lets them read.
 */
export function ChatRoom({
  target,
  initial,
  more,
  people,
  meId,
  isAdmin,
  nowIso,
  emptyText,
  tall = false,
}: {
  target: ChatTarget;
  initial: ChatMessage[];
  more: boolean;
  people: Record<string, ChatPerson>;
  meId: string;
  isAdmin: boolean;
  nowIso: string;
  emptyText: string;
  tall?: boolean;
}) {
  const [messages, setMessages] = useState(initial);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState<"connecting" | "live" | "offline">("connecting");
  const [sending, startSending] = useTransition();
  const list = useRef<HTMLDivElement>(null);
  const nearBottom = useRef(true);
  const forceScroll = useRef(true);
  const now = new Date(nowIso);
  const filter = realtimeFilter(target);
  const { markSeen } = useUnread();
  const [readers, setReaders] = useState<Reader[]>([]);
  const attachments = useAttachments();
  const [status, setStatus] = useState<string | null>(null);
  // Photos by message id, fetched when a message with photos shows up.
  const [photos, setPhotos] = useState<Record<string, PhotoView[]>>({});
  const askedPhotos = useRef(new Set<string>());
  // Older messages, loaded a page at a time as you scroll up (like Signal).
  const [hasOlder, setHasOlder] = useState(more);
  const [older, setOlder] = useState<"idle" | "loading" | "failed">("idle");
  const olderBusy = useRef(false);
  // While older messages go in above, how far the view was from the bottom,
  // so it stays on the same message.
  const keepFromBottom = useRef<number | null>(null);

  const loadPhotos = useEffectEvent(async (ids: string[]) => {
    try {
      const found = await fetchMessagePhotos(ids);
      setPhotos((current) => ({ ...current, ...found }));
    } catch (err) {
      console.error("loading chat photos failed", err);
      // Ask again next time the messages change.
      for (const id of ids) askedPhotos.current.delete(id);
    }
  });

  useEffect(() => {
    const ids = messages
      .filter((m) => m.photo_count > 0 && !m.deleted_at && !askedPhotos.current.has(m.id))
      .map((m) => m.id);
    if (ids.length === 0) return;
    for (const id of ids) askedPhotos.current.add(id);
    void loadPhotos(ids);
  }, [messages]);

  // Who else has opened this room, and when: for "Seen by" under the newest
  // message. Asked again when a message arrives, when the app comes back on
  // screen, and every minute.
  const loadReaders = useEffectEvent(async () => {
    const { data, error } = await createClient().rpc("chat_readers", seenPlace(target));
    if (!error && data) setReaders(data as Reader[]);
  });

  useEffect(() => {
    const firstLoad = window.setTimeout(() => void loadReaders(), 0);
    const onVisible = () => {
      if (document.visibilityState === "visible") void loadReaders();
    };
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void loadReaders();
    }, READERS_MS);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearTimeout(firstLoad);
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [filter]);

  // A message that arrives while the room is on screen has been seen, so it
  // mustn't leave an unread dot behind.
  const seeArrival = useEffectEvent((m: ChatMessage) => {
    if (m.author_id === meId || document.visibilityState !== "visible") return;
    if (target.room === "everyone") void markSeen("everyone");
    else if (target.room === "circle") void markSeen("circle", target.circleId);
    else void markSeen("event", target.eventId);
  });

  // Fetch the latest messages again, to catch anything missed while the
  // connection was down (phones drop it when the screen is off).
  const catchUp = useEffectEvent(async () => {
    const { data } = await roomQuery(target)
      .order("created_at", { ascending: false })
      .limit(CHAT_PAGE)
      .returns<ChatMessage[]>();
    if (data) setMessages((current) => mergeMessages(current, data));
  });

  // The page of messages before the oldest one showing, with their photos
  // (fetched first, so nothing above the view changes height afterwards).
  async function loadOlder() {
    const el = list.current;
    const oldest = messages[0];
    if (!el || !oldest || !hasOlder || olderBusy.current) return;
    olderBusy.current = true;
    setOlder("loading");
    try {
      const { data, error } = await roomQuery(target)
        .lt("created_at", oldest.created_at)
        .order("created_at", { ascending: false })
        .limit(CHAT_PAGE + 1)
        .returns<ChatMessage[]>();
      if (error || !data) throw error ?? new Error("no messages came back");
      const page = data.slice(0, CHAT_PAGE);
      const withPhotos = page.filter((m) => m.photo_count > 0 && !m.deleted_at).map((m) => m.id);
      const found = withPhotos.length ? await fetchMessagePhotos(withPhotos) : {};
      for (const id of withPhotos) askedPhotos.current.add(id);
      keepFromBottom.current = el.scrollHeight - el.scrollTop;
      setPhotos((current) => ({ ...current, ...found }));
      setMessages((current) => mergeMessages(current, page));
      setHasOlder(data.length > CHAT_PAGE);
      setOlder("idle");
    } catch (err) {
      console.error("loading older messages failed", err);
      // Scrolling won't try again; the button at the top will.
      setOlder("failed");
    } finally {
      olderBusy.current = false;
    }
  }

  // Near the top (or the messages don't fill the box yet): load more.
  function nearTopCheck() {
    const el = list.current;
    if (el && hasOlder && older === "idle" && el.scrollTop < OLDER_PX) void loadOlder();
  }
  const nearTopAfterRender = useEffectEvent(nearTopCheck);

  useEffect(() => {
    const supabase = createClient();
    const channel = supabase
      .channel(`chat:${filter}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "chat_messages", filter }, (payload) => {
        if (payload.eventType === "INSERT" || payload.eventType === "UPDATE") {
          setMessages((current) => mergeMessages(current, [payload.new as ChatMessage]));
        }
        if (payload.eventType === "INSERT") {
          seeArrival(payload.new as ChatMessage);
          void loadReaders();
        }
      })
      .subscribe((status) => {
        if (status === "SUBSCRIBED") {
          setLive("live");
          void catchUp();
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          setLive("offline");
        }
      });

    const onVisible = () => {
      if (document.visibilityState === "visible") void catchUp();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      void supabase.removeChannel(channel);
    };
  }, [filter]);

  // "Seen by" goes under the newest message that wasn't deleted: everyone
  // who opened the room after it was sent, apart from its writer.
  const newest = messages.findLast((m) => !m.deleted_at);
  const seenBy = newest
    ? readers
        .filter((r) => r.member_id !== newest.author_id && Date.parse(r.seen_at) >= Date.parse(newest.created_at))
        .flatMap((r) => (people[r.member_id] ? [people[r.member_id]] : []))
    : [];

  // Keep the newest message in view, unless the person scrolled up to read.
  // After older messages go in above, stay on the message they were reading.
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    if (keepFromBottom.current !== null) {
      el.scrollTop = el.scrollHeight - keepFromBottom.current;
      keepFromBottom.current = null;
    } else if (nearBottom.current || forceScroll.current) {
      el.scrollTop = el.scrollHeight;
    }
    forceScroll.current = false;
  }, [messages, seenBy.length, photos]);

  // A short page may not fill the box, so there's nothing to scroll: keep
  // loading until it does or the chat runs out.
  useEffect(() => {
    nearTopAfterRender();
  }, [messages, hasOlder, older]);

  function onScroll() {
    const el = list.current;
    if (!el) return;
    nearBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    nearTopCheck();
  }

  const canSend = draft.trim() !== "" || attachments.count > 0;

  function send() {
    const text = draft.trim();
    if (!canSend || sending) return;
    setError(null);
    startSending(async () => {
      // Photos first: their files go up, then the message and its photos
      // are added together.
      let uploaded: UploadedPhoto[] = [];
      const total = attachments.count;
      if (total > 0) {
        setStatus(total === 1 ? "Uploading the photo…" : `Uploading photos: 0 of ${total}…`);
        try {
          uploaded = await attachments.upload(meId, (done) => {
            if (total > 1) setStatus(`Uploading photos: ${done} of ${total}…`);
          });
        } catch (err) {
          setStatus(null);
          setError(err instanceof Error ? err.message : "A photo didn't upload. Try again.");
          return;
        }
      }
      const result = await sendChatMessage(target, text, uploaded);
      setStatus(null);
      if (result.error !== null) {
        setError(result.error);
        return;
      }
      forceScroll.current = true;
      setMessages((current) => mergeMessages(current, [result.message]));
      setDraft("");
      attachments.clear();
    });
  }

  async function remove(m: ChatMessage) {
    const mine = m.author_id === meId;
    if (
      !window.confirm(mine ? "Delete your message?" : `Delete ${people[m.author_id ?? ""]?.name ?? "this"}'s message?`)
    ) {
      return;
    }
    const result = await deleteChatMessage(m.id);
    if (result.error) setError(result.error);
    else if (result.message) setMessages((current) => mergeMessages(current, [result.message!]));
  }

  return (
    <div className="flex flex-col gap-2">
      <div
        ref={list}
        onScroll={onScroll}
        role="log"
        aria-live="polite"
        aria-label="Messages"
        // The browser's own scroll anchoring would move the view a second
        // time when older messages go in; the layout effect above does it.
        className={`flex flex-col overflow-y-auto [overflow-anchor:none] rounded-md border border-line bg-card p-3 ${tall ? "h-[60dvh]" : "max-h-96 min-h-32"}`}
      >
        {hasOlder && (
          <div className="flex justify-center pb-2 text-xs text-muted">
            {older === "loading" ? (
              <span role="status">Loading older messages…</span>
            ) : (
              <button type="button" onClick={() => void loadOlder()} className="min-h-9 px-3 font-semibold underline">
                {older === "failed" ? "Couldn't load older messages. Try again" : "Load older messages"}
              </button>
            )}
          </div>
        )}
        {messages.length === 0 && <p className="m-auto text-center text-muted">{emptyText}</p>}
        {messages.map((m, i) => {
          const prev = messages[i - 1];
          const day = formatDay(m.created_at, now);
          const newDay = !prev || formatDay(prev.created_at, now) !== day;
          const grouped =
            !newDay &&
            prev.author_id === m.author_id &&
            Date.parse(m.created_at) - Date.parse(prev.created_at) < GROUP_MS;
          const mine = m.author_id === meId;
          const canDelete = !m.deleted_at && (mine || isAdmin);
          const person = people[m.author_id ?? ""];
          // Others' messages are tinted with their colour, the one behind
          // their initials, so a run of people is easy to tell apart.
          const colour = colourFor(person?.realName ?? "?");
          return (
            <div key={m.id} className="flex flex-col">
              {newDay && (
                <p className="py-2 text-center text-xs font-bold uppercase tracking-wider text-muted">{day}</p>
              )}
              {/* Others' messages have their photo beside the first of a run. */}
              <div className={`flex items-start gap-2 ${grouped ? "mt-0.5" : "mt-2"}`}>
                {!mine &&
                  (grouped ? (
                    <span aria-hidden className="w-8 shrink-0" />
                  ) : (
                    <Avatar name={person?.realName ?? "?"} url={person?.avatar ?? null} size={32} className="mt-0.5" />
                  ))}
                <div className={`group flex min-w-0 flex-1 flex-col ${mine ? "items-end" : "items-start"}`}>
                  {!grouped && (
                    <p className="px-1 text-xs text-muted">
                      <span className="font-semibold">{mine ? "You" : (person?.name ?? "Someone")}</span> ·{" "}
                      {formatTime(m.created_at)}
                    </p>
                  )}
                  <div className={`flex max-w-[85%] items-end gap-1 ${mine ? "flex-row-reverse" : ""}`}>
                    {m.deleted_at ? (
                      <p className="rounded-lg border border-dashed border-line px-3 py-1.5 text-sm italic text-muted">
                        Message deleted
                      </p>
                    ) : (
                      <div className={`flex min-w-0 flex-col gap-1 ${mine ? "items-end" : "items-start"}`}>
                        {m.photo_count > 0 && (
                          <PostPhotos photos={photos[m.id]} expected={m.photo_count} alignEnd={mine} />
                        )}
                        {m.body && (
                          <p
                            className={`whitespace-pre-wrap break-words rounded-lg px-3 py-1.5 ${
                              mine ? "bg-forest text-on-forest" : "border"
                            }`}
                            style={
                              mine
                                ? undefined
                                : {
                                    background: `color-mix(in srgb, ${colour} 16%, var(--card))`,
                                    borderColor: `color-mix(in srgb, ${colour} 50%, var(--card))`,
                                  }
                            }
                          >
                            <Linked text={m.body} />
                          </p>
                        )}
                      </div>
                    )}
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => remove(m)}
                        className="shrink-0 rounded px-1 text-xs text-muted underline opacity-60 hover:opacity-100 focus:opacity-100 sm:opacity-0 sm:group-hover:opacity-100"
                        aria-label="Delete message"
                      >
                        Delete
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
        {seenBy.length > 0 && <SeenBy people={seenBy} alignEnd={newest?.author_id === meId} />}
      </div>

      <AttachStrip attachments={attachments} disabled={sending} />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
        className="flex items-end gap-2"
      >
        <AttachButton attachments={attachments} disabled={sending} />
        <label htmlFor={`chat-${filter}`} className="sr-only">
          Message
        </label>
        <AutoGrowTextarea
          id={`chat-${filter}`}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onPaste={(e) => {
            if (!sending) attachments.paste(e);
          }}
          onKeyDown={(e) => {
            // Enter sends; Shift+Enter starts a new line.
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
          maxLength={CHAT_MAX_LENGTH}
          placeholder="Write a message…"
          className="min-h-11 flex-1 resize-none rounded-md border border-line bg-card px-3 py-2 text-base"
        />
        <button
          type="submit"
          disabled={sending || !canSend}
          className="min-h-11 rounded-md bg-blaze px-4 font-semibold text-on-blaze disabled:opacity-60"
        >
          {sending ? "Sending…" : "Send"}
        </button>
      </form>
      {status && (
        <p className="text-sm text-muted" role="status">
          {status}
        </p>
      )}
      {error && (
        <p className="text-sm text-danger" role="alert">
          {error}
        </p>
      )}
      {live === "offline" && (
        <p className="text-xs text-muted">
          Live updates paused. New messages will show when the connection comes back, or reload the page.
        </p>
      )}
    </div>
  );
}

/** First names: "Scott Balikian" → "Scott". */
const first = (p: ChatPerson) => p.realName.trim().split(/\s+/)[0] || p.name;

/**
 * "Seen by Jason, Craig +3" under the newest message. Tapping it (or
 * hovering, on a computer) shows everyone.
 */
function SeenBy({ people, alignEnd }: { people: ChatPerson[]; alignEnd: boolean }) {
  const [open, setOpen] = useState(false);
  const shown = people.slice(0, 2).map(first).join(", ");
  const extra = people.length - 2;
  const all = people.map((p) => p.name).join(", ");

  return (
    <div className={`mt-1 flex flex-col gap-1 px-1 ${alignEnd ? "items-end" : "items-start pl-10"}`}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        title={`Seen by ${all}`}
        className="inline-flex items-center gap-1 text-xs text-muted hover:text-ink"
      >
        <EyeIcon className="size-3.5" />
        Seen by {shown}
        {extra > 0 && ` +${extra}`}
      </button>
      {open && (
        <ul className="flex max-w-[85%] flex-wrap gap-x-3 gap-y-1 rounded-md border border-line bg-paper px-2 py-1.5 text-xs">
          {people.map((p, i) => (
            <li key={i} className="flex items-center gap-1">
              <Avatar name={p.realName} url={p.avatar} size={18} />
              {p.name}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const URL_RE = /(https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]}'])/g;

/** Message text with web links made tappable. */
function Linked({ text }: { text: string }) {
  const parts = text.split(URL_RE);
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <a key={i} href={part} target="_blank" rel="noopener noreferrer" className="underline">
            {part}
          </a>
        ) : (
          part
        ),
      )}
    </>
  );
}
