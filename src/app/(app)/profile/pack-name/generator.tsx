"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { ANSWER_MAX, PACK_NAME_QUESTIONS } from "@/lib/pack-name-questions";
import type { Suggestion } from "@/lib/pack-name-generator";
import { choosePackName, generatePackNames } from "./actions";

const field = "min-h-11 rounded-md border border-line bg-card px-3 py-2 text-base font-normal";

/** The questions, then name ideas to pick from. */
export function PackNameGenerator({ realName, current }: { realName: string; current: string | null }) {
  const [names, setNames] = useState<Suggestion[]>([]);
  // Everything suggested so far, so "More ideas" doesn't repeat itself.
  const [shown, setShown] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [thinking, startThinking] = useTransition();
  const [saving, startSaving] = useTransition();

  function suggest(form: HTMLFormElement) {
    const data = new FormData(form);
    for (const n of shown) data.append("avoid", n);
    setError(null);
    startThinking(async () => {
      const result = await generatePackNames(data);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setNames(result.names);
      setShown((s) => [...s, ...result.names.map((n) => n.name)]);
    });
  }

  if (chosen) {
    return (
      <section role="status" className="flex flex-col gap-3 rounded-lg border border-line bg-card p-4">
        <p className="label">Welcome to the pack</p>
        <p className="display text-4xl">{chosen}</p>
        <p>
          The pack now sees you as{" "}
          <strong>
            {realName} ({chosen})
          </strong>
          .
        </p>
        <Link href="/profile" className="self-start font-semibold underline">
          Back to your profile
        </Link>
      </section>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          suggest(e.currentTarget);
        }}
        className="flex flex-col gap-4"
      >
        {PACK_NAME_QUESTIONS.map((q) => (
          <label key={q.id} className="flex flex-col gap-1 text-sm font-semibold">
            {q.label}
            <textarea name={q.id} rows={2} maxLength={ANSWER_MAX} placeholder={q.placeholder} className={field} />
          </label>
        ))}
        <p className="text-sm text-muted">
          Answer as many as you like. Your answers go to Claude (Anthropic&apos;s AI) to come up with names, and
          aren&apos;t saved anywhere.
        </p>
        {error && (
          <p className="text-sm text-danger" role="alert">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={thinking}
          className="min-h-11 self-start rounded-md bg-blaze px-5 font-semibold text-on-blaze disabled:opacity-60"
        >
          {thinking ? "Thinking up names…" : names.length ? "More ideas" : "Suggest names"}
        </button>
      </form>

      {names.length > 0 && (
        <section className="flex flex-col gap-3" aria-live="polite">
          <h2 className="label">Pick one</h2>
          <ul className="flex flex-col gap-3">
            {names.map((n) => (
              <li key={n.name} className="flex flex-col gap-2 rounded-lg border border-line bg-card p-4">
                <span className="display text-3xl">{n.name}</span>
                <span className="text-sm text-muted">{n.why}</span>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() =>
                    startSaving(async () => {
                      setError(null);
                      const result = await choosePackName(n.name);
                      if (result.ok) setChosen(result.name);
                      else setError(result.error);
                    })
                  }
                  className="min-h-10 self-start rounded-md border-[1.5px] border-ink px-4 text-sm font-semibold disabled:opacity-60"
                >
                  {current ? `Use this instead of ${current}` : "Use this name"}
                </button>
              </li>
            ))}
          </ul>
          <p className="text-sm text-muted">
            None of these? Press &ldquo;More ideas&rdquo;, change your answers, or type your own on your{" "}
            <Link href="/profile" className="font-semibold underline">
              profile
            </Link>
            .
          </p>
        </section>
      )}
    </div>
  );
}
