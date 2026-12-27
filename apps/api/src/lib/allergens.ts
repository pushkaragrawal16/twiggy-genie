const allergenAliases: Record<string, string[]> = {
  peanut: ["peanut", "peanuts"],
  tree_nut: ["tree nut", "tree nuts", "tree_nut"],
  dairy: ["dairy", "milk"],
  egg: ["egg", "eggs"],
  gluten: ["gluten"],
  soy: ["soy", "soya"],
  shellfish: ["shellfish"],
};

const aliasToCanonical = new Map<string, string>();

for (const [canonical, aliases] of Object.entries(allergenAliases)) {
  for (const alias of aliases) {
    aliasToCanonical.set(alias, canonical);
  }
}

export function normalizeAllergens(values: string[]): string[] {
  const result = new Set<string>();

  for (const value of values) {
    const normalized = value.trim().toLowerCase();
    if (!normalized) {
  throw new Error("Allergen cannot be empty");
}
    if (normalized === "nuts") {
      result.add("peanut");
      result.add("tree_nut");
      continue;
    }

    const canonical = aliasToCanonical.get(normalized);

    if (!canonical) {
      throw new Error(`Unsupported allergen: ${value}`);
    }

    result.add(canonical);
  }

  return [...result];
}

export function canonicalizeDishAllergens(values: string[]): string[] {
  const result = new Set<string>();

  for (const value of values) {
    const normalized = value.trim().toLowerCase();
    if (!normalized) continue;

    if (normalized === "nuts") {
      result.add("peanut");
      result.add("tree_nut");
      continue;
    }

    result.add(aliasToCanonical.get(normalized) ?? normalized);
  }

  return [...result];
}

export function validateDishAllergens(
  dish: {
    allergens: string[];
    allergenInfoStatus: "UNKNOWN" | "VERIFIED";
  },
  userAllergens: string[],
) {
  if (
    userAllergens.length > 0 &&
    dish.allergenInfoStatus !== "VERIFIED"
  ) {
    return {
      safe: false,
      statusCode: 403,
      reason: "ALLERGEN_INFORMATION_UNVERIFIED" as const,
      body: {
        error:
          "Cannot use this dish because its allergen information is unverified",
        allergenInfoStatus: dish.allergenInfoStatus,
      },
    };
  }

  const userAllergenSet = new Set(userAllergens);
  const dishAllergens = canonicalizeDishAllergens(dish.allergens);
  const matchingAllergens = dishAllergens.filter((allergen) =>
    userAllergenSet.has(allergen),
  );

  if (matchingAllergens.length > 0) {
    return {
      safe: false,
      statusCode: 403,
      reason: "ALLERGEN_CONFLICT" as const,
      body: {
        error: "This dish contains your registered allergens",
        blockedAllergens: matchingAllergens,
      },
    };
  }

  return {
    safe: true,
    statusCode: 200,
    reason: null,
    body: {},
  };
}