import { ActionButton } from "@/components/action-button";
import { Avatar } from "@/components/avatar";
import type { ChatPerson } from "@/lib/chat-types";
import type { BringItem } from "@/lib/event-extras";
import { addBringItem, claimBringItem, deleteBringItem } from "../extras-actions";
import { AddItemForm } from "./add-item-form";

/**
 * What to bring: anyone adds things, and anyone claims one that's not
 * taken. Whoever added an item, the event's maker or an admin can remove
 * it. Once the event is over it's a record only.
 */
export function BringList({
  eventId,
  items,
  people,
  guestNames,
  meId,
  canEditEvent,
  isOver,
}: {
  eventId: string;
  items: BringItem[];
  people: Record<string, ChatPerson>;
  /** Guests' names by id, for items guests added or are bringing. */
  guestNames: Map<string, string>;
  meId: string;
  /** The event's maker or an admin. */
  canEditEvent: boolean;
  isOver: boolean;
}) {
  if (isOver && items.length === 0) return null;

  return (
    <section id="bring" className="flex scroll-mt-20 flex-col gap-3">
      <h2 className="label">Bring list</h2>
      {items.length === 0 ? (
        <p className="text-muted">Nothing yet. Add what the group needs, or what you&apos;re bringing.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line rounded-md border border-line bg-card">
          {items.map((item) => {
            const who = item.claimed_by ? people[item.claimed_by] : null;
            const mine = item.claimed_by === meId;
            const canDelete = !isOver && (item.added_by === meId || canEditEvent);
            return (
              <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                <div className="flex min-w-0 flex-col gap-1">
                  <span className="font-semibold break-words">{item.name}</span>
                  {item.claimed_by_guest ? (
                    <span className="text-sm">{guestNames.get(item.claimed_by_guest) ?? "A guest"} (guest) is bringing it</span>
                  ) : item.claimed_by ? (
                    <span className="flex items-center gap-1.5 text-sm">
                      <Avatar name={who?.realName ?? "?"} url={who?.avatar ?? null} size={20} />
                      {mine ? "You're bringing it" : `${who?.name ?? "Someone"} is bringing it`}
                    </span>
                  ) : (
                    <span className="text-sm text-muted">Nobody yet</span>
                  )}
                </div>
                {!isOver && (
                  <div className="flex flex-wrap items-start gap-2">
                    {!item.claimed_by && !item.claimed_by_guest && (
                      <ActionButton
                        action={claimBringItem.bind(null, item.id, true)}
                        label="I'll bring it"
                        pendingLabel="Saving…"
                      />
                    )}
                    {mine && (
                      <ActionButton
                        action={claimBringItem.bind(null, item.id, false)}
                        label="Not any more"
                        pendingLabel="Saving…"
                      />
                    )}
                    {canDelete && (
                      <ActionButton
                        action={deleteBringItem.bind(null, item.id)}
                        label="Remove"
                        pendingLabel="Removing…"
                        variant="danger"
                        confirmText={`Take "${item.name}" off the list?`}
                      />
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {!isOver && <AddItemForm action={addBringItem.bind(null, eventId)} />}
    </section>
  );
}
