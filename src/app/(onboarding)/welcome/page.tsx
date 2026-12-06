import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { FarmProfileFields } from "@/components/FarmProfileFields";
import { ActionForm, Field } from "@/components/forms";
import { getDb } from "@/db/client";
import { missingFarmProfile } from "@/lib/farm-profile";
import { getFarm } from "@/server/data";
import { requireFarmUser } from "@/server/session";
import { completeWelcomeAction } from "../../(farm)/actions";

export const metadata: Metadata = { title: "Welcome" };

/** First sign in: the user's name, and for the owner the farm's contact details and address. */
export default async function WelcomePage() {
  const user = await requireFarmUser();
  if (user.viewingAsZmmc) redirect("/dashboard");
  const farm = await getFarm(getDb(), user, user.farmId);
  const isOwner = user.role === "farm_owner";
  if (user.name?.trim() && (!isOwner || missingFarmProfile(farm).length === 0)) redirect("/dashboard");

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-serif text-3xl font-semibold text-teal">Welcome to the farm portal</h1>
        <p className="mt-2 text-muted">
          {isOwner
            ? `Before you start, tell us who you are and how to reach ${farm.name}. You can change these later in Settings.`
            : `Before you start, tell us your name. You are joining ${farm.name}.`}
        </p>
      </div>
      <ActionForm action={completeWelcomeAction} submitLabel="Save and continue" className="space-y-4">
        <Field label="Your name" name="name" defaultValue={user.name ?? ""} autoComplete="name" required maxLength={120} />
        {isOwner ? (
          <fieldset className="space-y-4 pt-2">
            <legend className="mb-2 font-serif text-xl font-semibold text-teal">{farm.name}</legend>
            <FarmProfileFields farm={farm} defaultEmail={user.email} />
          </fieldset>
        ) : null}
      </ActionForm>
    </div>
  );
}
