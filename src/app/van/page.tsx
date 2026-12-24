import type { Metadata, Viewport } from "next";
import { VanApp } from "@/components/van/VanApp";

export const metadata: Metadata = { title: "Van delivery" };

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#0F1818" };

/**
 * The same empty page for every driver: it holds no farm data, so it can be kept on the phone and
 * opened without a signal. The day comes from /api/van/sync, which needs the driver's own sign in.
 */
export const dynamic = "force-static";

export default function VanPage() {
  return <VanApp />;
}
