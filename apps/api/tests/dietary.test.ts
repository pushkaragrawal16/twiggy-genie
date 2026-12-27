import { describe, expect, it } from "vitest";
import { validateDishJainStatus, validateDishVeganStatus } from "../src/lib/dietary.js";

describe("validateDishJainStatus", () => {
  it("accepts a vegetarian dish listed as Jain friendly", () => {
    expect(validateDishJainStatus({ vegType: "veg", jainFriendly: true }, "jain").safe)
      .toBe(true);
  });

  it("rejects a vegetarian dish not listed as Jain friendly", () => {
    const result = validateDishJainStatus(
      { vegType: "veg", jainFriendly: false },
      "jain",
    );
    expect(result.safe).toBe(false);
    expect(result.statusCode).toBe(403);
  });

  it("rejects a non-vegetarian dish even when marked Jain friendly", () => {
    expect(validateDishJainStatus({ vegType: "nonveg", jainFriendly: true }, "jain").safe)
      .toBe(false);
  });

  it("does not apply Jain checks to other diets", () => {
    expect(validateDishJainStatus({ vegType: "nonveg", jainFriendly: false }, "nonveg").safe)
      .toBe(true);
  });
});

describe("validateDishVeganStatus", () => {
  it("rejects UNKNOWN vegan classification", () => {
    const result = validateDishVeganStatus(
      { vegType: "veg", veganStatus: "UNKNOWN" },
      "vegan"
    );

    expect(result.safe).toBe(false);
    expect(result.statusCode).toBe(403);
    expect(result.body).toMatchObject({
      veganStatus: "UNKNOWN",
    });
  });

  it("accepts verified vegan vegetarian dishes", () => {
    const result = validateDishVeganStatus(
      { vegType: "veg", veganStatus: "VERIFIED_VEGAN" },
      "vegan"
    );

    expect(result.safe).toBe(true);
    expect(result.statusCode).toBe(200);
  });

  it("rejects explicitly non-vegan dishes", () => {
    const result = validateDishVeganStatus(
      { vegType: "veg", veganStatus: "NOT_VEGAN" },
      "vegan"
    );

    expect(result.safe).toBe(false);
    expect(result.statusCode).toBe(403);
  });

  it("rejects egg dishes even if incorrectly marked verified vegan", () => {
    const result = validateDishVeganStatus(
      { vegType: "egg", veganStatus: "VERIFIED_VEGAN" },
      "vegan"
    );

    expect(result.safe).toBe(false);
    expect(result.statusCode).toBe(403);
  });

  it("rejects non-vegetarian dishes even if incorrectly marked verified vegan", () => {
    const result = validateDishVeganStatus(
      { vegType: "nonveg", veganStatus: "VERIFIED_VEGAN" },
      "vegan"
    );

    expect(result.safe).toBe(false);
  });

  it("does not impose vegan restrictions on vegetarian users", () => {
    const result = validateDishVeganStatus(
      { vegType: "veg", veganStatus: "UNKNOWN" },
      "veg"
    );

    expect(result.safe).toBe(true);
  });

  it("does not impose vegan restrictions on non-vegetarian users", () => {
    const result = validateDishVeganStatus(
      { vegType: "nonveg", veganStatus: "NOT_VEGAN" },
      "nonveg"
    );

    expect(result.safe).toBe(true);
  });

  it("handles case and whitespace in the user's diet", () => {
    const result = validateDishVeganStatus(
      { vegType: "veg", veganStatus: "VERIFIED_VEGAN" },
      " Vegan "
    );

    expect(result.safe).toBe(true);
  });
});
