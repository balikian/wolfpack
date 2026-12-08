import { Suspense } from "react";
import type { Metadata } from "next";
import { CodeForm } from "./code-form";
import { BadgeScreen } from "@/components/badge-screen";
import { CookieWarning } from "@/components/cookie-warning";

export const metadata: Metadata = { title: "Enter your code" };

export default function CodePage() {
  return (
    <BadgeScreen title="Enter your sign-in code">
      <CookieWarning />
      <Suspense>
        <CodeForm />
      </Suspense>
    </BadgeScreen>
  );
}
