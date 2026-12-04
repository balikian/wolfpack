import { Suspense } from "react";
import type { Metadata, Viewport } from "next";
import { Big_Shoulders, Caveat, Work_Sans, Zilla_Slab } from "next/font/google";
import { OfflineSync } from "@/components/offline-sync";
import { THEME_SCRIPT } from "@/lib/look";
import { INSTALL_SCRIPT } from "@/lib/install";
import "./globals.css";

// Fonts from the phone mockup, served from this site (next/font downloads
// them at build time, so pages never call Google).
const bigShoulders = Big_Shoulders({
  variable: "--font-big-shoulders",
  subsets: ["latin"],
  axes: ["opsz"],
  // Next has no fallback measurements for this font; skip the adjustment.
  adjustFontFallback: false,
});
const workSans = Work_Sans({ variable: "--font-work-sans", subsets: ["latin"] });
const caveat = Caveat({ variable: "--font-caveat", subsets: ["latin"] });
// The Alpine look's display face.
const zillaSlab = Zilla_Slab({ variable: "--font-zilla-slab", subsets: ["latin"], weight: ["600", "700"] });

// No description or Open Graph tags: link previews should show non-members
// nothing useful, and search engines are told to stay out.
export const metadata: Metadata = {
  title: { default: "Wolfpack", template: "%s · Wolfpack" },
  robots: { index: false, follow: false },
  // Adding the site to a phone home screen (see manifest.ts).
  // The tab and home screen icons are files next to this one (favicon.ico,
  // icon.png, apple-icon.png). Don't add an `icons` entry here: it replaces
  // the tags Next writes for those files, and the tab loses its icon.
  appleWebApp: { capable: true, title: "Wolfpack", statusBarStyle: "default" },
  // Read by the service worker to tell which deploy a kept page came from.
  other: { "wp-build": process.env.WP_BUILD ?? "local" },
};

// The phone's status bar matches the green top bar.
export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#1e3a2b" },
    { media: "(prefers-color-scheme: dark)", color: "#1c1714" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      // The look script below may set data-look before React loads.
      suppressHydrationWarning
      className={`${bigShoulders.variable} ${workSans.variable} ${caveat.variable} ${zillaSlab.variable} h-full antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: INSTALL_SCRIPT }} />
      </head>
      <body className="flex min-h-full flex-col">
        {children}
        <Suspense fallback={null}>
          <OfflineSync />
        </Suspense>
      </body>
    </html>
  );
}
