import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { requireMember } from "@/lib/members";
import { PackNameGenerator } from "./generator";

export const metadata: Metadata = { title: "Pack name generator" };

export default function PackNamePage() {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-6 px-4 py-6">
      <nav>
        <Link href="/profile" className="text-sm font-semibold underline">
          ‹ Your profile
        </Link>
      </nav>
      <header className="flex flex-col gap-2">
        <h1 className="display text-4xl">Find your pack name</h1>
        <p className="text-muted">
          Tell us a little about yourself outdoors and get a few pack names to choose from.
        </p>
      </header>
      <Suspense fallback={<p>Loading…</p>}>
        <Content />
      </Suspense>
    </main>
  );
}

async function Content() {
  const me = await requireMember();
  return (
    <>
      {me.pack_name && (
        <p className="rounded-lg border border-line bg-card p-3 text-sm">
          You&apos;re <strong>{me.pack_name}</strong> right now. Picking a new name here replaces it.
        </p>
      )}
      <PackNameGenerator realName={me.display_name} current={me.pack_name} />
    </>
  );
}
