"use client";

import { useCallback, useLayoutEffect, useRef } from "react";

/** How many lines a growing text box shows before it scrolls. Change it here. */
export const GROW_MAX_ROWS = 5;

/**
 * A text box that grows as lines are typed (wrapped lines too), up to
 * `maxRows`, then scrolls. Works controlled (`value`) or not.
 */
export function AutoGrowTextarea({
  maxRows = GROW_MAX_ROWS,
  onInput,
  ...props
}: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { maxRows?: number }) {
  const ref = useRef<HTMLTextAreaElement>(null);

  const fit = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const style = getComputedStyle(el);
    const line = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.5;
    const frame =
      parseFloat(style.paddingTop) +
      parseFloat(style.paddingBottom) +
      parseFloat(style.borderTopWidth) +
      parseFloat(style.borderBottomWidth);
    const max = line * maxRows + frame;
    el.style.height = "auto";
    const wanted = el.scrollHeight + parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth);
    el.style.height = `${Math.min(wanted, max)}px`;
    el.style.overflowY = wanted > max ? "auto" : "hidden";
  }, [maxRows]);

  // Again whenever the text changes from outside (sent, cleared).
  useLayoutEffect(fit, [fit, props.value]);

  return (
    <textarea
      ref={ref}
      rows={1}
      {...props}
      onInput={(e) => {
        fit();
        onInput?.(e);
      }}
    />
  );
}
