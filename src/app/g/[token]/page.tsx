import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import type { Metadata } from "next";
import { eventEndMs } from "@/lib/events";
import { findGuest, loadGuestView } from "@/lib/guests-server";
import { GuestShell } from "@/components/guest/guest-shell";
import { GuestEvent } from "@/components/guest/guest-event";
import { GuestAnswerForm } from "@/components/guest/guest-answer-form";
import { GuestBringList } from "@/components/guest/guest-bring-list";
import { changeGuestAnswer } from "../actions";

// A guest's own page for one event: their answer, which they can change
// until it starts, and the bring list. The link was emailed to them.

export const metadata: Metadata = { title: "Your answer" };

export default function GuestPage({ params, searchParams }: PageProps<"/g/[token]">) {
  return (
    <GuestShell>
      <Suspense fallback={<p>Loading…</p>}>
        <GuestContent params={params} searchParams={searchParams} />
      </Suspense>
    </GuestShell>
  );
}

async function GuestContent({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { token } = await params;
  const justAnswered = (await searchParams).new === "1";
  await connection();
  const now = new Date();

  const guest = await findGuest(token);
  const view = guest ? await loadGuestView(guest.event_id, guest.id) : null;
  if (!guest || !view) {
    return (
      <p className="text-center">
        This link doesn&apos;t work any more. The event may have been cancelled, or you were taken off the guest list.
      </p>
    );
  }
  const started = new Date(view.event.starts_at).getTime() <= now.getTime();
  const isOver = eventEndMs(view.event) < now.getTime();
  const said =
    guest.status === null
      ? "You're invited"
      : guest.status === "going"
        ? "You're in"
        : guest.status === "maybe"
          ? "You said maybe"
          : "You said you can't make it";

  const answer = (
    <section className="flex flex-col gap-3 rounded-md border border-line bg-card p-3">
      {justAnswered && (
        <p className="font-semibold">
          Thanks, {guest.name}! We&apos;ve emailed you a link to this page, so you can come back to it.
        </p>
      )}
      <p>
        {guest.status === null && <>Hi {guest.name}! </>}
        <span className="font-semibold">{said}</span>
        {guest.status !== null && guest.status !== "no" && guest.extra > 0 && `, bringing ${guest.extra} more`}.
        {guest.status === null && !started && " Are you in?"}
      </p>
      {started ? (
        <p className="text-sm text-muted">It&apos;s started, so answers are closed.</p>
      ) : (
        <GuestAnswerForm
          action={changeGuestAnswer.bind(null, token)}
          askWho={false}
          current={guest.status}
          currentExtra={guest.extra}
          submitLabel={guest.status === null ? "Send my answer" : "Save my answer"}
        />
      )}
    </section>
  );

  return (
    <GuestEvent
      view={view}
      now={now}
      answer={answer}
      bring={<GuestBringList guestToken={token} items={view.items} isOver={isOver} />}
      footer={
        <p className="text-xs text-muted">
          {guest.unsubscribed ? (
            "You've stopped emails about this event."
          ) : (
            <>
              Emails about this event go to {guest.email}.{" "}
              <Link href={`/g/${token}/stop`} className="underline">
                Stop them
              </Link>
            </>
          )}
        </p>
      }
    />
  );
}
