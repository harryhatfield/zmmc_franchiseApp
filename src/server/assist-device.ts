import "server-only";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { env } from "@/lib/env";
import { type Device, findDevice } from "./data/assist";
import { ForbiddenError, NotFoundError, ValidationError } from "./data/errors";

/** The iPad's own sign in: a random token, kept apart from a person's session. It opens Slaughter Assist and nothing else. */
const DEVICE_COOKIE = "zmmc_device";

export async function setDeviceCookie(token: string) {
  (await cookies()).set(DEVICE_COOKIE, token, {
    httpOnly: true,
    sameSite: "strict",
    secure: env().NEXT_PUBLIC_APP_URL.startsWith("https://"),
    path: "/api/assist",
    maxAge: 400 * 24 * 3600,
  });
}

export async function requestDevice(): Promise<Device | null> {
  return findDevice(getDb(), (await cookies()).get(DEVICE_COOKIE)?.value);
}

export const notSetUp = () => NextResponse.json({ error: "This iPad is not set up, or has been switched off." }, { status: 401 });

export function assistError(error: unknown) {
  if (error instanceof ValidationError || error instanceof ForbiddenError || error instanceof NotFoundError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  console.error(error);
  return NextResponse.json({ error: "Something went wrong. Nothing on this iPad is lost." }, { status: 500 });
}

export const isPractice = () => env().APP_ENV !== "production";
