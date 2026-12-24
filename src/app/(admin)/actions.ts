"use server";

import { createElement } from "react";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db/client";
import Invite from "@/emails/Invite";
import { sendEmail } from "@/lib/email/send";
import { env } from "@/lib/env";
import { type ActionState, actionError, formObject, zodError } from "@/server/actions";
import { addFarmUser, createFarm, getFarm, recordFeePayment, replaceFeeStatement, saveZmmcDetails, setCostStandards, setFarmStatus, setMortalityAlertBps, setFeeRates, setFsaApproval, updateFarmProfile } from "@/server/data";
import { parsePercent } from "@/lib/fees";
import { COST_CATEGORIES, COST_LABELS, parsePerBird } from "@/lib/pnl";
import { auditLog } from "@/db/schema";
import { FARM_VIEW_COOKIE, requireUser, requireZmmcUser } from "@/server/session";

const email = z.email({ error: "Enter a valid email address." }).max(254);

async function sendInvite(to: string, farmName: string, invitedBy: string | null): Promise<boolean> {
  try {
    await sendEmail({
      to,
      subject: `Your ZMMC farm portal account for ${farmName}`,
      react: createElement(Invite, { farmName, email: to, invitedBy, signInUrl: `${env().NEXT_PUBLIC_APP_URL.replace(/\/$/, "")}/login` }),
    });
    return true;
  } catch (error) {
    console.error(error);
    return false;
  }
}

const createFarmSchema = z.object({
  name: z.string({ error: "Enter the farm name." }).min(2, "Enter the farm name.").max(120),
  territory: z.string().max(120).optional(),
  ownerEmail: email,
  ownerName: z.string().max(120).optional(),
  sendInvite: z.literal("on").optional(),
});

export async function createFarmAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireZmmcUser();
  const parsed = createFarmSchema.safeParse(formObject(formData));
  if (!parsed.success) return zodError(parsed.error);
  let farmId: string;
  let invited = true;
  try {
    const { farm, ownerEmail } = await createFarm(getDb(), user, parsed.data);
    farmId = farm.id;
    if (parsed.data.sendInvite) invited = await sendInvite(ownerEmail, farm.name, user.name);
  } catch (error) {
    return actionError(error);
  }
  revalidatePath("/admin", "layout");
  redirect(`/admin/farms/${farmId}?created=1${invited ? "" : "&invite=failed"}`);
}

const addUserSchema = z.object({
  farmId: z.uuid(),
  email,
  name: z.string().max(120).optional(),
  role: z.enum(["farm_owner", "farm_staff"], { error: "Choose a role." }),
  sendInvite: z.literal("on").optional(),
});

export async function addFarmUserAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireZmmcUser();
  const parsed = addUserSchema.safeParse(formObject(formData));
  if (!parsed.success) return zodError(parsed.error);
  const db = getDb();
  let invited = true;
  try {
    const added = await addFarmUser(db, user, parsed.data);
    if (parsed.data.sendInvite) {
      const farm = await getFarm(db, user, parsed.data.farmId);
      invited = await sendInvite(added.email, farm.name, user.name);
    }
  } catch (error) {
    return actionError(error);
  }
  revalidatePath("/admin", "layout");
  return invited
    ? { ok: `Added ${parsed.data.email}.${parsed.data.sendInvite ? " Invitation sent." : ""}` }
    : { ok: `Added ${parsed.data.email}, but the invitation email failed. They can still sign in at the login page.` };
}

const adminProfileSchema = z.object({
  farmId: z.uuid(),
  contactName: z.string({ error: "Enter the contact name." }).max(120),
  contactPhone: z.string({ error: "Enter a phone number." }).max(40),
  contactEmail: z.string({ error: "Enter a contact email." }).max(254),
  addressLine1: z.string({ error: "Enter the address." }).max(200),
  addressLine2: z.string().max(200).optional(),
  town: z.string({ error: "Enter the town." }).max(120),
  postcode: z.string({ error: "Enter the postcode." }).max(10),
});

