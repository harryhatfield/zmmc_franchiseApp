import type { MetadataRoute } from "next";

/** Added to an iPad's home screen from /assist, it opens Slaughter Assist full screen. */
const manifest: MetadataRoute.Manifest = {
  id: "/assist",
  name: "Slaughter Assist",
  short_name: "Slaughter Assist",
  start_url: "/assist",
  scope: "/assist",
  display: "standalone",
  orientation: "landscape",
  background_color: "#0F1818",
  theme_color: "#0F1818",
  icons: [
    { src: "/brand/icon-192.png", sizes: "192x192", type: "image/png" },
    { src: "/brand/icon-512-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
  ],
};

export const dynamic = "force-static";
export const GET = () => new Response(JSON.stringify(manifest), { headers: { "Content-Type": "application/manifest+json" } });
