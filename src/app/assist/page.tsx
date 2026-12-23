import type { Metadata, Viewport } from "next";
import { AssistApp } from "@/components/assist/AssistApp";

export const metadata: Metadata = {
  title: "Slaughter Assist",
  manifest: "/assist/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Slaughter Assist", statusBarStyle: "black" },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, maximumScale: 1, userScalable: false, themeColor: "#0F1818" };

/**
 * The same empty page for every iPad: it holds no farm data, so it can be kept on the iPad and
 * opened without a signal (public/assist-sw.js). Everything shown comes from /api/assist.
 */
export const dynamic = "force-static";

export default function AssistPage() {
  return <AssistApp />;
}