export async function updateFarmProfileAdminAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireZmmcUser();
  const parsed = adminProfileSchema.safeParse(formObject(formData));
  if (!parsed.success) return zodError(parsed.error);
  try {
    await updateFarmProfile(getDb(), user, parsed.data);
  } catch (error) {
    return actionError(error);
  }
  revalidatePath("/admin", "layout");
  return { ok: "Farm details saved." };
}

const statusSchema = z.object({ farmId: z.uuid(), status: z.enum(["onboarding", "active", "paused", "archived"]) });

export async function setFarmStatusAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireZmmcUser();
  const parsed = statusSchema.safeParse(formObject(formData));
  if (!parsed.success) return zodError(parsed.error);
  try {
    await setFarmStatus(getDb(), user, parsed.data);
  } catch (error) {
    return actionError(error);
  }
  revalidatePath("/admin", "layout");
  return { ok: "Status saved." };
}

export async function setFsaApprovalAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireZmmcUser();
  const parsed = z.object({ farmId: z.uuid(), approvalNumber: z.string().max(40).optional() }).safeParse(formObject(formData));
  if (!parsed.success) return zodError(parsed.error);
  try {
    const farm = await setFsaApproval(getDb(), user, parsed.data);
    revalidatePath("/admin", "layout");
    return { ok: farm.fsaApprovalNumber ? "Saved. This site can now slaughter other farms' birds." : "Saved. This site can only slaughter its own birds." };
  } catch (error) {
    return actionError(error);
  }
}

const feeRatesSchema = z.object({
  farmId: z.uuid(),
  from: z.string({ error: "Choose the month the new rates start." }).regex(/^\d{4}-\d{2}$/, "Choose the month the new rates start."),
  feeModel: z.enum(["msf", "set_fee"], { error: "Choose how the farm pays." }),
  msf: z.string().optional(),
  levy: z.string().optional(),
  note: z.string().max(500, "Keep the note to 500 characters.").optional(),
});

/** Change a farm's fee rates from a month (zmmc_admin; checked again in the data layer). */
export async function setFeeRatesAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireZmmcUser();
  const parsed = feeRatesSchema.safeParse(formObject(formData));
  if (!parsed.success) return zodError(parsed.error);
  const { farmId, from, feeModel, note } = parsed.data;
  const msf = parsePercent(parsed.data.msf ?? (feeModel === "set_fee" ? "0" : ""));
  const levy = parsePercent(parsed.data.levy ?? (feeModel === "set_fee" ? "0" : ""));
  if (typeof msf === "object") return { error: `Management Service Fee: ${msf.error}` };
  if (typeof levy === "object") return { error: `Marketing Levy: ${levy.error}` };
  try {
    await setFeeRates(getDb(), user, { farmId, from, feeModel, msfRateBps: msf, marketingLevyBps: levy, note });
  } catch (error) {
    return actionError(error);
  }
  revalidatePath("/admin", "layout");
  return { ok: "Fee rates saved." };
}

const feePaymentSchema = z.object({
  statementId: z.uuid(),
  paidOn: z.iso.date({ error: "Enter the date it was paid." }).optional(),
  clear: z.literal("1").optional(),
  returnTo: z.string().regex(/^\/admin\/fees(\/[0-9a-f-]{36})?$/).optional(),
});

/** Back to the fees page the form was on, with a notice (the row the form sat in has changed). */
function backToFees(returnTo: string | undefined, done: "paid" | "cleared" | "reissued"): never {
  redirect(`${returnTo ?? "/admin/fees"}?done=${done}`);
}

/** Record a fee statement as paid, or clear a payment recorded by mistake (ZMMC staff). */
export async function recordFeePaymentAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireZmmcUser();
  const parsed = feePaymentSchema.safeParse(formObject(formData));
  if (!parsed.success) return zodError(parsed.error);
  const { statementId, paidOn, clear, returnTo } = parsed.data;
  if (!clear && !paidOn) return { error: "Enter the date it was paid." };
  try {
    await recordFeePayment(getDb(), user, { statementId, paidOn: clear ? null : (paidOn ?? null) });
  } catch (error) {
    return actionError(error);
  }
  revalidatePath("/admin", "layout");
  backToFees(returnTo, clear ? "cleared" : "paid");
}

