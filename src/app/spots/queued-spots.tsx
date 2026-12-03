"use client";

import { useEffect, useState } from "react";
import { SPOT_KINDS } from "@/lib/spots";
import { QUEUE_EVENT, listQueuedSpots, removeQueuedSpot, type QueuedSpot } from "@/lib/offline-spots";

const when = new Intl.DateTimeFormat("en-US", {
  weekday: "short",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

/** Spots saved on this phone that haven't uploaded yet. Shows nothing if there are none. */
export function QueuedSpots() {
  const [spots, setSpots] = useState<QueuedSpot[]>([]);

  useEffect(() => {
    let live = true;
    const load = () =>
      listQueuedSpots()
        .then((s) => live && setSpots(s))
        .catch(() => live && setSpots([]));
    load();
    window.addEventListener(QUEUE_EVENT, load);
    return () => {
      live = false;
      window.removeEventListener(QUEUE_EVENT, load);
    };
  }, []);

  if (spots.length === 0) return null;

  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-sm font-bold uppercase tracking-wider text-muted">On this phone, waiting to upload</h2>
      <ul className="flex flex-col divide-y divide-line rounded-md border border-line bg-card">
        {spots.map((s) => {
          const kind = Object.hasOwn(SPOT_KINDS, s.kind) ? SPOT_KINDS[s.kind as keyof typeof SPOT_KINDS] : null;
          return (
            <li key={s.key} className="flex items-start gap-3 p-3">
              <span className="w-8 text-center text-2xl" aria-hidden>
                {kind?.emoji ?? "📍"}
              </span>
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="font-semibold break-words">{s.name}</span>
                <span className="text-xs text-muted">
                  {s.audienceLabel} · saved {when.format(new Date(s.savedAt))}
                </span>
                <span className="text-xs text-muted">
                  {s.lat.toFixed(5)}, {s.lng.toFixed(5)}
                </span>
                {s.error ? (
                  <span className="text-sm text-danger">Couldn&apos;t upload: {s.error}</span>
                ) : (
                  <span className="text-xs text-muted">Uploads by itself when there&apos;s signal.</span>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  if (window.confirm(`Throw away ${s.name}? It hasn't uploaded, so it'll be gone for good.`)) {
                    void removeQueuedSpot(s.key);
                  }
                }}
                className="min-h-9 shrink-0 rounded-md border border-line px-3 text-sm font-semibold"
              >
                Discard
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
