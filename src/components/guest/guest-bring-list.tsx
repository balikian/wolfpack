import { ActionButton } from "@/components/action-button";
import type { GuestItem } from "@/lib/guests-server";
import { guestAddItem, guestClaimItem, guestRemoveItem } from "@/app/g/actions";
import { AddItemForm } from "@/app/(app)/events/[id]/add-item-form";

/**
 * The bring list for guests. With a guest's own link they claim items, let
 * go of their claims, add items and remove ones they added; on the share
 * page (no link yet) it's shown read-only, with a nudge to answer first.
 */
export function GuestBringList({
  guestToken,
  items,
  isOver,
}: {
  guestToken: string | null;
  items: GuestItem[];
  isOver: boolean;
}) {
  if (isOver && items.length === 0) return null;
  const canAct = guestToken !== null && !isOver;

  return (
    <section id="bring" className="flex scroll-mt-20 flex-col gap-3">
      <h2 className="label">Bring list</h2>
      {items.length === 0 ? (
        <p className="text-muted">Nothing on it yet.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line rounded-md border border-line bg-card">
          {items.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
              <div className="flex min-w-0 flex-col gap-1">
                <span className="font-semibold break-words">{item.name}</span>
                <span className={`text-sm ${item.bringer ? "" : "text-muted"}`}>
                  {item.mine ? "You're bringing it" : item.bringer ? `${item.bringer} is bringing it` : "Nobody yet"}
                </span>
              </div>
              {canAct && (
                <div className="flex flex-wrap items-start gap-2">
                  {!item.bringer && (
                    <ActionButton
                      action={guestClaimItem.bind(null, guestToken, item.id, true)}
                      label="I'll bring it"
                      pendingLabel="Saving…"
                    />
                  )}
                  {item.mine && (
                    <ActionButton
                      action={guestClaimItem.bind(null, guestToken, item.id, false)}
                      label="Not any more"
                      pendingLabel="Saving…"
                    />
                  )}
                  {item.addedByMe && (
                    <ActionButton
                      action={guestRemoveItem.bind(null, guestToken, item.id)}
                      label="Remove"
                      pendingLabel="Removing…"
                      variant="danger"
                      confirmText={`Take "${item.name}" off the list?`}
                    />
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {canAct && <AddItemForm action={guestAddItem.bind(null, guestToken)} />}
      {guestToken === null && !isOver && (
        <p className="text-sm text-muted">Answer above, then you can sign up to bring something.</p>
      )}
    </section>
  );
}
