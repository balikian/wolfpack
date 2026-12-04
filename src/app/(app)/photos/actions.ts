"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { requireMember } from "@/lib/members";
import { createClient } from "@/lib/supabase/server";
import { isUuid } from "@/lib/circles";
import { emptyPhotoTrashLater } from "@/lib/photos";
import { ALBUM_TITLE_MAX } from "@/lib/photo-types";

// Every write runs as the signed-in person, so row-level security decides:
// albums go to Everyone or a circle you're in; the maker or an admin renames
// or deletes an album; whoever added a photo, or an admin, deletes it.
// Photos themselves are added from the browser (see photo-uploader.tsx),
// since the files upload straight to storage.

export type FormResult = { error: string | null };

function title(formData: FormData): string | null {
  const value = String(formData.get("title") ?? "").trim();
  return value.length >= 1 && value.length <= ALBUM_TITLE_MAX ? value : null;
}

export async function createAlbum(_prev: FormResult, formData: FormData): Promise<FormResult> {
  const me = await requireMember();
  const name = title(formData);
  if (!name) return { error: `Give the album a name (up to ${ALBUM_TITLE_MAX} characters).` };
  const audience = String(formData.get("audience") ?? "everyone");
  if (audience !== "everyone" && !isUuid(audience)) return { error: "Pick who can see it." };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("albums")
    .insert({ title: name, circle_id: audience === "everyone" ? null : audience, created_by: me.id })
    .select("id")
    .single<{ id: string }>();
  if (error) {
    console.error("createAlbum failed", error);
    return {
      error:
        error.code === "42501"
          ? "You can't make an album for that circle. Pick Everyone or a circle you're in."
          : "Couldn't make the album. Try again.",
    };
  }
  redirect(`/photos/${data.id}`);
}

export async function renameAlbum(albumId: string, _prev: FormResult, formData: FormData): Promise<FormResult> {
  await requireMember();
  if (!isUuid(albumId)) return { error: "That album doesn't exist." };
  const name = title(formData);
  if (!name) return { error: `Give the album a name (up to ${ALBUM_TITLE_MAX} characters).` };

  const supabase = await createClient();
  const { data, error } = await supabase.from("albums").update({ title: name }).eq("id", albumId).select("id");
  if (error) {
    console.error("renameAlbum failed", error);
    return { error: "Couldn't rename the album." };
  }
  if (!data?.length) return { error: "Only the person who made this album or an admin can rename it." };
  refresh();
  return { error: null };
}

export async function deleteAlbum(albumId: string): Promise<FormResult> {
  await requireMember();
  if (!isUuid(albumId)) return { error: "That album doesn't exist." };

  const supabase = await createClient();
  const { data, error } = await supabase.from("albums").delete().eq("id", albumId).select("id");
  if (error || !data?.length) return { error: "Couldn't delete the album." };
  emptyPhotoTrashLater();
  redirect("/photos");
}

export async function deletePhoto(photoId: string): Promise<FormResult> {
  await requireMember();
  if (!isUuid(photoId)) return { error: "That photo doesn't exist." };

  const supabase = await createClient();
  const { data, error } = await supabase.from("photos").delete().eq("id", photoId).select("id");
  if (error || !data?.length) return { error: "Couldn't delete the photo." };
  emptyPhotoTrashLater();
  refresh();
  return { error: null };
}
