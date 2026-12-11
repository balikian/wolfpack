// Each person's notification choices (table notification_settings). Shared
// by the Profile forms (browser) and the senders (server).

export type NewEventsChoice = "each" | "weekly" | "off";

export type EmailSettings = {
  new_events: NewEventsChoice;
  event_changes: boolean;
  reminders: boolean;
};

export type PushSettings = {
  push_new_events: boolean;
  push_event_changes: boolean;
  push_reminders: boolean;
  push_chat_circles: boolean;
  push_chat_events: boolean;
  push_chat_everyone: boolean;
  push_carpools: boolean;
  push_rsvps: boolean;
  push_trip_reports: boolean;
  push_report_comments: boolean;
};

export type NotificationSettings = EmailSettings & PushSettings;

export const SETTINGS_COLUMNS =
  "new_events, event_changes, reminders, push_new_events, push_event_changes, push_reminders, push_chat_circles, push_chat_events, push_chat_everyone, push_carpools, push_rsvps, push_trip_reports, push_report_comments";

/** What someone gets before they've touched the settings. */
export const DEFAULT_SETTINGS: NotificationSettings = {
  new_events: "each",
  event_changes: true,
  reminders: true,
  push_new_events: true,
  push_event_changes: true,
  push_reminders: true,
  push_chat_circles: true,
  push_chat_events: true,
  push_chat_everyone: false,
  push_carpools: true,
  push_rsvps: true,
  push_trip_reports: true,
  push_report_comments: true,
};

export const NEW_EVENTS_CHOICES: { value: NewEventsChoice; label: string; hint: string }[] = [
  { value: "each", label: "An email for each one", hint: "As soon as it's posted" },
  { value: "weekly", label: "A weekly roundup", hint: "Monday mornings: what's new and what's coming up" },
  { value: "off", label: "No emails", hint: "You'll see them on the site" },
];

export const PUSH_CHOICES: { name: keyof PushSettings; label: string; hint?: string }[] = [
  { name: "push_new_events", label: "New events" },
  { name: "push_event_changes", label: "Changes and cancellations", hint: "Events you said I'm in or Maybe to" },
  {
    name: "push_rsvps",
    label: "Answers on events you made",
    hint: "Someone says I'm in, Maybe or Can't make it, or changes their answer",
  },
  {
    name: "push_reminders",
    label: "Reminder the morning before",
    hint: "Events you said I'm in to; and the morning after, a nudge to check in if you haven't",
  },
  { name: "push_chat_circles", label: "Chat in your circles" },
  { name: "push_chat_events", label: "Chat in events you're going to" },
  { name: "push_chat_everyone", label: "Pack chat", hint: "The room for everyone; it can get busy" },
  { name: "push_carpools", label: "Carpools", hint: "Someone takes or gives up a seat in your car, or your ride changes" },
  { name: "push_trip_reports", label: "New trip reports" },
  { name: "push_report_comments", label: "Comments on trip reports", hint: "On reports you wrote or commented on" },
];

/** Reads the Profile email form. */
export function parseEmailSettings(formData: FormData): EmailSettings {
  const v = String(formData.get("new_events") ?? "");
  return {
    new_events: v === "weekly" || v === "off" ? v : "each",
    event_changes: formData.get("event_changes") === "on",
    reminders: formData.get("reminders") === "on",
  };
}

/** Reads the Profile push form. */
export function parsePushSettings(formData: FormData): PushSettings {
  const on = (name: keyof PushSettings) => formData.get(name) === "on";
  return {
    push_new_events: on("push_new_events"),
    push_event_changes: on("push_event_changes"),
    push_reminders: on("push_reminders"),
    push_chat_circles: on("push_chat_circles"),
    push_chat_events: on("push_chat_events"),
    push_chat_everyone: on("push_chat_everyone"),
    push_carpools: on("push_carpools"),
    push_rsvps: on("push_rsvps"),
    push_trip_reports: on("push_trip_reports"),
    push_report_comments: on("push_report_comments"),
  };
}
