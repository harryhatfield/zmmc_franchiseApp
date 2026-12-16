import { describe, expect, it } from "vitest";
import { callbackUrlFor, confirmLinkFor, decodeSignInCode, encodeSignInCode } from "./sign-in-link";

const token = "9abeea3d8864434d3942b91b404ebc0fbb6d8c1d2c921eee1daebfc9fd088f18";

describe("sign in links", () => {
  it("round trips an email and token", () => {
    const code = encodeSignInCode({ email: "a.b+c@example.co.uk", token });
    expect(decodeSignInCode(code)).toEqual({ email: "a.b+c@example.co.uk", token });
  });

  it("refuses codes that are not ours", () => {
    expect(decodeSignInCode("")).toBeNull();
    expect(decodeSignInCode(undefined)).toBeNull();
    expect(decodeSignInCode("not-a-code")).toBeNull();
    expect(decodeSignInCode(Buffer.from(`x@example.com\nbad token!`).toString("base64url"))).toBeNull();
    expect(decodeSignInCode(Buffer.from(`x@example.com\n${token}\nextra`).toString("base64url"))).toBeNull();
    expect(decodeSignInCode("a".repeat(2000))).toBeNull();
  });

  it("keeps the email and token out of the emailed address", () => {
    const callback = `https://app.zmmc.co.uk/api/auth/callback/resend?callbackUrl=https%3A%2F%2Fapp.zmmc.co.uk%2F&token=${token}&email=harry%40example.co.uk`;
    const link = confirmLinkFor(callback);
    expect(link.startsWith("https://app.zmmc.co.uk/login/confirm?code=")).toBe(true);
    expect(link).not.toContain(token);
    expect(link).not.toContain("example.co.uk");
    expect(link).not.toContain("callback");
    const code = new URL(link).searchParams.get("code");
    expect(decodeSignInCode(code)).toEqual({ email: "harry@example.co.uk", token });
  });

  it("refuses to build a link without a token", () => {
    expect(() => confirmLinkFor("https://app.zmmc.co.uk/api/auth/callback/resend?email=a%40b.com")).toThrow();
  });

  it("rebuilds the callback on our own site, landing on the home page", () => {
    const url = new URL(callbackUrlFor({ email: "a@b.com", token }, "https://app.zmmc.co.uk"));
    expect(url.origin + url.pathname).toBe("https://app.zmmc.co.uk/api/auth/callback/resend");
    expect(url.searchParams.get("token")).toBe(token);
    expect(url.searchParams.get("email")).toBe("a@b.com");
    expect(url.searchParams.get("callbackUrl")).toBe("https://app.zmmc.co.uk/");
  });
});
