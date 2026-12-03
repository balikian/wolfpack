import { Suspense } from "react";
import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { OfflineSync } from "@/components/offline-sync";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// No description or Open Graph tags: link previews should show non-members
// nothing useful, and search engines are told to stay out.
export const metadata: Metadata = {
  title: { default: "Wolfpack", template: "%s · Wolfpack" },
  robots: { index: false, follow: false },
  // Adding the site to a phone home screen (see manifest.ts).
  appleWebApp: { capable: true, title: "Wolfpack", statusBarStyle: "default" },
  icons: { apple: "/icons/apple-touch-icon.png" },
  // Read by the service worker to tell which deploy a kept page came from.
  other: { "wp-build": process.env.WP_BUILD ?? "local" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#eef0e5" },
    { media: "(prefers-color-scheme: dark)", color: "#2e2823" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        {children}
        <Suspense fallback={null}>
          <OfflineSync />
        </Suspense>
      </body>
    </html>
  );
}
