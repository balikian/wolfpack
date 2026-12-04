import { Suspense } from "react";
import { connection } from "next/server";
import type { Metadata } from "next";
import { requireMember } from "@/lib/members";
import { createClient } from "@/lib/supabase/server";
import { loadChat, chatPeople } from "@/lib/chat";
import { ChatRoom } from "@/components/chat/chat-room";
import { MarkSeen } from "@/components/unread";

export const metadata: Metadata = { title: "Pack chat" };

export default function ChatPage() {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-4 px-4 py-6">
      <header className="flex flex-col gap-1">
        <h1 className="display text-4xl">Pack chat</h1>
        <p className="text-sm text-muted">
          Everyone in the pack can read this. Each event and circle has its own chat too.
        </p>
      </header>
      <Suspense fallback={<p>Loading…</p>}>
        <EveryoneRoom />
      </Suspense>
    </main>
  );
}

async function EveryoneRoom() {
  const me = await requireMember();
  await connection();
  const supabase = await createClient();
  const [{ messages, more }, { data: members }] = await Promise.all([
    loadChat({ room: "everyone" }),
    supabase
      .from("members")
      .select("id, display_name, pack_name, avatar_path")
      .returns<{ id: string; display_name: string; pack_name: string | null; avatar_path: string | null }[]>(),
  ]);
  return (
    <>
      <MarkSeen place="everyone" />
      <ChatRoom
        target={{ room: "everyone" }}
        initial={messages}
        more={more}
        people={chatPeople(members ?? [])}
        meId={me.id}
        isAdmin={me.role === "admin"}
        nowIso={new Date().toISOString()}
        emptyText="No messages yet. Say hi."
        tall
      />
    </>
  );
}
