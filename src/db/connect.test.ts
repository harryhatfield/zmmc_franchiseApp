import { describe, expect, it } from "vitest";
import { driverFromEnv, pgPoolConfig } from "./connect";

describe("node-postgres config from a Neon connection string", () => {
  const neonUrl = "postgresql://u:p@ep-x-pooler.c-8.us-east-2.aws.neon.tech/neondb?sslmode=require&channel_binding=require";

  it("turns channel_binding=require into the pg option", () => {
    const config = pgPoolConfig(neonUrl);
    expect(config.enableChannelBinding).toBe(true);
    expect(config.connectionString).not.toContain("channel_binding");
  });

  it("keeps full certificate verification", () => {
    expect(pgPoolConfig(neonUrl).connectionString).toContain("sslmode=verify-full");
  });

  it("defaults to the pg driver", () => {
    expect(driverFromEnv(undefined)).toBe("pg");
    expect(driverFromEnv("http")).toBe("http");
    expect(driverFromEnv("anything")).toBe("pg");
  });
});
