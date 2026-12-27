import { describe, expect, it } from "vitest";
import {
  normalizeAllergens,
  canonicalizeDishAllergens,
  validateDishAllergens,
} from "../src/lib/allergens.js";

describe("normalizeAllergens", () => {
  it("normalizes peanut aliases", () => {
    expect(normalizeAllergens(["peanut", "peanuts"])).toEqual([
      "peanut",
    ]);
  });

  it("normalizes milk to dairy", () => {
    expect(normalizeAllergens(["milk"])).toEqual(["dairy"]);
  });

  it("normalizes nuts to peanut and tree_nut", () => {
    expect(normalizeAllergens(["nuts"])).toEqual([
      "peanut",
      "tree_nut",
    ]);
  });

  it("normalizes case and whitespace", () => {
    expect(normalizeAllergens(["  MILK ", " Peanuts "])).toEqual([
      "dairy",
      "peanut",
    ]);
  });

  it("removes duplicate canonical allergens", () => {
    expect(normalizeAllergens(["milk", "dairy", "MILK"])).toEqual([
      "dairy",
    ]);
  });

  it("normalizes all supported aliases", () => {
    expect(
      normalizeAllergens([
        "peanuts",
        "tree nuts",
        "eggs",
        "gluten",
        "soya",
        "shellfish",
      ])
    ).toEqual([
      "peanut",
      "tree_nut",
      "egg",
      "gluten",
      "soy",
      "shellfish",
    ]);
  });

  it("rejects unsupported allergens", () => {
    expect(() => normalizeAllergens(["mustard"])).toThrow(
      "Unsupported allergen: mustard"
    );
  });

  it("rejects empty allergen values", () => {
    expect(() => normalizeAllergens([""])).toThrow(
      "Allergen cannot be empty"
    );
  });

  it("rejects whitespace-only allergen values", () => {
    expect(() => normalizeAllergens(["   "])).toThrow(
      "Allergen cannot be empty"
    );
  });

  it("returns an empty array for an empty profile", () => {
    expect(normalizeAllergens([])).toEqual([]);
  });
});

describe("canonicalizeDishAllergens and validateDishAllergens", () => {
  it("expands dish allergen aliases including nuts", () => {
    expect(canonicalizeDishAllergens(["Peanuts", "Milk", "Nuts", "soya"])).toEqual([
      "peanut",
      "dairy",
      "tree_nut",
      "soy",
    ]);
  });

  it("blocks dishes with UNKNOWN allergenInfoStatus for users with allergies", () => {
    const result = validateDishAllergens(
      { allergens: [], allergenInfoStatus: "UNKNOWN" },
      ["peanut"],
    );
    expect(result.safe).toBe(false);
    expect(result.statusCode).toBe(403);
    expect(result.reason).toBe("ALLERGEN_INFORMATION_UNVERIFIED");
  });

  it("blocks dishes whose alias allergen matches user's canonical allergen", () => {
    const result = validateDishAllergens(
      { allergens: ["Milk"], allergenInfoStatus: "VERIFIED" },
      ["dairy"],
    );
    expect(result.safe).toBe(false);
    expect(result.statusCode).toBe(403);
    expect(result.reason).toBe("ALLERGEN_CONFLICT");
  });

  it("allows verified dishes without conflicting allergens", () => {
    const result = validateDishAllergens(
      { allergens: ["gluten"], allergenInfoStatus: "VERIFIED" },
      ["peanut"],
    );
    expect(result.safe).toBe(true);
    expect(result.statusCode).toBe(200);
  });

  it("never treats an empty allergen list with UNKNOWN status as safe for dairy allergy", () => {
    const result = validateDishAllergens(
      { allergens: [], allergenInfoStatus: "UNKNOWN" },
      ["dairy"],
    );
    expect(result.safe).toBe(false);
    expect(result.statusCode).toBe(403);
    expect(result.reason).toBe("ALLERGEN_INFORMATION_UNVERIFIED");
  });

  it("rejects Fish Fry with empty allergens and UNKNOWN status for shellfish allergy", () => {
    const result = validateDishAllergens(
      { allergens: [], allergenInfoStatus: "UNKNOWN" },
      ["shellfish"],
    );
    expect(result.safe).toBe(false);
    expect(result.statusCode).toBe(403);
    expect(result.reason).toBe("ALLERGEN_INFORMATION_UNVERIFIED");
  });
});
