import { Suspense } from "react";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { eventEndMs } from "@/lib/events";
import { findGuest, findShare, loadGuestView } from "@/lib/guests-server";
import { guestCookieName } from "@/lib/guests";
import { formatWhen } from "@/lib/time";
import { GuestShell } from "@/components/guest/guest-shell";
import { GuestEvent } from "@/components/guest/guest-event";
import { GuestAnswerForm } from "@/components/guest/guest-answer-form";
import { GuestBringList } from "@/components/guest/guest-bring-list";
import { answerFromShare } from "@/app/g/actions";

// An event's share link: anyone with it sees the event and can answer with
// their name and email, without signing in (see the event_sharing migration).

export async function generateMetadata({ params }: PageProps<"/e/[token]">): Promise<Metadata> {
  const { token } = await params;
  const share = await findShare(token);
  const view = share ? await loadGuestView(share.eventId, null) : null;
  if (!view) return { title: "Wolfpack" };
  // What a link preview in a text message shows.
  const description = formatWhen(view.event.starts_at, view.event.ends_at);
  return {
    title: { absolute: view.event.title },
    description,
    openGraph: { title: view.event.title, description },
  };
}

export default function SharePage({ params }: PageProps<"/e/[token]">) {
  return (
    <GuestShell>
      <Suspense fallback={<p>Loading…</p>}>
        <ShareContent params={params} />
      </Suspense>
    </GuestShell>
  );
}

async function ShareContent({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  await connection();
  const now = new Date();
  const share = await findShare(token);
  if (!share) {
    return (
      <p className="text-center">
        This link has been turned off, or it isn&apos;t quite right. Ask whoever sent it for a new one.
      </p>
    );
  }

  // Members who can see the event get the full page instead.
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (claims?.claims) {
    const { data: visible } = await supabase.from("events").select("id").eq("id", share.eventId).maybeSingle();
    if (visible) redirect(`/events/${share.eventId}`);
  }

  // Answered from this browser before? Point them at their own page.
  const remembered = (await cookies()).get(guestCookieName(share.eventId))?.value;
  const me = remembered ? await findGuest(remembered) : null;
  const myGuest = me && me.event_id === share.eventId ? me : null;

  const view = await loadGuestView(share.eventId, null);
  if (!view) return <p className="text-center">This event isn&apos;t there any more.</p>;
  const started = new Date(view.event.starts_at).getTime() <= now.getTime();
  const isOver = eventEndMs(view.event) < now.getTime();

  const answer = myGuest ? (
    <section className="flex flex-col gap-2 rounded-md border border-line bg-card p-3">
      <p>
        You answered as <span className="font-semibold">{myGuest.name}</span>.
      </p>
      <Link
        href={`/g/${myGuest.token}`}
        className="inline-flex min-h-11 items-center justify-center rounded-md bg-blaze px-4 font-semibold text-on-blaze"
      >
        Go to your page
      </Link>
      <p className="text-xs text-muted">Change your answer or sign up to bring something there.</p>
    </section>
  ) : started ? (
    <p className="text-muted">It&apos;s already started, so answers are closed.</p>
  ) : (
    <section className="flex flex-col gap-2">
      <h2 className="label">Are you in?</h2>
      <GuestAnswerForm action={answerFromShare.bind(null, token)} askWho current={null} submitLabel="Send my answer" />
    </section>
  );

  return (
    <GuestEvent
      view={view}
      now={now}
      answer={answer}
      bring={<GuestBringList guestToken={null} items={view.items} isOver={isOver || started} />}
    />
  );
}
