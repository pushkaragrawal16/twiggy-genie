import type { Dish } from "../types";

export function formatMoney(amount: number): string {
  return `₹${amount.toLocaleString("en-IN")}`;
}

export function formatDietLabel(diet: string): string {
  const labels: Record<string, string> = {
    unspecified: "Diet not set",
    veg: "Vegetarian",
    jain: "Jain",
    vegan: "Vegan",
    egg: "Egg friendly",
    nonveg: "No restriction",
  };
  return labels[diet] ?? diet;
}

export function formatAllergenLabel(allergen: string): string {
  return allergen.replaceAll("_", " ").replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function formatSpiceLevel(level: number): string {
  if (level <= 0) return "No spice";
  if (level === 1) return "Mild";
  if (level === 2) return "Medium";
  if (level === 3) return "Spicy";
  return "Extra spicy";
}

export function describeAllergenStatus(dish: Dish): {
  label: string;
  tone: "verified" | "warning" | "unknown";
} {
  if (dish.allergenInfoStatus === "VERIFIED") {
    if (dish.allergens.length > 0) {
      return {
        label: `Contains ${dish.allergens.map(formatAllergenLabel).join(", ")}`,
        tone: "warning",
      };
    }
    return {
      label: "Allergen info verified",
      tone: "verified",
    };
  }
  if (dish.allergens.length > 0) {
    return {
      label: `Unverified · Lists ${dish.allergens.map(formatAllergenLabel).join(", ")}`,
      tone: "unknown",
    };
  }
  return {
    label: "Allergen status unknown",
    tone: "unknown",
  };
}

export function formatOrderTime(iso: string): string {
  try {
    const date = new Date(iso);
    return date.toLocaleString("en-IN", {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}
