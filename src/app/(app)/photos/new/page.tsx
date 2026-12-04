import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { requireMember } from "@/lib/members";
import { myCircles } from "../../events/data";
import { audienceOptions } from "../../events/form-options";
import { AlbumForm } from "../album-form";
import { createAlbum } from "../actions";

export const metadata: Metadata = { title: "New album" };

export default function NewAlbumPage() {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-6 px-4 py-6">
      <nav>
        <Link href="/photos" className="text-sm font-semibold underline">
          ‹ All photos
        </Link>
      </nav>
      <header className="flex flex-col gap-1">
        <h1 className="display text-4xl">New album</h1>
        <p className="text-sm text-muted">
          For photos that aren&apos;t from one event. Every event already has an album of its own.
        </p>
      </header>
      <Suspense fallback={<p>Loading…</p>}>
        <NewAlbumForm />
      </Suspense>
    </main>
  );
}

async function NewAlbumForm() {
  const me = await requireMember();
  const circles = await myCircles(me.id);
  return <AlbumForm action={createAlbum} audiences={audienceOptions(circles)} submitLabel="Make album" />;
}
