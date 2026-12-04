"use client";

import { useActionState, useState } from "react";
import { createInvite, type Delivery, type InviteState } from "./actions";

const initial: InviteState = { status: "idle" };

/**
 * Invite by email. With a fixed email it's one of a pending invite's buttons:
 * "Resend invite" (emails a new link) or, with `linkOnly`, "Get link to text"
 * (makes a new link without emailing it).
 */
export function InviteForm({ fixedEmail, linkOnly = false }: { fixedEmail?: string; linkOnly?: boolean }) {
  const [state, action, pending] = useActionState(createInvite, initial);

  return (
    <div className={`flex flex-col gap-2 ${fixedEmail && state.status !== "idle" ? "basis-full" : ""}`}>
      <form action={action} className="flex flex-wrap items-end justify-end gap-2">
        {linkOnly && <input type="hidden" name="delivery" value="link" />}
        {fixedEmail ? (
          <input type="hidden" name="email" value={fixedEmail} />
        ) : (
          <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm font-semibold">
            Friend&apos;s email
            <input
              name="email"
              type="email"
              required
              autoComplete="off"
              placeholder="friend@example.com"
              className="min-h-11 rounded-md border border-line bg-card px-3 text-base font-normal"
            />
          </label>
        )}
        <button
          type="submit"
          disabled={pending}
          className={
            fixedEmail
              ? "min-h-9 rounded-md border border-line px-3 text-sm font-semibold disabled:opacity-60"
              : "min-h-11 rounded-md bg-blaze px-4 font-semibold text-on-blaze disabled:opacity-60"
          }
        >
          {linkOnly
            ? pending ? "Making link…" : "Get link to text"
            : pending ? "Sending…" : fixedEmail ? "Resend invite" : "Send invite"}
        </button>
      </form>

      {state.status === "error" && (
        <p className="text-sm text-danger" role="alert">
          {state.message}
        </p>
      )}
      {state.status === "created" && (
        <NewLink email={state.email} link={state.link} delivery={state.delivery} />
      )}
    </div>
  );
}

function NewLink({ email, link, delivery }: { email: string; link: string; delivery: Delivery }) {
  const [copied, setCopied] = useState<boolean | null>(null);
  // Phones can hand the link straight to Messages.
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  return (
    <div className="flex flex-col gap-2 rounded-md border border-line bg-card p-3 text-sm" role="status">
      {delivery === "emailed" ? (
        <p>
          Invite emailed to <strong>{email}</strong>. If it doesn&apos;t arrive,
          send them this link yourself. It works once and expires in 7 days.
          This is the only time it&apos;s shown.
        </p>
      ) : delivery === "email-failed" ? (
        <p>
          <strong>Couldn&apos;t email the invite.</strong> Send this link to{" "}
          <strong>{email}</strong> yourself. It works once and expires in 7
          days. This is the only time it&apos;s shown.
        </p>
      ) : (
        <p>
          New link for <strong>{email}</strong>. Text it to them. It works once
          and expires in 7 days. Any earlier link for them, including the one
          in their email, no longer works. This is the only time it&apos;s shown.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <input
          readOnly
          value={link}
          onFocus={(e) => e.currentTarget.select()}
          className="min-h-9 min-w-0 flex-1 basis-48 rounded-md border border-line bg-paper px-2 font-mono text-xs"
          aria-label="Invite link"
        />
        <button
          type="button"
          onClick={() => {
            navigator.clipboard
              ?.writeText(link)
              .then(() => setCopied(true), () => setCopied(false));
          }}
          className="min-h-9 rounded-md bg-forest px-3 font-semibold text-on-forest"
        >
          <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
        </button>
        {canShare && (
          <button
            type="button"
            onClick={() => {
              navigator
                .share({ text: "You're invited to Wolfpack. Join the pack here:", url: link })
                .catch(() => {});
            }}
            className="min-h-9 rounded-md border border-line px-3 font-semibold"
          >
            Share
          </button>
        )}
      </div>
      {copied === false && (
        <p className="text-danger">Couldn&apos;t copy. Press and hold the link to copy it.</p>
      )}
    </div>
  );
}
