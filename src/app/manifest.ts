import type { MetadataRoute } from "next";

/** Lets farmers add the app to a phone home screen with the ZMMC roundel. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "The Zero Miles Meat Company",
    short_name: "ZMMC",
    description: "The Zero Miles Meat Company franchisee platform",
    start_url: "/",
    display: "standalone",
    background_color: "#0F1818",
    theme_color: "#0F1818",
    icons: [
      { src: "/brand/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon.png", sizes: "512x512", type: "image/png" },
      { src: "/brand/icon-512-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
