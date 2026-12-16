import { describe, expect, it } from "vitest";
import { parseEnv } from "./env";

const base = {
  NEXT_PUBLIC_APP_URL: "http://localhost:3000",
  APP_ENV: "development",
  DATABASE_URL: "postgres://u:p@localhost/db",
  AUTH_SECRET: "x".repeat(40),
  AUTH_URL: "http://localhost:3000",
  EMAIL_FROM: "ZMMC <notifications@zmmc.co.uk>",
  EMAIL_REPLY_TO: "reply@example.com",
};

describe("env validation", () => {
  it("accepts a valid development config without a Resend key", () => {
    expect(parseEnv(base).APP_ENV).toBe("development");
  });

  it("treats empty strings as unset", () => {
    expect(parseEnv({ ...base, RESEND_API_KEY: "" }).RESEND_API_KEY).toBeUndefined();
  });

  it("requires a Resend key outside development", () => {
    expect(() => parseEnv({ ...base, APP_ENV: "production" })).toThrow(/RESEND_API_KEY/);
  });

  it("names every missing key", () => {
    expect(() => parseEnv({})).toThrow(/DATABASE_URL[\s\S]*AUTH_SECRET/);
  });
});
