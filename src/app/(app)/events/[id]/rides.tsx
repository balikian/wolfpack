import { ActionButton } from "@/components/action-button";
import { Avatar } from "@/components/avatar";
import type { ChatPerson } from "@/lib/chat-types";
import type { Car } from "@/lib/event-extras";
import { formatDay, formatTime, isoToLocalInput } from "@/lib/time";
import {
  askForRide,
  cancelCar,
  giveUpSeat,
  offerCar,
  removeRider,
  stopAskingForRide,
  takeSeat,
  updateCar,
} from "../extras-actions";
import { CarForm } from "./car-form";

/**
 * An event's carpools: each car with its driver, seats and riders, then
 * who still needs a ride. Once the event is over it's a record only.
 */
export function Rides({
  eventId,
  cars,
  needRide,
  people,
  meId,
  isAdmin,
  isOver,
  now,
}: {
  eventId: string;
  cars: Car[];
  needRide: string[];
  people: Record<string, ChatPerson>;
  meId: string;
  isAdmin: boolean;
  isOver: boolean;
  now: Date;
}) {
  const myCar = cars.find((c) => c.driver_id === meId || c.riders.includes(meId));
  const asking = needRide.includes(meId);
  const nameOf = (id: string) => people[id]?.name ?? "Someone";

  if (isOver && cars.length === 0) return null;

  return (
    <section id="rides" className="flex scroll-mt-20 flex-col gap-3">
      <h2 className="label">Rides</h2>
      {cars.length === 0 ? (
        <p className="text-muted">No cars yet. Driving? Offer your seats.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {cars.map((car) => {
            const driving = car.driver_id === meId;
            const riding = car.riders.includes(meId);
            const left = car.seats - car.riders.length;
            const canManage = !isOver && (driving || isAdmin);
            const driver = people[car.driver_id];
            return (
              <li key={car.id} className="flex flex-col gap-2 rounded-md border border-line bg-card p-3">
                <div className="flex items-center gap-3">
                  <Avatar name={driver?.realName ?? "?"} url={driver?.avatar ?? null} size={40} />
                  <div className="flex min-w-0 flex-col">
                    <span className="font-semibold">
                      {nameOf(car.driver_id)}
                      {driving && <span className="font-normal text-muted"> (you)</span>}
                    </span>
                    <span className={`text-sm ${left === 0 ? "font-semibold" : "text-muted"}`}>
                      {left === 0 ? "Full" : `${left} of ${car.seats} seat${car.seats === 1 ? "" : "s"} open`}
                    </span>
                  </div>
                </div>
                {(car.leaving_from || car.leaving_at) && (
                  <p className="text-sm">
                    Leaving
                    {car.leaving_from && <> from <strong>{car.leaving_from}</strong></>}
                    {car.leaving_at && (
                      <>
                        {" "}
                        at <strong>{formatTime(car.leaving_at)}</strong>, {formatDay(car.leaving_at, now)}
                      </>
                    )}
                  </p>
                )}
                {car.note && <p className="text-sm whitespace-pre-wrap">{car.note}</p>}
                {car.riders.length > 0 && (
                  <ul className="flex flex-col gap-1.5">
                    {car.riders.map((id) => (
                      <li key={id} className="flex items-center justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-2">
                          <Avatar name={people[id]?.realName ?? "?"} url={people[id]?.avatar ?? null} size={28} />
                          <span className="text-sm">
                            {nameOf(id)}
                            {id === meId && <span className="text-muted"> (you)</span>}
                          </span>
                        </span>
                        {canManage && id !== meId && (
                          <ActionButton
                            action={removeRider.bind(null, eventId, car.id, car.driver_id, id)}
                            label="Remove"
                            pendingLabel="Removing…"
                            confirmText={`Take ${nameOf(id)} out of ${driving ? "your" : `${nameOf(car.driver_id)}'s`} car? They'll go on the need-a-ride list.`}
                          />
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                {!isOver && (
                  <div className="flex flex-wrap items-start gap-2">
                    {!myCar && left > 0 && (
                      <ActionButton action={takeSeat.bind(null, eventId, car.id)} label="Take a seat" pendingLabel="Saving…" />
                    )}
                    {riding && (
                      <ActionButton
                        action={giveUpSeat.bind(null, car.id)}
                        label="Give up my seat"
                        pendingLabel="Saving…"
                        confirmText={`Give up your seat in ${nameOf(car.driver_id)}'s car?`}
                      />
                    )}
                    {driving && (
                      <CarForm
                        action={updateCar.bind(null, car.id)}
                        initial={{
                          seats: car.seats,
                          leavingFrom: car.leaving_from ?? "",
                          leavingAt: isoToLocalInput(car.leaving_at),
                          note: car.note ?? "",
                        }}
                        openLabel="Edit"
                        saveLabel="Save"
                      />
                    )}
                    {canManage && (
                      <ActionButton
                        action={cancelCar.bind(null, eventId, car.id, car.driver_id)}
                        label={driving ? "Not driving any more" : "Call it off"}
                        pendingLabel="Saving…"
                        variant="danger"
                        confirmText={
                          car.riders.length
                            ? `Call off ${driving ? "your" : `${nameOf(car.driver_id)}'s`} car? Its riders go on the need-a-ride list and get told.`
                            : `Call off ${driving ? "your" : `${nameOf(car.driver_id)}'s`} car?`
                        }
                      />
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {(needRide.length > 0 || (!isOver && !myCar)) && (
        <div className="flex flex-col gap-2">
          <p className="font-semibold">
            Need a ride ({needRide.length})
            {needRide.length === 0 && <span className="font-normal text-muted">: nobody yet</span>}
          </p>
          {needRide.length > 0 && (
            <ul className="flex flex-wrap gap-x-4 gap-y-2">
              {needRide.map((id) => (
                <li key={id} className="flex items-center gap-2">
                  <Avatar name={people[id]?.realName ?? "?"} url={people[id]?.avatar ?? null} size={28} />
                  <span className="text-sm">
                    {nameOf(id)}
                    {id === meId && <span className="text-muted"> (you)</span>}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {!isOver && !myCar && (
        <div className="flex flex-wrap items-start gap-2">
          {asking ? (
            <ActionButton action={stopAskingForRide.bind(null, eventId)} label="Take me off the list" pendingLabel="Saving…" />
          ) : (
            <ActionButton action={askForRide.bind(null, eventId)} label="I need a ride" pendingLabel="Saving…" />
          )}
          <CarForm action={offerCar.bind(null, eventId)} openLabel="Offer my car" saveLabel="Offer my car" />
        </div>
      )}
    </section>
  );
}