const reissueSchema = z.object({
  statementId: z.uuid(),
  reason: z.string().trim().min(3, { error: "Say why the statement is being reissued." }).max(500),
  returnTo: feePaymentSchema.shape.returnTo,
});

/** Reissue an unpaid fee statement at the month's figures now (zmmc_admin; checked again in the data layer). */
export async function replaceFeeStatementAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireZmmcUser();
  const parsed = reissueSchema.safeParse(formObject(formData));
  if (!parsed.success) return zodError(parsed.error);
  try {
    await replaceFeeStatement(getDb(), user, { statementId: parsed.data.statementId, reason: parsed.data.reason });
  } catch (error) {
    return actionError(error);
  }
  revalidatePath("/admin", "layout");
  backToFees(parsed.data.returnTo, "reissued");
}

const zmmcDetailsSchema = z.object({
  zmmcName: z.string().max(120).optional(),
  zmmcAddress: z.string().max(400).optional(),
  zmmcCompanyNumber: z.string().max(20).optional(),
  zmmcVatNumber: z.string().max(20).optional(),
  zmmcEmail: z.string().max(254).optional(),
  zmmcPhone: z.string().max(40).optional(),
  bankAccountName: z.string().max(120).optional(),
  bankSortCode: z.string().max(20).optional(),
  bankAccountNumber: z.string().max(20).optional(),
});

/** ZMMC's details printed on fee statements (zmmc_admin; checked again in the data layer). */
export async function saveZmmcDetailsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireZmmcUser();
  const parsed = zmmcDetailsSchema.safeParse(formObject(formData));
  if (!parsed.success) return zodError(parsed.error);
  try {
    await saveZmmcDetails(getDb(), user, parsed.data);
  } catch (error) {
    return actionError(error);
  }
  revalidatePath("/admin", "layout");
  return { ok: "ZMMC details saved." };
}

/** The network mortality alert threshold (zmmc_admin; checked again in the data layer). */
export async function saveMortalityAlertAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireZmmcUser();
  const raw = z.string().max(10).safeParse(formObject(formData).alert ?? "");
  const bps = parsePercent(raw.success ? raw.data : "");
  if (typeof bps === "object") return { error: bps.error };
  try {
    await setMortalityAlertBps(getDb(), user, bps);
  } catch (error) {
    return actionError(error);
  }
  revalidatePath("/", "layout");
  return { ok: "Mortality alert saved." };
}

/** Standard costs per bird for the P&L budget (zmmc_admin; checked again in the data layer). */
export async function saveCostStandardsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireZmmcUser();
  const form = formObject(formData);
  const values: Record<string, number> = {};
  for (const c of COST_CATEGORIES) {
    const v = parsePerBird(z.string().max(12).catch("x").parse(form[c] ?? ""));
    if (typeof v === "object") return { error: `${COST_LABELS[c]}: ${v.error}` };
    values[c] = v;
  }
  try {
    await setCostStandards(getDb(), user, values);
  } catch (error) {
    return actionError(error);
  }
  revalidatePath("/", "layout");
  return { ok: "Standard costs saved." };
}

/** "View as farmer portal": open a farm's portal as ZMMC. */
export async function viewAsFarmAction(formData: FormData): Promise<void> {
  const user = await requireZmmcUser();
  const farmId = z.uuid().parse(formData.get("farmId"));
  const db = getDb();
  const farm = await getFarm(db, user, farmId);
  await db.insert(auditLog).values({ actorId: user.userId, action: "farm.view_as", entity: "farm", entityId: farm.id, farmId: farm.id });
  (await cookies()).set(FARM_VIEW_COOKIE, farm.id, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 8 * 60 * 60,
  });
  redirect("/dashboard");
}

/** Leave a farm's portal and return to its admin page. */
export async function exitFarmViewAction(): Promise<void> {
  await requireUser();
  const jar = await cookies();
  const farmId = jar.get(FARM_VIEW_COOKIE)?.value;
  jar.delete(FARM_VIEW_COOKIE);
  redirect(farmId && /^[0-9a-f-]{36}$/i.test(farmId) ? `/admin/farms/${farmId}` : "/admin");
}
