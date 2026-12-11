import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { requireMember, type Member } from "@/lib/members";
import { createClient } from "@/lib/supabase/server";
import { ActionButton } from "@/components/action-button";
import { normalizePhone, phoneTarget } from "@/lib/profile";
import { InviteForm } from "./invite-form";
import { removeMemberAvatar, revokeInvite, setMemberRole, setMemberStatus } from "./actions";
import { fullName } from "@/lib/names";
import { avatarUrl } from "@/lib/avatars";
import { Avatar } from "@/components/avatar";

export const metadata: Metadata = { title: "Members" };

type PendingInvite = {
  id: string;
  email: string;
  created_at: string;
  expires_at: string;
};

export default function MembersPage() {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-6 px-4 py-6">
      <header className="flex items-center justify-between gap-4">
        <h1 className="display text-4xl">Members</h1>
      </header>
      <Suspense fallback={<p>Loading…</p>}>
        <MembersContent />
      </Suspense>
    </main>
  );
}

async function MembersContent() {
  const me = await requireMember();
  const isAdmin = me.role === "admin";
  const supabase = await createClient();

  const { data: members } = await supabase
    .from("members")
    .select("id, display_name, pack_name, role, status, phone, avatar_path")
    .order("display_name")
    .returns<(Member & { phone: string | null })[]>();

  const { data: invites } = isAdmin
    ? await supabase
        .from("invites")
        .select("id, email, created_at, expires_at")
        .eq("status", "pending")
        .order("created_at", { ascending: false })
        .returns<PendingInvite[]>()
    : { data: [] as PendingInvite[] };

  const visible = (members ?? []).filter((m) => isAdmin || m.status === "active");
  const now = new Date();

  return (
    <>
      {isAdmin && (
        <section className="flex flex-col gap-3">
          <h2 className="label">Invite someone</h2>
          <InviteForm />
        </section>
      )}

      {isAdmin && (invites?.length ?? 0) > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="label">
            Pending invites ({invites!.length})
          </h2>
          <ul className="flex flex-col divide-y divide-line rounded-md border border-line bg-card">
            {invites!.map((inv) => {
              const expired = new Date(inv.expires_at) < now;
              return (
                // Keyed by email (one pending invite each): a new link replaces
                // the invite row, and the new link's panel must survive that.
                <li key={inv.email} className="flex flex-col gap-2 p-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="truncate font-semibold">{inv.email}</span>
                    <span className={`shrink-0 text-xs ${expired ? "text-danger" : "text-muted"}`}>
                      {expired ? "Expired" : `Sent ${formatDay(inv.created_at)}`}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-start justify-end gap-2">
                    <InviteForm fixedEmail={inv.email} linkOnly />
                    <InviteForm fixedEmail={inv.email} />
                    <ActionButton
                      action={revokeInvite.bind(null, inv.id)}
                      label="Cancel"
                      pendingLabel="Cancelling…"
                      variant="danger"
                      confirmText={`Cancel the invite for ${inv.email}?`}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section className="flex flex-col gap-2">
        <h2 className="label">
          The pack ({visible.filter((m) => m.status === "active").length})
        </h2>
        <ul className="flex flex-col divide-y divide-line rounded-md border border-line bg-card">
          {visible.map((m) => (
            // Name on top, buttons on their own row at the bottom right (as on
            // circle pages), so the buttons line up down the right edge.
            <li key={m.id} className="flex flex-col gap-2 p-3">
              <div className="flex min-w-0 items-center gap-3">
                <Avatar
                  name={m.display_name}
                  url={avatarUrl(m.avatar_path)}
                  size={44}
                  className={m.status === "deactivated" ? "opacity-50" : ""}
                />
                <div className="flex min-w-0 flex-col">
                  <span className={`truncate font-semibold ${m.status === "deactivated" ? "text-muted line-through" : ""}`}>
                    {fullName(m)}
                    {m.id === me.id && <span className="font-normal text-muted"> (you)</span>}
                  </span>
                  <span className="text-xs text-muted">
                    {m.role === "admin" ? "Admin" : "Member"}
                    {m.status === "deactivated" && " · Deactivated"}
                  </span>
                  {m.phone && m.status === "active" && normalizePhone(m.phone) === m.phone && (
                    <span className="flex flex-wrap gap-x-3 text-sm">
                      <span className="text-muted">{m.phone}</span>
                      <a href={`tel:${phoneTarget(m.phone)}`} className="font-semibold underline">
                        Call
                      </a>
                      <a href={`sms:${phoneTarget(m.phone)}`} className="font-semibold underline">
                        Text
                      </a>
                    </span>
                  )}
                  {m.id === me.id && (
                    <Link href="/profile" className="text-sm underline">
                      {!m.avatar_path ? "Add your photo" : m.phone ? "Edit your profile" : "Add your phone number"}
                    </Link>
                  )}
                </div>
              </div>

              {isAdmin && m.id !== me.id && (
                <div className="flex flex-wrap items-start justify-end gap-2">
                  {m.avatar_path && (
                    <ActionButton
                      action={removeMemberAvatar.bind(null, m.id)}
                      label="Remove photo"
                      pendingLabel="Removing…"
                      confirmText={`Take down ${fullName(m)}'s profile photo? They can add a new one.`}
                    />
                  )}
                  {m.status === "active" &&
                    (m.role === "admin" ? (
                      <ActionButton
                        action={setMemberRole.bind(null, m.id, "member")}
                        label="Remove admin"
                        confirmText={`Remove admin rights from ${fullName(m)}?`}
                      />
                    ) : (
                      <ActionButton
                        action={setMemberRole.bind(null, m.id, "admin")}
                        label="Make admin"
                        confirmText={`Make ${fullName(m)} an admin? Admins can invite and remove people.`}
                      />
                    ))}
                  {m.status === "active" ? (
                    <ActionButton
                      action={setMemberStatus.bind(null, m.id, "deactivated")}
                      label="Deactivate"
                      variant="danger"
                      confirmText={`Deactivate ${fullName(m)}? They'll lose access right away and can't sign in.`}
                    />
                  ) : (
                    <ActionButton
                      action={setMemberStatus.bind(null, m.id, "active")}
                      label="Reactivate"
                    />
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

function formatDay(iso: string) {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}
