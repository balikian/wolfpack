import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import type { Metadata } from "next";
import { createAdminClient } from "@/lib/supabase/admin";
import { findGuest } from "@/lib/guests-server";
import { GuestShell } from "@/components/guest/guest-shell";
import { ActionButton } from "@/components/action-button";
import { stopGuestEmails } from "../../actions";

// From the "Stop these emails" link in guests' emails: stop emails about
// this event, or every email from the Wolfpack (including future invites).

export const metadata: Metadata = { title: "Stop emails" };

export default function StopPage({ params }: PageProps<"/g/[token]/stop">) {
  return (
    <GuestShell>
      <Suspense fallback={<p>Loading…</p>}>
        <StopContent params={params} />
      </Suspense>
    </GuestShell>
  );
}

async function StopContent({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  await connection();
  const guest = await findGuest(token);
  if (!guest) {
    return <p className="text-center">This link doesn&apos;t work any more, so you won&apos;t get emails about that event.</p>;
  }
  const admin = createAdminClient();
  const [{ data: event }, { data: optedOut }] = await Promise.all([
    admin.from("events").select("title").eq("id", guest.event_id).maybeSingle<{ title: string }>(),
    admin.from("email_opt_outs").select("email").eq("email", guest.email).maybeSingle(),
  ]);
  const title = event?.title ?? "this event";

  return (
    <section className="flex flex-col gap-4">
      <h1 className="display text-4xl">Stop emails</h1>
      {optedOut ? (
        <p>
          Done. {guest.email} won&apos;t get any more emails from the Wolfpack, and nobody can invite it again.
        </p>
      ) : (
        <>
          <p>
            {guest.unsubscribed
              ? `You won't get any more emails about ${title}.`
              : `Emails about ${title} go to ${guest.email}.`}
          </p>
          <div className="flex flex-col items-start gap-3">
            {!guest.unsubscribed && (
              <ActionButton
                action={stopGuestEmails.bind(null, token, false)}
                label={`Stop emails about ${title}`}
                pendingLabel="Saving…"
                variant="primary"
              />
            )}
            <ActionButton
              action={stopGuestEmails.bind(null, token, true)}
              label="Stop all Wolfpack emails"
              pendingLabel="Saving…"
              variant="danger"
              confirmText="No more emails from the Wolfpack about anything, and no more invites. Sure?"
            />
          </div>
        </>
      )}
      <Link href={`/g/${token}`} className="text-sm underline">
        Back to the event
      </Link>
    </section>
  );
}
