import Image from "next/image";

/**
 * The frame for pages guests see (share links and guests' own links): the
 * green bar with the logo, without the members' links.
 */
export function GuestShell({ children }: { children: React.ReactNode }) {
  return (
    <>
      <header className="bg-forest bg-[image:var(--topo-bar)] text-on-forest">
        <div className="mx-auto flex min-h-[58px] w-full max-w-xl items-center gap-2.5 px-4 py-2">
          <Image
            src="/brand/wolfpack-mark-128.png"
            alt=""
            width={44}
            height={44}
            priority
            className="size-11 shrink-0 rounded-full border-2 border-on-forest"
          />
          <span className="display text-[30px] leading-[0.9] font-black tracking-[0.06em]">Wolfpack</span>
        </div>
      </header>
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-6 px-4 py-6">{children}</main>
    </>
  );
}
