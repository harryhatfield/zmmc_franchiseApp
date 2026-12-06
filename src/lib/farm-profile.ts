/**
 * Farm details the owner must fill in on first sign in (ZMMC creates the farm
 * with just a name and the owner's email). Contact email defaults to the owner's.
 */
export const FARM_PROFILE_REQUIRED = {
  contactName: "Contact name",
  contactPhone: "Phone number",
  contactEmail: "Contact email",
  addressLine1: "Address",
  town: "Town",
  postcode: "Postcode",
} as const;

export type FarmProfileField = keyof typeof FARM_PROFILE_REQUIRED;
type ProfileLike = { [K in FarmProfileField]: string | null };

/** Labels of the required details still missing. */
export function missingFarmProfile(farm: ProfileLike): string[] {
  return (Object.keys(FARM_PROFILE_REQUIRED) as FarmProfileField[])
    .filter((k) => !farm[k]?.trim())
    .map((k) => FARM_PROFILE_REQUIRED[k]);
}

export function isFarmProfileComplete(farm: ProfileLike): boolean {
  return missingFarmProfile(farm).length === 0;
}

/** UK postcode, loosely: letters and digits with an optional space ("RG17 0AB"). */
export function normalisePostcode(value: string): string | null {
  const compact = value.toUpperCase().replace(/\s+/g, "");
  if (!/^[A-Z]{1,2}[0-9][A-Z0-9]?[0-9][A-Z]{2}$/.test(compact)) return null;
  return `${compact.slice(0, -3)} ${compact.slice(-3)}`;
}

export const FARM_STATUS_LABELS = {
  onboarding: "Onboarding",
  active: "Active",
  paused: "Paused",
  left: "Left the network",
} as const;
