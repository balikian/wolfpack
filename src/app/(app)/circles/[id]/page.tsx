import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import type { Metadata } from "next";
import { requireMember, type Member } from "@/lib/members";
import { createClient } from "@/lib/supabase/server";
import { isUuid, type Circle, type CircleMembership, type JoinRequest } from "@/lib/circles";
import { formatDay } from "@/lib/time";
import { ActionButton } from "@/components/action-button";
import { CircleForm } from "../circle-form";
import { AddMemberForm } from "./add-member-form";
import { ChatRoom } from "@/components/chat/chat-room";
import { MarkSeen } from "@/components/unread";
import { loadChat, chatPeople } from "@/lib/chat";
import {
  addCircleMember,
  approveJoinRequest,
  askToJoin,
  cancelJoinRequest,
  declineJoinRequest,
  deleteCircle,
  leaveCircle,
  removeCircleMember,
  setCircleManager,
  updateCircle,
} from "../actions";
import { fullName } from "@/lib/names";
import { avatarUrl } from "@/lib/avatars";
import { Avatar } from "@/components/avatar";
import { PlusIcon } from "@/components/icons";
import { Fold } from "@/components/fold";
import { EventList } from "../../events/event-list";
import { loadUpcoming } from "../../events/data";

export const metadata: Metadata = { title: "Circle" };

export default function CirclePage({ params }: PageProps<"/circles/[id]">) {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-6 px-4 py-6">
      <nav>
        <Link href="/circles" className="text-sm font-semibold underline">
          ‹ All circles
        </Link>
      </nav>
      <Suspense fallback={<p>Loading…</p>}>
        <CircleContent params={params} />
      </Suspense>
    </main>
  );
}

