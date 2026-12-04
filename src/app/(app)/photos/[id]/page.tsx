import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import type { Metadata } from "next";
import { requireMember } from "@/lib/members";
import { createClient } from "@/lib/supabase/server";
import { isUuid, type Circle } from "@/lib/circles";
import { fullName } from "@/lib/names";
import { loadPhotos, loadPhotoSpace } from "@/lib/photos";
import { ActionButton } from "@/components/action-button";
import { PhotoGrid } from "@/components/photos/photo-grid";
import { PhotoUploader } from "@/components/photos/photo-uploader";
import { AlbumForm } from "../album-form";
import { deleteAlbum, renameAlbum } from "../actions";

export const metadata: Metadata = { title: "Album" };

type Album = { id: string; title: string; circle_id: string | null; created_by: string | null };

export default function AlbumPage({ params }: PageProps<"/photos/[id]">) {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-6 px-4 py-6">
      <nav>
        <Link href="/photos" className="text-sm font-semibold underline">
          ‹ All photos
        </Link>
      </nav>
      <Suspense fallback={<p>Loading…</p>}>
        <AlbumContent params={params} />
      </Suspense>
    </main>
  );
}

async function AlbumContent({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireMember();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  await connection();

  const supabase = await createClient();
  // An album this person can't see comes back empty, the same as one that
  // doesn't exist.
  const { data: album } = await supabase
    .from("albums")
    .select("id, title, circle_id, created_by")
    .eq("id", id)
    .maybeSingle<Album>();
  if (!album) notFound();

  const [photos, space, { data: circle }, { data: maker }] = await Promise.all([
    loadPhotos({ albumId: id }, me),
    loadPhotoSpace(),
    album.circle_id
      ? supabase.from("circles").select("id, name, emoji, kind").eq("id", album.circle_id).maybeSingle<Circle>()
      : Promise.resolve({ data: null }),
    album.created_by
      ? supabase
          .from("members")
          .select("display_name, pack_name")
          .eq("id", album.created_by)
          .maybeSingle<{ display_name: string; pack_name: string | null }>()
      : Promise.resolve({ data: null }),
  ]);
  const canEdit = album.created_by === me.id || me.role === "admin";
  const count = photos.length;

  return (
    <>
      <header className="flex flex-col gap-1">
        <span className="blaze">{circle ? `${circle.emoji ?? "◯"} ${circle.name}` : "Whole pack"}</span>
        <h1 className="display text-5xl break-words">{album.title}</h1>
        <p className="text-sm text-muted">
          {count === 1 ? "1 photo" : `${count} photos`}
          {maker && ` · Album by ${fullName(maker)}`}
        </p>
      </header>

      <PhotoUploader place={{ albumId: id }} meId={me.id} full={space.used >= space.limit} />
      <PhotoGrid photos={photos} emptyText="No photos yet. Add the first ones." />

      <p className="text-xs text-muted">
        {circle ? `Only people in ${circle.name} can see these photos.` : "Everyone in the pack can see these photos."}{" "}
        Photos are resized before they upload, and their location is removed.
      </p>

      {canEdit && (
        <section className="flex flex-col gap-3 border-t border-line pt-4">
          <details>
            <summary className="cursor-pointer text-sm font-semibold">Rename album</summary>
            <div className="mt-3">
              <AlbumForm action={renameAlbum.bind(null, id)} initialTitle={album.title} submitLabel="Save name" />
            </div>
          </details>
          <div className="flex">
            <ActionButton
              action={deleteAlbum.bind(null, id)}
              label="Delete album"
              pendingLabel="Deleting…"
              variant="danger"
              confirmText={`Delete "${album.title}"${count ? ` and its ${count === 1 ? "photo" : `${count} photos`}` : ""}? This can't be undone.`}
            />
          </div>
        </section>
      )}
    </>
  );
}
