"use client";

import { useState, useTransition } from "react";
import { forgetContact, inviteGuests, type InviteResult } from "../share-actions";

type Contact = { email: string; name: string };

const MAX_ROWS = 30;

/**
 * Invite people outside the pack by email: tick saved contacts, or type in
 * names and emails. Each gets an email from "<you> via Wolfpack" with their
 * own link; replies come to you.
 */
export function InviteForm({ eventId, contacts }: { eventId: string; contacts: Contact[] }) {
  const [rows, setRows] = useState(contacts.length ? 1 : 2);
  const [result, setResult] = useState<InviteResult | null>(null);
  const [pending, startTransition] = useTransition();
  const [formKey, setFormKey] = useState(0);
  const field = "min-h-11 w-full min-w-0 rounded-md border border-line bg-card px-3 text-base";

  return (
    <details className="rounded-md border border-line bg-card px-3 py-2">
      <summary className="cursor-pointer font-semibold">Invite by email</summary>
      <form
        key={formKey}
        onSubmit={(e) => {
          e.preventDefault();
          const formData = new FormData(e.currentTarget);
          setResult(null);
          startTransition(async () => {
            const r = await inviteGuests(eventId, { error: null }, formData);
            setResult(r);
            if (!r.error) {
              // Clear the form for the next batch.
              setFormKey((k) => k + 1);
              setRows(1);
            }
          });
        }}
        className="mt-3 flex flex-col gap-3"
      >
        {contacts.length > 0 && (
          <fieldset className="flex flex-col gap-1.5">
            <legend className="mb-1 text-sm font-semibold">Your contacts</legend>
            {contacts.map((c) => (
              <div key={c.email} className="flex items-center justify-between gap-2">
                <label className="flex min-w-0 items-center gap-2 text-sm">
                  <input type="checkbox" name="contact" value={c.email} className="size-4 shrink-0 accent-blaze" />
                  <span className="min-w-0 truncate">
                    {c.name} <span className="text-muted">{c.email}</span>
                  </span>
                </label>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => {
                    if (window.confirm(`Take ${c.name} off your contacts?`))
                      startTransition(async () => {
                        const r = await forgetContact(c.email);
                        if (r.error) setResult(r);
                      });
                  }}
                  className="shrink-0 text-xs text-muted underline"
                >
                  Forget
                </button>
              </div>
            ))}
          </fieldset>
        )}

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-semibold">{contacts.length ? "Someone new" : "Who to invite"}</legend>
          {Array.from({ length: rows }, (_, i) => (
            <div key={i} className="flex flex-col gap-2 sm:flex-row">
              <input name="name" placeholder="Name" maxLength={60} autoComplete="off" aria-label="Name" className={field} />
              <input
                name="email"
                type="email"
                placeholder="Email"
                maxLength={254}
                autoComplete="off"
                aria-label="Email"
                className={field}
              />
            </div>
          ))}
          {rows < MAX_ROWS && (
            <button type="button" onClick={() => setRows((n) => n + 1)} className="self-start text-sm font-semibold underline">
              Add another
            </button>
          )}
        </fieldset>

        <label className="flex flex-col gap-1">
          <span className="text-sm font-semibold">A note (optional)</span>
          <textarea name="note" rows={2} maxLength={500} className="rounded-md border border-line bg-card px-3 py-2 text-base" />
        </label>

        <button
          type="submit"
          disabled={pending}
          className="min-h-11 rounded-md bg-blaze px-4 font-semibold text-on-blaze disabled:opacity-60"
        >
          {pending ? "Sending…" : "Send invites"}
        </button>
        <p className="text-xs text-muted">
          Each person gets an email from you via Wolfpack with their own link to answer; replies come to your email.
          Names and emails are saved to your contacts, which only you see.
        </p>
      </form>
      {result?.error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {result.error}
        </p>
      )}
      {result?.notice && (
        <p role="status" className="mt-2 text-sm">
          {result.notice}
        </p>
      )}
    </details>
  );
}
