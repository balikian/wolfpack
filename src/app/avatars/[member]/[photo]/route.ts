import { createClient } from "@/lib/supabase/server";
import { avatarPathFor } from "@/lib/avatars";

// A profile photo, for people in the pack. It's read as the visitor, so
// row-level security decides: only active members, and only a file that's
// someone's current profile photo. The link names the exact file, and a new
// photo gets a new link, so the browser keeps this one for good (privately:
// shared caches mustn't keep it).
export async function GET(_request: Request, ctx: RouteContext<"/avatars/[member]/[photo]">) {
  const { member, photo } = await ctx.params;
  const path = avatarPathFor(member, photo);
  if (!path) return new Response("Not found", { status: 404 });

  const supabase = await createClient();
  const { data, error } = await supabase.storage.from("photos").download(path);
  if (error || !data) return new Response("Not found", { status: 404 });

  return new Response(data, {
    headers: {
      "Content-Type": "image/jpeg",
      "Cache-Control": "private, max-age=31536000, immutable",
    },
  });
}
