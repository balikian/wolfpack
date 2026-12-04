import { Suspense } from "react";
import type { Metadata } from "next";
import { CodeForm } from "./code-form";
import { BadgeScreen } from "@/components/badge-screen";

export const metadata: Metadata = { title: "Enter your code" };

export default function CodePage() {
  return (
    <BadgeScreen title="Enter your sign-in code">
      <Suspense>
        <CodeForm />
      </Suspense>
    </BadgeScreen>
  );
}
