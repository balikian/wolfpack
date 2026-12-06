import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isLinkToken } from "@/lib/guests";

// One-click unsubscribe (RFC 8058): email apps POST here from the
// List-Unsubscribe header on guests' emails. It stops emails about that one
// event. A plain visit (GET) goes to the page with the choices instead, so
// link scanners that open links can't unsubscribe anyone.

export async function POST(_req: NextRequest, ctx: RouteContext<"/g/[token]/unsubscribe">) {
  const { token } = await ctx.params;
  if (!isLinkToken(token)) return new NextResponse(null, { status: 404 });
  const { error } = await createAdminClient().rpc("guest_unsubscribe", { guest: token, everything: false });
  if (error) {
    if (error.code !== "P0001") console.error("one-click unsubscribe failed", error);
    return new NextResponse(null, { status: error.code === "P0001" ? 404 : 500 });
  }
  return new NextResponse(null, { status: 200 });
}

export async function GET(req: NextRequest, ctx: RouteContext<"/g/[token]/unsubscribe">) {
  const { token } = await ctx.params;
  return NextResponse.redirect(new URL(`/g/${encodeURIComponent(token)}/stop`, req.url));
}
