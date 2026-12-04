"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { uploadQueuedSpot, type UploadResult } from "@/app/(app)/spots/actions";
import {
  QUEUE_EVENT,
  listQueuedSpots,
  markQueuedSpot,
  queuedSpotForm,
  removeQueuedSpot,
  withTimeout,
} from "@/lib/offline-spots";
import { loadLeaflet } from "./map-common";

const RETRY_MS = 20_000;

type Status =
  | { kind: "idle" }
  | { kind: "waiting"; count: number; refused: number; blocked: "signed-out" | "other-account" | null }
  | { kind: "uploading"; count: number }
  | { kind: "done"; count: number };

/**
 * On every page: sets up offline use (the service worker in public/sw.js)
 * and uploads spots saved on this phone while offline, with a small note
 * at the bottom of the screen while any are waiting.
 */
export function OfflineSync() {
  const router = useRouter();
  const pathname = usePathname();
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const busy = useRef(false);

  // Spots the server turned down are retried only when a page opens
  // (`retryRefused`), not every few seconds.
  const sync = useEffectEvent(async (retryRefused = false) => {
    if (busy.current) return;
    busy.current = true;
    try {
      const spots = await listQueuedSpots();
      if (spots.length === 0) {
        setStatus((s) => (s.kind === "done" ? s : { kind: "idle" }));
        return;
      }
      let blocked: "signed-out" | "other-account" | null = null;
      let uploaded = 0;
      const due = spots.filter((s) => retryRefused || !s.error);
      if (navigator.onLine && due.length > 0) {
        setStatus({ kind: "uploading", count: due.length });
        for (const spot of due) {
          let result: UploadResult;
          try {
            result = await withTimeout(uploadQueuedSpot(spot.memberId, queuedSpotForm(spot)), 30_000);
          } catch {
            break; // No connection after all; try again later.
          }
          if (result.status === "uploaded") {
            await removeQueuedSpot(spot.key);
            uploaded++;
          } else if (result.status === "refused") {
            await markQueuedSpot(spot.key, result.error);
          } else if (result.status === "signed-out") {
            blocked = "signed-out";
            break;
          } else if (result.status === "other-account") {
            blocked = "other-account";
          }
        }
      }
      const left = await listQueuedSpots();
      if (uploaded > 0) router.refresh();
      if (left.length === 0 && uploaded > 0) {
        setStatus({ kind: "done", count: uploaded });
      } else if (left.length === 0) {
        setStatus({ kind: "idle" });
      } else {
        setStatus({ kind: "waiting", count: left.length, refused: left.filter((s) => s.error).length, blocked });
      }
    } catch {
      // No IndexedDB here (private window and the like): nothing to upload.
    } finally {
      busy.current = false;
    }
  });

  useEffect(() => {
    const run = () => void sync();
    const onVisible = () => document.visibilityState === "visible" && run();
    // The phone says "online" a few seconds before the connection really
    // works, so try again shortly after too.
    const onOnline = () => {
      run();
      setTimeout(run, 4000);
    };
    const first = () => void sync(true);
    first();
    window.addEventListener("online", onOnline);
    window.addEventListener(QUEUE_EVENT, run);
    document.addEventListener("visibilitychange", onVisible);
    // And keep trying while the app is on screen. With nothing waiting this
    // is one quick look at the phone's storage, no network.
    const retry = setInterval(() => document.visibilityState === "visible" && run(), RETRY_MS);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener(QUEUE_EVENT, run);
      document.removeEventListener("visibilitychange", onVisible);
      clearInterval(retry);
    };
  }, []);

  // Offline use: the service worker keeps the new-spot page and the code it
  // needs. Production only, so local development never runs stale code.
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker
      .register("/sw.js", { scope: "/", updateViaCache: "none" })
      .then(() => navigator.serviceWorker.ready)
      .then((reg) => {
        if (!navigator.onLine) return;
        reg.active?.postMessage({ type: "warm", build: process.env.WP_BUILD });
        // Fetch the map code once so the service worker keeps it too.
        loadLeaflet().catch(() => {});
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (status.kind !== "done") return;
    const t = setTimeout(() => setStatus({ kind: "idle" }), 6000);
    return () => clearTimeout(t);
  }, [status]);

  // The spots page lists waiting spots itself.
  if (status.kind === "idle" || pathname === "/spots") return null;

  const spots = (n: number) => (n === 1 ? "1 spot" : `${n} spots`);
  let text: string;
  if (status.kind === "uploading") text = `Uploading ${spots(status.count)} saved on this phone…`;
  else if (status.kind === "done") text = `Uploaded ${spots(status.count)} saved on this phone.`;
  else if (status.blocked === "signed-out") text = `${spots(status.count)} saved on this phone. Sign in to upload.`;
  else if (status.refused > 0) text = `${spots(status.refused)} saved on this phone couldn't upload.`;
  else if (status.blocked === "other-account")
    text = `${spots(status.count)} saved on this phone by another account. Sign in as them to upload.`;
  else text = `${spots(status.count)} saved on this phone. Uploads when there's signal.`;

  return (
    <div
      role="status"
      // Just above the phone tab bar; at the bottom on desktop.
      className="fixed inset-x-0 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-[1200] flex justify-center px-4 pb-2 md:bottom-0 md:pb-4"
    >
      <p className="flex max-w-xl items-center gap-3 rounded-lg bg-ink px-4 py-3 text-sm text-paper shadow-lg">
        <span>📍 {text}</span>
        {status.kind !== "uploading" && (
          <Link href="/spots" className="font-semibold underline">
            Spots
          </Link>
        )}
      </p>
    </div>
  );
}
