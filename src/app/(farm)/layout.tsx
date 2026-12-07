import { redirect } from "next/navigation";
import { AppShell, type NavItem } from "@/components/AppShell";
import { getDb } from "@/db/client";
import { missingFarmProfile } from "@/lib/farm-profile";
import { getFarm } from "@/server/data/farms";
import { NotFoundError } from "@/server/data/errors";
import { emailNewFeeStatements } from "@/server/fee-emails";
import { requireFarmUser } from "@/server/session";
import { exitFarmViewAction } from "../(admin)/actions";

export default async function FarmLayout({ children }: { children: React.ReactNode }) {
  const user = await requireFarmUser();
  const farm = await getFarm(getDb(), user, user.farmId).catch((error) => {
    // A ZMMC user still viewing a farm that no longer exists: back to admin.
    if (user.viewingAsZmmc && error instanceof NotFoundError) redirect("/admin");
    throw error;
  });

  // First sign in: everyone gives their name; the owner also fills in the farm's details.
  if (!user.viewingAsZmmc && (!user.name?.trim() || (user.role === "farm_owner" && missingFarmProfile(farm).length > 0))) {
    redirect("/welcome");
  }

  emailNewFeeStatements();

  const nav: NavItem[] = [
    { href: "/dashboard", label: "Dashboard", short: "Home" },
    { href: "/seasons", label: "Seasons" },
    { href: "/slaughter", label: "Processing" },
    { href: "/orders", label: "Sales" },
    { href: "/tickets", label: "Support" },
    { href: "/settings", label: "Settings" },
  ];
  return (
    <AppShell
      user={user}
      farmName={farm.name}
      nav={nav}
      banner={
        user.viewingAsZmmc ? (
          <div className="bg-gold text-teal">
            <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 px-4 py-2">
              <p className="text-sm font-medium">
                ZMMC view: you are seeing {farm.name}&apos;s farmer portal. Changes are saved under your name.
              </p>
              <form action={exitFarmViewAction}>
                <button type="submit" className="min-h-11 rounded-md bg-teal px-3 text-sm font-semibold text-cream">
                  Back to admin
                </button>
              </form>
            </div>
          </div>
        ) : null
      }
    >
      {children}
    </AppShell>
  );
}
