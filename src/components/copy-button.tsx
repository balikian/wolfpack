"use client";

import { useState } from "react";
import { CopyIcon } from "./icons";

/** Copies `text` to the clipboard and says so for a moment. */
export function CopyButton({ text, label, done = "Copied", className = "" }: {
  text: string;
  label: string;
  done?: string;
  className?: string;
}) {
  const [copied, setCopied] = useState<boolean | null>(null);

  return (
    <button
      type="button"
      onClick={() => {
        navigator.clipboard
          ?.writeText(text)
          .then(() => setCopied(true), () => setCopied(false))
          .finally(() => setTimeout(() => setCopied(null), 2500));
      }}
      className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-md border-[1.5px] border-ink px-4 font-semibold ${className}`}
    >
      <CopyIcon />
      <span aria-live="polite">{copied === true ? done : copied === false ? text : label}</span>
    </button>
  );
}
