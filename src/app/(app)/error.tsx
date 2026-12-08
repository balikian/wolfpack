"use client";

import { useEffect } from "react";
import Link from "next/link";

/**
 * When something on a page fails (often the phone losing its connection
 * mid-tap), say so plainly and keep the top bar and tabs. Try again
 * reloads the page; Basecamp is the way out, since the phone's Back can
 * land on the sign-in page.
 */
export default function AppError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  const offline = typeof navigator !== "undefined" && !navigator.onLine;
  // Matches the server's log line for this error.
  const digest = error instanceof Error ? (error as Error & { digest?: string }).digest : undefined;

  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-4 px-4 py-6">
      <h1 className="display text-4xl">{offline ? "No signal" : "That didn't work"}</h1>
      <p>
        {offline
          ? "Your phone is offline. Try again once you have signal."
          : "Wolfpack couldn't finish that, maybe because the connection dropped. Try again, and if it keeps happening, tell an admin."}
      </p>
      <div className="flex flex-col gap-2 sm:flex-row">
        <button
          type="button"
          onClick={() => retry()}
          className="min-h-11 rounded-md bg-blaze px-4 font-semibold text-on-blaze"
        >
          Try again
        </button>
        <Link
          href="/"
          className="inline-flex min-h-11 items-center justify-center rounded-md border border-line px-4 font-semibold"
        >
          Go to Basecamp
        </Link>
      </div>
      {digest && <p className="text-xs text-muted">Error code {digest}</p>}
    </main>
  );
}
