import Image from "next/image";

/**
 * The full Wolfpack badge on a night-sky background, for pages people see
 * before they're in: sign-in, invites, no access. The badge already says
 * WOLFPACK, so the page title is for screen readers only.
 */
export function BadgeScreen({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-5 bg-[#2b313a] px-6 py-8 text-center text-[#f1ecd9]">
      <h1 className="sr-only">{title}</h1>
      <Image
        src="/brand/wolfpack-logo-full.png"
        alt="Wolfpack: a wolf in front of a full moon"
        width={720}
        height={928}
        priority
        sizes="240px"
        className="h-auto w-[min(240px,70%)]"
      />
      {children}
    </main>
  );
}
