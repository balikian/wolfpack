import { Suspense } from "react";
import Image from "next/image";
import Link from "next/link";
import { ProfileLink, TabBar, TabBarView, TopNav, TopNavView } from "@/components/app-nav";
import { UnreadOnNavigate, UnreadProvider } from "@/components/unread";
import { createClient } from "@/lib/supabase/server";
import { getCurrentMember } from "@/lib/members";
import { avatarUrl } from "@/lib/avatars";
import { CookieWarning } from "@/components/cookie-warning";

// The frame around every signed-in page: the green top bar with the logo
// (and, on desktop, the main links), and on phones a tab bar at the bottom.
// Sign-in, invite and no-access pages sit outside this folder, so they get
// none of it. Unread dots are worked out in the browser (see unread.tsx), so
// the bars and the page share one up-to-date copy.

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <UnreadProvider>
      <Suspense fallback={null}>
        <UnreadOnNavigate />
      </Suspense>
      <header className="sticky top-0 z-[1100] bg-forest bg-[image:var(--topo-bar)] text-on-forest">
        <div className="mx-auto flex min-h-[58px] w-full max-w-5xl items-center gap-4 px-4 py-2">
          <Link href="/" className="flex min-w-0 flex-1 items-center gap-2.5 md:flex-none">
            <Image
              src="/brand/wolfpack-mark-128.png"
              alt=""
              width={44}
              height={44}
              priority
              className="size-11 shrink-0 rounded-full border-2 border-on-forest"
            />
            <span className="flex min-w-0 flex-col">
              <span className="display text-[30px] leading-[0.9] font-black tracking-[0.06em]">Wolfpack</span>
              {/* Holds its line while the count loads, so nothing jumps. */}
              <span className="mt-0.5 block min-h-[15px] text-[11px] tracking-[0.14em] uppercase opacity-75">
                <Suspense fallback={null}>
                  <PackCount />
                </Suspense>
              </span>
            </span>
          </Link>
          <div className="hidden flex-1 md:block" />
          {/* Which link is current depends on the URL, known only per request. */}
          <Suspense fallback={<TopNavView path="" />}>
            <TopNav />
          </Suspense>
          {/* Your photo, linking to your profile. Holds its space while it loads. */}
          <Suspense fallback={<span aria-hidden className="size-10 shrink-0" />}>
            <MyPhotoLink />
          </Suspense>
        </div>
      </header>
      <div className="flex flex-1 flex-col pb-[calc(4.5rem+env(safe-area-inset-bottom))] md:pb-0">
        {/* Shows only when the browser threw away the sign-in cookie. */}
        <CookieWarning signedIn />
        {children}
      </div>
      <Suspense fallback={<TabBarView path="" />}>
        <TabBar />
      </Suspense>
    </UnreadProvider>
  );
}

/** "24 in the pack": active members. Row-level security shows the directory only to members. */
async function PackCount() {
  const supabase = await createClient();
  const { count, error } = await supabase
    .from("members")
    .select("id", { count: "exact", head: true })
    .eq("status", "active");
  if (error || !count) return null;
  return <>{count} in the pack</>;
}

/** The signed-in person's photo (or initials) in the top bar. */
async function MyPhotoLink() {
  const { member } = await getCurrentMember();
  if (!member) return null;
  return <ProfileLink name={member.display_name} url={avatarUrl(member.avatar_path)} />;
}