async function CircleContent({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireMember();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  await connection();

  const supabase = await createClient();
  // A secret circle this person isn't in comes back empty, the same as one
  // that doesn't exist.
  const { data: circle } = await supabase
    .from("circles")
    .select("id, name, emoji, kind")
    .eq("id", id)
    .maybeSingle<Circle>();
  if (!circle) notFound();

  const now = new Date();
  const [{ data: memberships }, { data: members }, chat, { data: joinRows }, events] = await Promise.all([
    supabase
      .from("circle_members")
      .select("circle_id, member_id, is_manager")
      .eq("circle_id", id)
      .returns<CircleMembership[]>(),
    supabase
      .from("members")
      .select("id, display_name, pack_name, role, status, avatar_path")
      .order("display_name")
      .returns<Member[]>(),
    // Empty unless this person is in the circle (row-level security).
    loadChat({ room: "circle", circleId: id }),
    // Your own request, or every request if you manage the circle or are an
    // admin (row-level security).
    supabase
      .from("circle_join_requests")
      .select("circle_id, member_id, created_at")
      .eq("circle_id", id)
      .order("created_at")
      .returns<JoinRequest[]>(),
    // The circle's coming events; empty unless this person is in it.
    loadUpcoming(me.id, now, 5, id),
  ]);

  const everyone = members ?? [];
  const rowFor = new Map((memberships ?? []).map((m) => [m.member_id, m]));
  const inCircle = everyone
    .filter((m) => rowFor.has(m.id))
    .map((m) => ({ ...m, isManager: rowFor.get(m.id)!.is_manager }));
  const notInCircle = everyone.filter((m) => m.status === "active" && !rowFor.has(m.id));

  const isAdmin = me.role === "admin";
  const myRow = rowFor.get(me.id);
  const isManager = Boolean(myRow?.is_manager);
  const canAddRemove = isAdmin || isManager;
  const managers = inCircle.filter((m) => m.isManager && m.status === "active");
  const activeCount = inCircle.filter((m) => m.status === "active").length;

  const byId = new Map(everyone.map((m) => [m.id, m]));
  const myRequest = (joinRows ?? []).find((r) => r.member_id === me.id);
  const asking = canAddRemove
    ? (joinRows ?? []).flatMap((r) => {
        const person = byId.get(r.member_id);
        return person && person.status === "active" && !rowFor.has(r.member_id) ? [{ ...r, person }] : [];
      })
    : [];
  const approvers =
    managers.length > 0 ? `${listNames(managers.map((m) => fullName(m)))} or an admin` : "an admin";

  return (
    <>
      <header className="flex items-center gap-3">
        <span className="text-4xl" aria-hidden>
          {circle.emoji ?? "◯"}
        </span>
        <div className="flex min-w-0 flex-col">
          <h1 className="truncate display text-4xl">{circle.name}</h1>
          <p className="text-sm text-muted">
            {circle.kind === "secret"
              ? "Secret circle: only people in it can see it."
              : "Open circle: every member can see it and who's in it."}
          </p>
        </div>
      </header>

      {!myRow && isAdmin && (
        <p className="rounded-md border border-line bg-card p-3 text-sm">
          You&apos;re not in this circle. As an admin you can manage who&apos;s in it, but you
          won&apos;t see what&apos;s shared in it unless you add yourself.
        </p>
      )}

      {!myRow && !isAdmin && circle.kind === "open" && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-line bg-card p-3">
          <p className="min-w-0 flex-1 text-sm">
            {myRequest
              ? `You asked to join on ${formatDay(myRequest.created_at, now)}. ${capitalize(approvers)} can let you in.`
              : `You're not in this circle. Ask to join and ${approvers} can let you in.`}
          </p>
          {myRequest ? (
            <ActionButton
              action={cancelJoinRequest.bind(null, circle.id)}
              label="Cancel request"
              pendingLabel="Cancelling…"
            />
          ) : (
            <ActionButton
              action={askToJoin.bind(null, circle.id)}
              label="Ask to join"
              pendingLabel="Asking…"
              variant="primary"
            />
          )}
        </div>
      )}

      {asking.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="label">
            Asking to join ({asking.length})
          </h2>
          <ul className="flex flex-col divide-y divide-line rounded-md border border-blaze bg-card">
            {asking.map((r) => (
              <li key={r.member_id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                <div className="flex min-w-0 flex-col">
                  <span className="truncate font-semibold">{fullName(r.person)}</span>
                  <span className="text-xs text-muted">Asked {formatDay(r.created_at, now)}</span>
                </div>
                <div className="flex flex-wrap items-start gap-2">
                  <ActionButton
                    action={approveJoinRequest.bind(null, circle.id, r.member_id)}
                    label="Let them in"
                    pendingLabel="Adding…"
                  />
                  <ActionButton
                    action={declineJoinRequest.bind(null, circle.id, r.member_id)}
                    label="Decline"
                    pendingLabel="Declining…"
                    variant="danger"
                    confirmText={`Decline ${fullName(r.person)}'s request to join ${circle.name}? They can ask again later.`}
                  />
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {myRow && (
        <section className="flex flex-col gap-2.5">
          <h2 className="label">Coming up</h2>
          {events.length > 0 ? (
            <EventList events={events} now={now} />
          ) : (
            <p className="text-muted">Nothing planned in {circle.name} yet.</p>
          )}
          <Link
            href={`/events/new?circle=${circle.id}`}
            className="inline-flex min-h-9 items-center gap-1.5 self-end rounded-md border border-line bg-card px-3 text-sm font-semibold"
          >
            <PlusIcon className="size-4" />
            Add event
          </Link>
        </section>
      )}

      {myRow && (
        // Chat notifications open #chat.
        <section id="chat" className="flex scroll-mt-20 flex-col gap-2">
          <MarkSeen place="circle" id={circle.id} />
          <h2 className="label">Chat</h2>
          <ChatRoom
            target={{ room: "circle", circleId: circle.id }}
            initial={chat.messages}
            more={chat.more}
            people={chatPeople(everyone)}
            meId={me.id}
            isAdmin={isAdmin}
            nowIso={new Date().toISOString()}
            emptyText="No messages yet."
          />
          <p className="text-xs text-muted">Only people in {circle.name} can see this chat.</p>
        </section>
      )}

      <section className="flex flex-col gap-2">
        <h2 className="label">
          Who&apos;s in it ({activeCount})
        </h2>
        {inCircle.length === 0 ? (
          <p className="text-muted">Nobody yet.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line rounded-md border border-line bg-card">
            {inCircle.map((m) => {
              const isMe = m.id === me.id;
              // Admins and managers remove anyone; people remove themselves
              // with "Leave circle" below. The database keeps at least one
              // active manager and explains if a change would remove the last.
              const canRemove = !isMe && canAddRemove;
              const canToggleManager = canAddRemove && m.status === "active";
              return (
                // Name on top, buttons on their own row at the bottom right,
                // so every Remove lines up down the right edge.
                <li key={m.id} className="flex flex-col gap-2 p-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <Avatar
                      name={m.display_name}
                      url={avatarUrl(m.avatar_path)}
                      size={40}
                      className={m.status === "deactivated" ? "opacity-50" : ""}
                    />
                    <div className="flex min-w-0 flex-col">
                      <span
                        className={`truncate font-semibold ${m.status === "deactivated" ? "text-muted line-through" : ""}`}
                      >
                        {fullName(m)}
                        {isMe && <span className="font-normal text-muted"> (you)</span>}
                      </span>
                      <span className="text-xs text-muted">
                        {m.isManager ? "Manager" : "Member"}
                        {m.status === "deactivated" && " · Deactivated"}
                      </span>
                    </div>
                  </div>
                  {(canToggleManager || canRemove) && (
                    <div className="flex flex-wrap items-start justify-end gap-2">
                      {canToggleManager && (
                        <ActionButton
                          action={setCircleManager.bind(null, circle.id, m.id, !m.isManager)}
                          label={
                            m.isManager ? (isMe ? "Step down as manager" : "Remove manager") : "Make manager"
                          }
                          confirmText={
                            m.isManager
                              ? isMe
                                ? `Stop managing ${circle.name}?`
                                : `Remove ${fullName(m)} as a manager of ${circle.name}?`
                              : `Make ${fullName(m)} a manager of ${circle.name}? Managers can add and remove people and choose other managers.`
                          }
                        />
                      )}
                      {canRemove && (
                        <ActionButton
                          action={removeCircleMember.bind(null, circle.id, m.id)}
                          label="Remove"
                          pendingLabel="Removing…"
                          variant="danger"
                          confirmText={`Remove ${fullName(m)} from ${circle.name}? They'll lose access to what's shared in it right away.`}
                        />
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <p className="text-xs text-muted">
          Managers (and admins) add and remove people and choose other managers.
          Once a circle has a manager, it always keeps at least one.
        </p>
      </section>

      {canAddRemove && (
        <section className="flex flex-col gap-2">
          <h2 className="label">Add someone</h2>
          <AddMemberForm
            action={addCircleMember.bind(null, circle.id)}
            people={notInCircle.map((m) => ({ id: m.id, display_name: fullName(m) }))}
          />
        </section>
      )}

      {myRow && (
        <section className="flex justify-start">
          <ActionButton
            action={leaveCircle.bind(null, circle.id)}
            label="Leave circle"
            pendingLabel="Leaving…"
            variant="danger"
            confirmText={
              circle.kind === "secret"
                ? `Leave ${circle.name}? It's secret, so you won't see it again unless someone adds you back.`
                : `Leave ${circle.name}?`
            }
          />
        </section>
      )}

      {isAdmin && (
        // Closed until someone wants to change something.
        <Fold title="Circle settings">
          <div className="flex flex-col gap-4 rounded-md border border-line bg-card p-3">
            <CircleForm
              action={updateCircle.bind(null, circle.id)}
              initial={{ name: circle.name, emoji: circle.emoji, kind: circle.kind }}
            />
            <div className="flex justify-start border-t border-line pt-3">
              <ActionButton
                action={deleteCircle.bind(null, circle.id)}
                label="Delete circle"
                pendingLabel="Deleting…"
                variant="danger"
                confirmText={`Delete ${circle.name}? Everything shared only with this circle will be deleted too. This can't be undone.`}
              />
            </div>
          </div>
        </Fold>
      )}
    </>
  );
}

function capitalize(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function listNames(names: string[]) {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} or ${names.at(-1)}`;
}
