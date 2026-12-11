"use client";

import { useEffect, useRef } from "react";
import { ChevronDownIcon } from "@/components/icons";

/**
 * A page section whose heading opens and closes it. Closed unless `open`.
 * With an `id`, a link to #id (from a notification, say) opens it and
 * scrolls to it.
 *
 * Plain: a section heading with an arrow, the content below it.
 * `card`: a rounded card with a title and a one-line `summary` of what's
 * inside; the content opens inside the card (Profile's settings).
 */
export function Fold({
  title,
  summary,
  id,
  open = false,
  card = false,
  children,
}: {
  title: React.ReactNode;
  summary?: React.ReactNode;
  id?: string;
  open?: boolean;
  card?: boolean;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    if (!id) return;
    const openIfTargeted = () => {
      const el = ref.current;
      if (!el || decodeURIComponent(location.hash.slice(1)) !== id) return;
      el.open = true;
      el.scrollIntoView({ block: "start" });
    };
    openIfTargeted();
    window.addEventListener("hashchange", openIfTargeted);
    return () => window.removeEventListener("hashchange", openIfTargeted);
  }, [id]);

  const arrow = <ChevronDownIcon className="size-5 text-muted transition-transform group-open:rotate-180" />;
  const noMarker = "list-none [&::-webkit-details-marker]:hidden";

  if (card) {
    return (
      <details ref={ref} id={id} open={open} className="group scroll-mt-20 rounded-xl border border-line bg-card">
        <summary className={`flex min-h-16 items-center gap-3 px-4 py-3 ${noMarker}`}>
          <div className="flex min-w-0 flex-1 flex-col">
            {/* Headings take the display font; a card title reads like a list item. */}
            <h2 className="font-sans text-base font-semibold">{title}</h2>
            {summary && <span className="truncate text-sm text-muted">{summary}</span>}
          </div>
          {arrow}
        </summary>
        <div className="flex flex-col gap-3 border-t border-line p-4">{children}</div>
      </details>
    );
  }

  return (
    <details ref={ref} id={id} open={open} className="group scroll-mt-20">
      <summary className={`flex min-h-11 items-center justify-between gap-3 ${noMarker}`}>
        <h2 className="label">{title}</h2>
        {arrow}
      </summary>
      <div className="mt-1 flex flex-col gap-3">{children}</div>
    </details>
  );
}
