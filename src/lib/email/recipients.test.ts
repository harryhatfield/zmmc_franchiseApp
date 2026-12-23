import { describe, expect, it } from "vitest";
import { allowedRecipients } from "./recipients";

describe("who staging may email", () => {
  it("keeps ZMMC's own mailboxes and drops everyone else", () => {
    const to = ["harry@thezeromilesmeatcompany.co.uk", "Ops <JACK@thezeromilesmeatcompany.co.uk>", "owner@farm.example"];
    expect(allowedRecipients(to, "staging")).toEqual(to.slice(0, 2));
  });

  it("is not fooled by a lookalike address", () => {
    const to = ["a@thezeromilesmeatcompany.co.uk.example", "a@notthezeromilesmeatcompany.co.uk", "x@thezeromilesmeatcompany.co.uk <y@farm.example>"];
    expect(allowedRecipients(to, "staging")).toEqual([]);
  });

  it("changes nothing on the live app", () => {
    expect(allowedRecipients("owner@farm.example", "production")).toEqual(["owner@farm.example"]);
  });
});
