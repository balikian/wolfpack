"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  CONDITIONS,
  DIFFICULTIES,
  TEXT_MAX,
  reportSections,
  type ReportFormValues,
} from "@/lib/trip-reports";
import type { PhotoView } from "@/lib/photo-types";
import { uploadPhoto, uploadErrorText } from "@/lib/photo-upload";
import { finishReportPhotos, reportPhotoPlace, type CreateResult } from "./actions";
import { StoryField, useStory, type Story } from "./story-field";

type Option = { value: string; label: string };

/** What the story's photos can come from. */
type PhotoChoices = {
  meId: string;
  /** The pack's photo space is full: no new photos. */
  full: boolean;
  /** Photos already there to pick: the event's, or the report's album. */
  existing: PhotoView[];
  /** "the event's photos" or "the album". */
  existingLabel: string;
  /** The report's photos now (editing), any not placed in the story yet going at the end. */
  picked?: string[];
};

const input = "min-h-11 rounded-md border border-line bg-card px-3 text-base font-normal";
const labelCls = "flex flex-col gap-1 text-sm font-semibold";
const chip = (on: boolean) =>
  `inline-flex min-h-11 cursor-pointer items-center rounded-md border px-3 text-sm font-semibold has-focus-visible:outline-2 ${
    on ? "border-ink bg-ink text-paper" : "border-line bg-card"
  }`;

type Props = {
  /** Saves the report and returns its id. */
  action: (prev: { error: string | null }, formData: FormData) => Promise<CreateResult>;
  initial: ReportFormValues;
  /** The event's kind, for an event's report. */
  kind?: string;
  trip: { kinds: Option[]; audiences: Option[] | null; today: string } | null;
  photos: PhotoChoices;
  submitLabel: string;
};

/**
 * Writing or editing a trip report. For an event's report the kind, date
 * and audience come from the event (`trip` is null); a standalone report
 * picks them (`trip`), and who can see it only when it's new.
 *
 * Photos go in the story. Once the report is saved, new ones upload and
 * take their places, then it moves on to the report.
 */
export function ReportForm(props: Props) {
  // Pages are kept as they were left, so after a save the form starts fresh.
  const [round, setRound] = useState(0);
  return <ReportFormInner key={round} {...props} onSaved={() => setRound((r) => r + 1)} />;
}

