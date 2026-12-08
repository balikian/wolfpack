"use client";

import { useSyncExternalStore } from "react";

// Signing in leaves a cookie that keeps you signed in. A browser set to
// block cookies throws it away: the page right after signing in still shows
// (it comes back with the sign-in itself), but every tap after that is
// signed out and fails. This says so, with how to fix it.

const noSubscribe = () => () => {};

/** The Supabase sign-in cookie (one piece, or the first of several). */
const AUTH_COOKIE = /(?:^|;\s*)sb-[^=;]+-auth-token(?:\.0)?=/;

function cookiesBlocked(): boolean {
  return !navigator.cookieEnabled;
}

/** On a signed-in page, the browser should be holding the sign-in cookie. */
function signInNotKept(): boolean {
  return !navigator.cookieEnabled || !AUTH_COOKIE.test(document.cookie);
}

/**
 * `signedIn`: on pages only signed-in members see, also warns when the
 * sign-in cookie is missing. Elsewhere (the sign-in pages) it warns only
 * when the browser says cookies are off.
 */
export function CookieWarning({ signedIn = false }: { signedIn?: boolean }) {
  const blocked = useSyncExternalStore(noSubscribe, signedIn ? signInNotKept : cookiesBlocked, () => false);
  if (!blocked) return null;

  return (
    <div role="alert" className="mx-auto w-full max-w-xl px-4 pt-4">
      <div className="flex flex-col gap-2 rounded-md border-2 border-danger bg-card p-3 text-left text-ink">
        <p className="font-semibold">Your browser is blocking cookies, so Wolfpack can&apos;t keep you signed in.</p>
        <p className="text-sm">
          Taps like &ldquo;I&apos;m in&rdquo; will fail until cookies are allowed for this site. In Chrome:
        </p>
        <ol className="list-decimal pl-5 text-sm">
          <li>Tap the icon at the left of the address bar, then allow cookies (or site data) for this site.</li>
          <li>
            Also check ⋮ → Settings → Site settings → On-device site data: it should allow sites to save data.
          </li>
          <li>Then sign in again.</li>
        </ol>
        <p className="text-sm">On an iPhone, check Settings → Apps → Safari: Block All Cookies should be off.</p>
      </div>
    </div>
  );
}
