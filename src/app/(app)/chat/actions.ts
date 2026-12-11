"use server";

import { after } from "next/server";
import { requireMember } from "@/lib/members";
import { notifyChatMessage } from "@/lib/notify";
import { createClient } from "@/lib/supabase/server";
import { isUuid } from "@/lib/circles";
import { emptyPhotoTrashLater } from "@/lib/photos";
import { checkUploadedPhotos } from "@/lib/post-photos";
import type { UploadedPhoto } from "@/lib/photo-upload";
import { CHAT_COLUMNS, CHAT_MAX_LENGTH, type ChatMessage, type ChatTarget } from "@/lib/chat-types";

// Writes run as the signed-in person, so row-level security decides who can
// post in a room and who can delete a message.

export type SendResult = { message: ChatMessage; error: null } | { message: null; error: string };

/**
 * Posts a message, with any photos whose files the browser has already
 * uploaded. The message and its photos are added together, or not at all.
 */
export async function sendChatMessage(
  target: ChatTarget,
  text: string,
  uploaded: UploadedPhoto[] = [],
): Promise<SendResult> {
  const me = await requireMember();
  const body = String(text ?? "").trim();
  const photos = checkUploadedPhotos(uploaded, me.id);
  if (!photos) return { message: null, error: "Those photos didn't come through. Try again." };
  if (!body && photos.length === 0) return { message: null, error: "Type a message first." };
  if (body.length > CHAT_MAX_LENGTH) {
    return { message: null, error: `Keep messages under ${CHAT_MAX_LENGTH.toLocaleString()} characters.` };
  }

  let row: { room: string; circle_id: string | null; event_id: string | null };
  if (target?.room === "everyone") {
    row = { room: "everyone", circle_id: null, event_id: null };
  } else if (target?.room === "circle" && isUuid(target.circleId)) {
    row = { room: "circle", circle_id: target.circleId, event_id: null };
  } else if (target?.room === "event" && isUuid(target.eventId)) {
    row = { room: "event", circle_id: null, event_id: target.eventId };
  } else {
    return { message: null, error: "That chat doesn't exist." };
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .rpc("post_chat_message", {
      room: row.room,
      circle: row.circle_id,
      event: row.event_id,
      body,
      photos,
    })
    .single<ChatMessage>();
  if (error) {
    if (error.code === "42501") return { message: null, error: "You can't post in this chat." };
    // The database's own words: photos that didn't all arrive, too many.
    if (error.code === "P0001") return { message: null, error: error.message };
    console.error("sendChatMessage failed", error);
    return { message: null, error: "Couldn't send. Try again." };
  }
  // Phone notifications go out after the reply.
  after(() => notifyChatMessage(data, me.id));
  return { message: data, error: null };
}

export type DeleteResult = { message: ChatMessage | null; error: string | null };

export async function deleteChatMessage(messageId: string): Promise<DeleteResult> {
  await requireMember();
  if (!isUuid(messageId)) return { message: null, error: "That message doesn't exist." };

  const supabase = await createClient();
  // The database blanks the text and stamps the time.
  const { data, error } = await supabase
    .from("chat_messages")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", messageId)
    .is("deleted_at", null)
    .select(CHAT_COLUMNS)
    .returns<ChatMessage[]>();
  // Its photos went with it; their files go now.
  if (data?.length) emptyPhotoTrashLater();
  if (error) {
    console.error("deleteChatMessage failed", error);
    return { message: null, error: "Couldn't delete the message." };
  }
  if (!data?.length) return { message: null, error: "Only the person who wrote it or an admin can delete it." };
  return { message: data[0], error: null };
}
