import type { MetadataRoute } from "next";

// Lets people add Wolfpack to their phone's home screen, where it opens like
// an app. The icon is the head close-up from the final logo (public/brand/).
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Wolfpack",
    short_name: "Wolfpack",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#eef0e5",
    theme_color: "#1e3a2b",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
