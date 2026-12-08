import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { devSwitcherEnabled } from "@/lib/dev";

// Paths a signed-out visitor may load. Everything else redirects to /login.
// /invite/<token>, /e/<token> and /g/<token> pages check their own token
// before showing anything.
// /api/cron/* is called by Vercel's scheduler with CRON_SECRET.
// /dev/switch is added only when the local account switcher is on.
const PUBLIC_PATHS = [
  "/login",
  "/auth/callback",
  "/auth/confirm",
  "/invite",
  // Event share links and guests' own links (event_sharing migration).
  "/e",
  "/g",
  // The daily email job checks its own secret.
  "/api/cron",
  ...(devSwitcherEnabled ? ["/dev/switch"] : []),
];

export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet, headers) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value),
          );
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options),
          );
          Object.entries(headers).forEach(([key, value]) =>
            response.headers.set(key, value),
          );
        },
      },
    },
  );

  // Refreshes the session if needed and verifies the JWT.
  // Don't put code between createServerClient and this call.
  const { data } = await supabase.auth.getClaims();
  const signedIn = Boolean(data?.claims);

  const { pathname } = request.nextUrl;
  const isPublic = PUBLIC_PATHS.some(
    (p) => pathname === p || pathname.startsWith(`${p}/`),
  );

  // A tap that runs a server action (RSVP, save, etc.) is a POST the page's
  // code reads as data. Redirecting it to the sign-in page breaks the page
  // ("This page couldn't load"). Every action checks who's signed in itself
  // and sends signed-out people to /login properly, so let those through.
  const isServerAction = request.method === "POST" && request.headers.has("next-action");

  if (!signedIn && !isPublic && !isServerAction) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    const redirect = NextResponse.redirect(url);
    response.cookies.getAll().forEach((c) => redirect.cookies.set(c));
    return redirect;
  }

  if (signedIn && (pathname === "/login" || pathname === "/login/code")) {
    const url = request.nextUrl.clone();
    url.pathname = "/";
    url.search = "";
    return NextResponse.redirect(url);
  }

  return response;
}

export const config = {
  matcher: [
    // Everything except Next.js internals, robots.txt, the service worker,
    // the home-screen manifest and static image files.
    "/((?!_next/static|_next/image|favicon.ico|robots.txt|sw\\.js$|manifest\\.webmanifest$|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
