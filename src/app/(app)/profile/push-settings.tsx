"use client";

import { startTransition, useActionState, useEffect, useState } from "react";
import Link from "next/link";
import { PUSH_CHOICES, type PushSettings as Choices } from "@/lib/notification-settings";
import { useDevice, useInstalledApp } from "@/components/install-app";
import { forgetPushDevice, savePushDevice, savePushSettings, sendTestPush, type SettingsState } from "./actions";

const VAPID_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "";
const initial: SettingsState = { error: null, saved: false };

/** Where this device stands with notifications. */
type Status =
  | "checking"
  | "unsupported" // this browser can't do push
  | "install-first" // iPhone: only the home screen app can
  | "live-only" // no service worker (npm run dev)
  | "not-set-up" // the site has no VAPID key yet
  | "blocked" // the person said no; only phone settings can undo it
  | "off"
  | "on";

async function currentSubscription(): Promise<PushSubscription | null> {
  const reg = await navigator.serviceWorker.getRegistration();
  return reg ? reg.pushManager.getSubscription() : null;
}

async function checkStatus(): Promise<Status> {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    return "unsupported";
  }
  if (!VAPID_KEY) return "not-set-up";
  const reg = await navigator.serviceWorker.getRegistration();
  if (!reg) return "live-only";
  if (Notification.permission === "denied") return "blocked";
  const sub = await reg.pushManager.getSubscription();
  if (!sub) return "off";
  // Make sure the server has this phone down as the signed-in person's.
  void savePushDevice(sub.toJSON());
  return "on";
}

/** The VAPID public key in the form pushManager.subscribe wants. */
function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const b64 = (base64url + "=".repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

const button = "min-h-11 rounded-md px-4 font-semibold disabled:opacity-60";

/** Turning notifications on for this device, and what gets pushed. */
export function PushSettings({ settings }: { settings: Choices }) {
  const device = useDevice();
  const installed = useInstalledApp();
  const [status, setStatus] = useState<Status>("checking");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    checkStatus().then(
      (s) => alive && setStatus(s),
      () => alive && setStatus("unsupported"),
    );
    return () => {
      alive = false;
    };
  }, []);

  // iPhones only allow push in the home screen app.
  const shown: Status = device === "iphone" && !installed && status !== "checking" ? "install-first" : status;

  async function turnOn() {
    setBusy(true);
    setNote(null);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setStatus(permission === "denied" ? "blocked" : "off");
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID_KEY) }));
      const { ok } = await savePushDevice(sub.toJSON());
      if (!ok) {
        await sub.unsubscribe();
        setNote("Couldn't turn them on. Try again.");
        return;
      }
      setStatus("on");
    } catch {
      setNote("Couldn't turn them on. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function turnOff() {
    setBusy(true);
    setNote(null);
    try {
      const sub = await currentSubscription();
      if (sub) {
        await forgetPushDevice(sub.endpoint);
        await sub.unsubscribe();
      }
      setStatus("off");
    } finally {
      setBusy(false);
    }
  }

  async function test() {
    setBusy(true);
    setNote(null);
    const { error } = await sendTestPush();
    setNote(error ?? "Sent. It should pop up in a few seconds.");
    setBusy(false);
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <p className="text-sm font-semibold">This device</p>
        {shown === "checking" && <p className="text-sm text-muted">Checking…</p>}
        {shown === "unsupported" && (
          <p className="text-sm text-muted">This browser can&apos;t show notifications. Try Chrome or Safari on your phone.</p>
        )}
        {shown === "install-first" && (
          <p className="text-sm">
            On iPhone, notifications only work in the home screen app.{" "}
            <Link href="/more" className="font-semibold underline">
              Add Wolfpack to your home screen
            </Link>
            , open it from there, then come back here.
          </p>
        )}
        {shown === "live-only" && (
          <p className="text-sm text-muted">Notifications work on the live site, wolfpackindustries.club.</p>
        )}
        {shown === "not-set-up" && <p className="text-sm text-muted">Notifications aren&apos;t set up on the site yet.</p>}
        {shown === "blocked" && (
          <p className="text-sm">
            Notifications are blocked for Wolfpack on this device. To allow them, open your phone&apos;s
            settings (or the browser&apos;s site settings), find Wolfpack, and turn notifications on.
          </p>
        )}
        {shown === "off" && (
          <button type="button" onClick={turnOn} disabled={busy} className={`${button} self-start bg-blaze text-on-blaze`}>
            {busy ? "Turning on…" : "Turn on notifications"}
          </button>
        )}
        {shown === "on" && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold text-forest">On for this device.</span>
            <button type="button" onClick={test} disabled={busy} className={`${button} border-[1.5px] border-ink`}>
              Send a test
            </button>
            <button type="button" onClick={turnOff} disabled={busy} className={`${button} text-muted`}>
              Turn off
            </button>
          </div>
        )}
        {note && (
          <p className="text-sm text-muted" role="status">
            {note}
          </p>
        )}
      </div>

      <PushChoices settings={settings} />
    </div>
  );
}

function PushChoices({ settings }: { settings: Choices }) {
  const [state, action, pending] = useActionState(savePushSettings, initial);
  const [dirty, setDirty] = useState(false);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        setDirty(false);
        startTransition(() => action(fd));
      }}
      onChange={() => setDirty(true)}
      className="flex flex-col gap-2"
    >
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-semibold">Notify me about</legend>
        {PUSH_CHOICES.map((c) => (
          <label key={c.name} className="flex items-start gap-3">
            <input
              type="checkbox"
              name={c.name}
              defaultChecked={settings[c.name]}
              className="mt-1 size-5 shrink-0 accent-[var(--forest)]"
            />
            <span className="flex flex-col">
              <span>{c.label}</span>
              {c.hint && <span className="text-sm text-muted">{c.hint}</span>}
            </span>
          </label>
        ))}
      </fieldset>
      <p className="text-sm text-muted">These apply to every device you turn notifications on for.</p>
      <div className="flex items-center gap-3">
        <button type="submit" disabled={pending} className={`${button} bg-forest text-on-forest`}>
          {pending ? "Saving…" : "Save notification choices"}
        </button>
        {state.saved && !dirty && !pending && (
          <span className="text-sm text-muted" role="status">
            Saved
          </span>
        )}
      </div>
      {state.error && (
        <p className="text-sm text-danger" role="alert">
          {state.error}
        </p>
      )}
    </form>
  );
}
