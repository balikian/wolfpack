"use client";

import { useState, useSyncExternalStore } from "react";
import Image from "next/image";
import { INSTALL_HIDDEN_KEY, INSTALL_READY_EVENT } from "@/lib/install";
import { AddBoxIcon, DotsIcon, ShareIcon } from "./icons";

// "Add Wolfpack to your home screen": a banner on the home page for phones,
// and the same steps on the More page. Android browsers can show their own
// install dialog (caught early by INSTALL_SCRIPT); iPhones only offer it
// from Safari's Share menu, so they get steps.

type Device = "iphone" | "android" | "desktop";

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

declare global {
  interface Window {
    __wpInstall?: InstallPromptEvent | null;
  }
}

const HIDE_DAYS = 30;
const HIDDEN_CHANGED = "wp-install-hidden-changed";
const noSubscribe = () => () => {};

function detectDevice(): Device {
  const ua = navigator.userAgent;
  // iPads report themselves as Macs; a touch screen gives them away.
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return "iphone";
  if (/Android/.test(ua)) return "android";
  return "desktop";
}

/** Which kind of device this is; null until the page runs in the browser. */
export function useDevice(): Device | null {
  return useSyncExternalStore(noSubscribe, detectDevice, () => null);
}

const STANDALONE = "(display-mode: standalone)";

/** True when Wolfpack was opened from the home screen. */
export function useInstalledApp(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const mq = matchMedia(STANDALONE);
      mq.addEventListener("change", onChange);
      return () => mq.removeEventListener("change", onChange);
    },
    () => matchMedia(STANDALONE).matches || (navigator as { standalone?: boolean }).standalone === true,
    () => false,
  );
}

/** Chrome's install dialog, when the browser offers one. */
function useInstallPrompt(): InstallPromptEvent | null {
  return useSyncExternalStore(
    (onChange) => {
      window.addEventListener(INSTALL_READY_EVENT, onChange);
      return () => window.removeEventListener(INSTALL_READY_EVENT, onChange);
    },
    () => window.__wpInstall ?? null,
    () => null,
  );
}

/** Whether "Not now" (for 30 days) or "I've added it" hid the banner here. */
function useBannerHidden(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      window.addEventListener("storage", onChange);
      window.addEventListener(HIDDEN_CHANGED, onChange);
      return () => {
        window.removeEventListener("storage", onChange);
        window.removeEventListener(HIDDEN_CHANGED, onChange);
      };
    },
    () => {
      try {
        const v = localStorage.getItem(INSTALL_HIDDEN_KEY);
        return v === "forever" || (v !== null && Number(v) > Date.now());
      } catch {
        return false;
      }
    },
    () => true,
  );
}

function hideBanner(forever: boolean) {
  try {
    localStorage.setItem(
      INSTALL_HIDDEN_KEY,
      forever ? "forever" : String(Date.now() + HIDE_DAYS * 24 * 60 * 60 * 1000),
    );
  } catch {
    // Private browsing: it just comes back next visit.
  }
  window.dispatchEvent(new Event(HIDDEN_CHANGED));
}

/** The home page banner: phones only, not inside the home-screen app, until hidden. */
export function InstallBanner() {
  const device = useDevice();
  const installed = useInstalledApp();
  const hidden = useBannerHidden();
  const prompt = useInstallPrompt();
  if (!device || device === "desktop" || installed || hidden) return null;

  return (
    <section
      aria-labelledby="install-title"
      className="flex flex-col gap-3 rounded-lg border-[1.5px] border-forest bg-card p-4"
    >
      <div className="flex items-center gap-3">
        <Image
          src="/icons/icon-192.png"
          alt=""
          width={48}
          height={48}
          className="size-12 shrink-0 rounded-xl"
        />
        <div className="flex min-w-0 flex-col">
          <h2 id="install-title" className="font-semibold">
            Put Wolfpack on your home screen
          </h2>
          <p className="text-sm text-muted">It opens like an app, one tap away.</p>
        </div>
      </div>

      {device === "android" && prompt ? <InstallButton prompt={prompt} /> : <Steps device={device} />}

      <div className="flex flex-wrap justify-end gap-2">
        <button
          type="button"
          onClick={() => hideBanner(false)}
          className="min-h-11 rounded-md px-3 font-semibold text-muted"
        >
          Not now
        </button>
        <button
          type="button"
          onClick={() => hideBanner(true)}
          className="min-h-11 rounded-md border-[1.5px] border-ink px-4 font-semibold"
        >
          I&apos;ve added it
        </button>
      </div>
    </section>
  );
}

/** The More page section: always there, so the steps can be found again. */
export function InstallHelp() {
  const device = useDevice();
  const installed = useInstalledApp();
  const prompt = useInstallPrompt();
  if (!device) return null;

  if (installed) {
    return <p className="text-sm text-muted">You&apos;re using the home screen app. Nothing to do here.</p>;
  }
  if (device === "desktop") {
    return (
      <div className="flex flex-col gap-4">
        <p className="text-sm">
          On your phone, open <strong>wolfpackindustries.club</strong> and sign in, then:
        </p>
        <div className="flex flex-col gap-2">
          <h3 className="label">iPhone</h3>
          <Steps device="iphone" />
        </div>
        <div className="flex flex-col gap-2">
          <h3 className="label">Android</h3>
          <Steps device="android" />
        </div>
      </div>
    );
  }
  return device === "android" && prompt ? <InstallButton prompt={prompt} /> : <Steps device={device} />;
}

function InstallButton({ prompt }: { prompt: InstallPromptEvent }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await prompt.prompt();
          await prompt.userChoice;
        } catch {
          // Already used or not allowed; the steps below still work.
        }
        // Chrome's dialog works once per page load.
        window.__wpInstall = null;
        window.dispatchEvent(new Event(INSTALL_READY_EVENT));
        setBusy(false);
      }}
      className="min-h-11 self-start rounded-md bg-blaze px-5 font-semibold text-on-blaze disabled:opacity-60"
    >
      Install Wolfpack
    </button>
  );
}

const keyIcon = "inline size-5 align-[-4px] text-forest";

function Steps({ device }: { device: "iphone" | "android" }) {
  if (device === "iphone") {
    return (
      <div className="flex flex-col gap-2 text-sm">
        <ol className="flex list-decimal flex-col gap-1.5 pl-5">
          <li>
            In Safari, tap the Share button <ShareIcon className={keyIcon} />. On newer iPhones, tap{" "}
            <strong>⋯</strong> at the bottom first.
          </li>
          <li>
            Scroll down and tap{" "}
            <span className="whitespace-nowrap">
              <strong>Add to Home Screen</strong> <AddBoxIcon className={keyIcon} />.
            </span>
          </li>
          <li>
            Tap <strong>Add</strong>.
          </li>
        </ol>
        <p className="text-muted">
          In Chrome, Share is in the address bar. No Share button? Open this page in Safari.
        </p>
        <p className="text-muted">
          If the app asks you to sign in, use the <strong>code</strong> from the sign-in email. Tapping the
          email&apos;s link opens Safari, not the app.
        </p>
      </div>
    );
  }
  return (
    <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-sm">
      <li>
        In Chrome, tap the menu <DotsIcon className={keyIcon} /> at the top right.
      </li>
      <li>
        Tap <strong>Add to Home screen</strong> or <strong>Install app</strong>.
      </li>
      <li>
        Tap <strong>Install</strong> (or <strong>Add</strong>).
      </li>
    </ol>
  );
}