function ReportFormInner({
  action,
  initial,
  kind: fixedKind,
  trip,
  photos,
  submitLabel,
  onSaved,
}: Props & { onSaved: () => void }) {
  const router = useRouter();
  const [pending, startPosting] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [kind, setKind] = useState(fixedKind ?? initial.kind);
  const [rating, setRating] = useState(initial.rating);
  const [difficulty, setDifficulty] = useState(initial.difficulty);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const story: Story = useStory(initial.body, photos.existing, photos.picked);
  const sections = reportSections(kind);

  // Leaving mid-upload loses the rest; ask first.
  useEffect(() => {
    if (!progress) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [progress]);

  /** Uploads the story's new photos and puts them in place; returns how many didn't make it. */
  async function uploadInto(reportId: string, files: { key: string; file: File }[]): Promise<number> {
    if (files.length === 0) return 0;
    const where = await reportPhotoPlace(reportId);
    const uploaded: Record<string, string> = {};
    if (!("error" in where)) {
      setProgress({ done: 0, total: files.length });
      for (const [i, f] of files.entries()) {
        try {
          uploaded[f.key] = await uploadPhoto(where.place, photos.meId, f.file);
        } catch (err) {
          console.error("photo upload failed", uploadErrorText(err), err);
        }
        setProgress({ done: i + 1, total: files.length });
      }
    }
    // Also clears the places of any that didn't upload.
    const finished = await finishReportPhotos(reportId, uploaded);
    return finished.error ? files.length : files.length - Object.keys(uploaded).length;
  }

  return (
    <form
      // Submitting by hand keeps what was typed if the server sends back an
      // error, and lets the photos upload before moving on.
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        data.set("body", story.stored());
        const files = story.toUpload();
        setError(null);
        startPosting(async () => {
          const result = await action({ error: null }, data);
          if (result.error || !result.reportId) {
            setError(result.error ?? "Couldn't save the report. Try again.");
            return;
          }
          const missed = await uploadInto(result.reportId, files);
          onSaved();
          router.push(`/reports/${result.reportId}${missed ? `?missed=${missed}` : ""}`);
        });
      }}
      className="flex flex-col gap-6"
    >
      {trip && (
        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-2">
            <label className={`${labelCls} min-w-40 flex-1`}>
              Kind of trip
              <select name="kind" value={kind} onChange={(e) => setKind(e.target.value)} className={input}>
                {trip.kinds.map((k) => (
                  <option key={k.value} value={k.value}>
                    {k.label}
                  </option>
                ))}
              </select>
            </label>
            <label className={`${labelCls} min-w-40 flex-1`}>
              Date
              <input
                type="date"
                name="trip_date"
                required
                max={trip.today}
                defaultValue={initial.trip_date}
                className={input}
              />
            </label>
          </div>
          {trip.audiences && (
            <label className={labelCls}>
              Who can see it
              <select name="audience" defaultValue={initial.audience} className={input}>
                {trip.audiences.map((a) => (
                  <option key={a.value} value={a.value}>
                    {a.label}
                  </option>
                ))}
              </select>
              <span className="font-normal text-muted">
                A circle&apos;s reports are seen only by people in that circle. This can&apos;t be changed later.
              </span>
            </label>
          )}
        </section>
      )}

      <section className="flex flex-col gap-3">
        <label className={labelCls}>
          Title
          <input
            name="title"
            required
            maxLength={TEXT_MAX.title}
            defaultValue={initial.title}
            placeholder="Mud, sun and one lost boot"
            className={input}
          />
        </label>
        <label className={labelCls}>
          Where
          <input
            name="place_name"
            maxLength={TEXT_MAX.place_name}
            defaultValue={initial.place_name}
            placeholder="Trail, lake or campground"
            className={input}
          />
        </label>
      </section>

      <fieldset className="flex flex-col gap-2">
        <legend className="label mb-2">How was it?</legend>
        <div className="flex flex-wrap gap-1.5">
          {[1, 2, 3, 4, 5].map((n) => (
            <label key={n} className={chip(rating === String(n))} title={`${n} of 5`}>
              <input
                type="radio"
                name="rating"
                value={n}
                checked={rating === String(n)}
                onChange={() => setRating(String(n))}
                className="sr-only"
              />
              <span aria-hidden className="text-lg leading-none text-gold">
                {"★".repeat(n)}
              </span>
              <span className="sr-only">{n} stars</span>
            </label>
          ))}
          <label className={chip(rating === "")}>
            <input
              type="radio"
              name="rating"
              value=""
              checked={rating === ""}
              onChange={() => setRating("")}
              className="sr-only"
            />
            No rating
          </label>
        </div>
      </fieldset>

      <StoryField
        story={story}
        existing={photos.existing}
        existingLabel={photos.existingLabel}
        canAddNew
        full={photos.full}
        disabled={pending}
      />

      {sections.stats && (
        <section className="flex flex-col gap-3">
          <h2 className="label">Stats</h2>
          <div className="flex flex-wrap gap-2">
            <label className={`${labelCls} w-28`}>
              Miles
              <input name="miles" inputMode="decimal" defaultValue={initial.miles} placeholder="8.4" className={input} />
            </label>
            <label className={`${labelCls} w-32`}>
              Gain (ft)
              <input name="gain_ft" inputMode="numeric" defaultValue={initial.gain_ft} placeholder="2300" className={input} />
            </label>
            <div className="flex flex-col gap-1">
              <span className="text-sm font-semibold">Time</span>
              <div className="flex items-center gap-1.5">
                <input
                  name="hours"
                  inputMode="numeric"
                  aria-label="Hours"
                  defaultValue={initial.hours}
                  placeholder="5"
                  className={`${input} w-16`}
                />
                <span className="text-sm text-muted">h</span>
                <input
                  name="minutes"
                  inputMode="numeric"
                  aria-label="Minutes"
                  defaultValue={initial.minutes}
                  placeholder="30"
                  className={`${input} w-16`}
                />
                <span className="text-sm text-muted">min</span>
              </div>
            </div>
          </div>
          <fieldset className="flex flex-col gap-1">
            <legend className="mb-1 text-sm font-semibold">How hard</legend>
            <div className="flex flex-wrap gap-1.5">
              {DIFFICULTIES.map((d, i) => (
                <label key={d} className={chip(difficulty === String(i + 1))}>
                  <input
                    type="radio"
                    name="difficulty"
                    value={i + 1}
                    checked={difficulty === String(i + 1)}
                    onChange={() => setDifficulty(String(i + 1))}
                    className="sr-only"
                  />
                  {d}
                </label>
              ))}
              {difficulty !== "" && (
                <button
                  type="button"
                  onClick={() => setDifficulty("")}
                  className="min-h-11 px-2 text-sm font-semibold underline"
                >
                  Clear
                </button>
              )}
            </div>
          </fieldset>
        </section>
      )}

      {sections.conditions && (
        <section className="flex flex-col gap-3">
          <div className="flex flex-col gap-0.5">
            <h2 className="label">Conditions</h2>
            <p className="text-sm text-muted">For the next group. Skip what doesn&apos;t apply.</p>
          </div>
          {CONDITIONS.map((c) => (
            <label key={c.key} className={labelCls}>
              {c.label}
              <input
                name={c.key}
                maxLength={TEXT_MAX.condition}
                defaultValue={initial.conditions[c.key]}
                placeholder={c.placeholder}
                className={input}
              />
            </label>
          ))}
        </section>
      )}

      {sections.haul && (
        <label className={labelCls}>
          <span className="label">{sections.haul}</span>
          <textarea
            name="haul"
            rows={3}
            maxLength={TEXT_MAX.haul}
            defaultValue={initial.haul}
            placeholder={kind === "mushrooms" ? "2 lb of chanterelles, a few hedgehogs" : "3 rainbows, biggest about 16 in"}
            className={`${input} py-2`}
          />
        </label>
      )}

      {error && (
        <p className="text-sm text-danger" role="alert">
          {error}
        </p>
      )}
      <div className="flex flex-col gap-1">
        <button
          type="submit"
          disabled={pending}
          className="min-h-11 self-start rounded-md bg-blaze px-6 font-semibold text-on-blaze disabled:opacity-60"
        >
          {progress
            ? `Adding photo ${Math.min(progress.done + 1, progress.total)} of ${progress.total}…`
            : pending
              ? "Saving…"
              : submitLabel}
        </button>
        {progress && <p className="text-xs text-muted">Keep this page open until it&apos;s done.</p>}
      </div>
    </form>
  );
}
