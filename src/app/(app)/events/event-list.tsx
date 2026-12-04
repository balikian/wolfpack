import Link from "next/link";
import { EVENT_KINDS } from "@/lib/events";
import { UnreadDot } from "@/components/unread";
import { formatWhen, stubDate } from "@/lib/time";
import type { EventCard } from "./data";

const STATUS_LABEL = { going: "You're in", maybe: "You're a maybe", no: "You can't go" } as const;

/** Events as ticket stubs: the date on a stub in the kind's blaze color. */
export function EventList({ events, now }: { events: EventCard[]; now: Date }) {
  return (
    <ul className="flex flex-col gap-3">
      {events.map((e) => {
        const kind = EVENT_KINDS[e.kind];
        const date = stubDate(e.starts_at);
        return (
          <li key={e.id}>
            <Link
              href={`/events/${e.id}`}
              className="relative grid grid-cols-[66px_1fr] rounded-lg border border-line bg-card"
              style={{ "--c": kind.color } as React.CSSProperties}
            >
              <UnreadDot place="event" id={e.id} className="absolute -top-1 -right-1 size-3 ring-2 ring-card" />
              <span className="flex flex-col items-center justify-center gap-0.5 rounded-l-[7px] bg-[var(--c)] py-2.5 leading-none text-on-c">
                <small className="text-[11px] font-bold tracking-[0.12em] uppercase opacity-90">{date.weekday}</small>
                <b className="display text-[34px] font-black">{date.day}</b>
                <small className="text-[11px] font-bold tracking-[0.12em] uppercase opacity-90">{date.month}</small>
              </span>
              <span className="flex min-w-0 flex-col gap-1 border-l-2 border-dashed border-line px-3.5 py-3">
                <span className="blaze">
                  {kind.label} · {e.circle ? `${e.circle.emoji ?? "◯"} ${e.circle.name}` : "Whole pack"}
                </span>
                <span className="display truncate text-[23px] leading-none">{e.title}</span>
                <span className="text-[13px] text-muted">
                  {formatWhen(e.starts_at, e.ends_at, now)} ·{" "}
                  <b className="text-ink tabular-nums">{e.goingCount}</b> going
                  {e.myStatus && ` · ${STATUS_LABEL[e.myStatus]}`}
                </span>
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
