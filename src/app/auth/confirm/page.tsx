import { Suspense } from "react";
import type { Metadata } from "next";
import { ConfirmForm } from "./confirm-form";
import { BadgeScreen } from "@/components/badge-screen";

export const metadata: Metadata = { title: "Sign in" };

// Where the emailed sign-in link lands. Nothing happens until the button is
// pressed, so link scanners in Outlook, Hotmail and others can't use it up.
export default function ConfirmPage() {
  return (
    <BadgeScreen title="Sign in to Wolfpack">
      <Suspense>
        <ConfirmForm />
      </Suspense>
    </BadgeScreen>
  );
}
