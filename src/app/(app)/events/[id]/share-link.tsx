"use client";

import { useState, useSyncExternalStore, useTransition } from "react";
import { changeShareLink, makeShareLink } from "../share-actions";

const noSubscribe = () => () => {};

/**
 * The event's share link for people outside the Wolfpack: make it, copy it,
 * send it with the phone's share sheet. The event's maker or an admin can
 * turn it off or swap it for a new one.
 */
export function ShareLink({
  eventId,
  title,
  token,
  canManage,
  circleName,
}: {
  eventId: string;
  title: string;
  token: string | null;
  canManage: boolean;
  circleName: string | null;
}) {
  // Browser-only facts; empty while rendering on the server.
  const origin = useSyncExternalStore(noSubscribe, () => window.location.origin, () => "");
  const canShare = useSyncExternalStore(noSubscribe, () => typeof navigator.share === "function", () => false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const url = token && origin ? `${origin}/e/${token}` : "";
  const run = (fn: () => Promise<{ error: string | null; token?: string | null }>, done?: string) =>
    startTransition(async () => {
      setError(null);
      setNote(null);
      const r = await fn();
      // The actions refresh the page, which brings the new link down.
      if (r.error) setError(r.error);
      else if (done) setNote(done);
    });
  const button = "min-h-9 rounded-md border border-line px-3 text-sm font-semibold disabled:opacity-60";

  return (
    <section className="flex flex-col gap-2">
      <h2 className="label">Share outside the pack</h2>
      <p className="text-sm text-muted">
        Anyone with the link can see this event and answer with their name and email, without signing in. They see
        first names of who&apos;s coming and the bring list, not the chat, photos or rides.
        {circleName && ` The link shows it to people outside ${circleName}; the circle's name stays hidden.`}
      </p>
      {!token ? (
        <button type="button" disabled={pending} onClick={() => run(() => makeShareLink(eventId))} className={`${button} self-start`}>
          {pending ? "Making…" : "Make a share link"}
        </button>
      ) : (
        <>
          <input
            readOnly
            value={url}
            aria-label="Share link"
            onFocus={(e) => e.currentTarget.select()}
            className="min-h-11 w-full rounded-md border border-line bg-card px-3 text-sm"
          />
          <div className="flex flex-wrap gap-2">
            {canShare && (
              <button
                type="button"
                onClick={() => navigator.share({ title, url }).catch(() => {})}
                className="min-h-9 rounded-md bg-blaze px-3 text-sm font-semibold text-on-blaze"
              >
                Share…
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                navigator.clipboard.writeText(url).then(
                  () => setNote("Copied."),
                  () => setNote("Couldn't copy. Select the link and copy it."),
                )
              }
              className={button}
            >
              Copy link
            </button>
            {canManage && (
              <>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => {
                    if (window.confirm("Make a new link? The old one will stop working (guests' own links keep working)."))
                      run(() => changeShareLink(eventId, true), "New link made.");
                  }}
                  className={button}
                >
                  New link
                </button>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => {
                    if (window.confirm("Turn the link off? Nobody new can answer from it (guests' own links keep working)."))
                      run(() => changeShareLink(eventId, false), "Link turned off.");
                  }}
                  className="min-h-9 rounded-md border border-danger px-3 text-sm font-semibold text-danger disabled:opacity-60"
                >
                  Turn off
                </button>
              </>
            )}
          </div>
        </>
      )}
      {note && (
        <p role="status" className="text-sm">
          {note}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </section>
  );
}
