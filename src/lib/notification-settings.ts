// Each person's email choices (table notification_settings). Shared by the
// Profile form (browser) and the senders (server).

export type NewEventsChoice = "each" | "weekly" | "off";

export type NotificationSettings = {
  new_events: NewEventsChoice;
  event_changes: boolean;
  reminders: boolean;
};

/** What someone gets before they've touched the settings. */
export const DEFAULT_SETTINGS: NotificationSettings = { new_events: "each", event_changes: true, reminders: true };

export const NEW_EVENTS_CHOICES: { value: NewEventsChoice; label: string; hint: string }[] = [
  { value: "each", label: "An email for each one", hint: "As soon as it's posted" },
  { value: "weekly", label: "A weekly roundup", hint: "Monday mornings: what's new and what's coming up" },
  { value: "off", label: "No emails", hint: "You'll see them on the site" },
];

/** Reads the Profile form's email fields. */
export function parseNotificationSettings(formData: FormData): NotificationSettings {
  const v = String(formData.get("new_events") ?? "");
  return {
    new_events: v === "weekly" || v === "off" ? v : "each",
    event_changes: formData.get("event_changes") === "on",
    reminders: formData.get("reminders") === "on",
  };
}
