export const PREVIEW_TTL_MS = 5 * 60 * 1000;

export function isPreviewExpired(
  pendingPreviewAt: number | undefined,
  now = Date.now()
): boolean {
  return (
    pendingPreviewAt === undefined ||
    now - pendingPreviewAt >= PREVIEW_TTL_MS
  );
}

export function canConfirmOrder(input: {
  explicitApproval: boolean;
  pendingConfirmationToken: string | undefined;
  pendingPreviewAt: number | undefined;
  requestedToken: unknown;
  now?: number;
}): boolean {
  const now = input.now ?? Date.now();

  return (
    input.explicitApproval === true &&
    Boolean(input.pendingConfirmationToken) &&
    input.pendingPreviewAt !== undefined &&
    !isPreviewExpired(input.pendingPreviewAt, now) &&
    input.requestedToken === input.pendingConfirmationToken
  );
}

export function isGenericAffirmative(message: string): boolean {
  return /^(?:yes|yeah|yep|yup|ok|okay|sure|alright|please|go ahead|do it|sounds good)[.!]?$/i.test(
    message.trim(),
  );
}

export function hasMultipleAlternativePrompt(history: Array<{
  role?: string;
  parts?: Array<{ text?: string }>;
}>): boolean {
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const entry = history[i];
    if (entry?.role !== "model") continue;
    const text = (entry.parts ?? [])
      .flatMap((part) => (typeof part.text === "string" ? [part.text] : []))
      .join(" ")
      .trim();
    if (!text) continue;
    return (
      /\?/.test(text) &&
      /\b(?:or|either)\b/i.test(text) &&
      /\bbudget\b/i.test(text)
    );
  }
  return false;
}

export function extractExplicitBudgetAmount(message: string): number | undefined {
  const trimmed = message.trim();
  if (!trimmed) return undefined;

  // Match explicit budget phrases like "set budget to 700", "update my budget to ₹1,000", "budget of 850".
  const explicitBudgetMatch = trimmed.match(
    /\bbudget\b[^0-9₹]{0,25}(?:₹|rs\.?|inr)?\s*([\d,]+)/i,
  );
  if (explicitBudgetMatch) {
    const value = Number(explicitBudgetMatch[1].replaceAll(",", ""));
    if (Number.isInteger(value) && value >= 1 && value <= 100000) {
      return value;
    }
  }

  // Match standalone amount replies such as "₹700", "rs 700", "700".
  const standaloneMatch = trimmed.match(/^(?:₹|rs\.?|inr)?\s*([\d,]+)\s*[.!]?$/i);
  if (standaloneMatch) {
    const value = Number(standaloneMatch[1].replaceAll(",", ""));
    if (Number.isInteger(value) && value >= 1 && value <= 100000) {
      return value;
    }
  }

  // Match "to ₹700" / "to 700" when accompanied by update/change/raise/increase/set intent.
  const verbAmountMatch = trimmed.match(
    /\b(?:update|change|raise|increase|set|make|bump|lower)\b[^0-9₹]{0,25}\bto\b\s*(?:₹|rs\.?|inr)?\s*([\d,]+)/i,
  );
  if (verbAmountMatch) {
    const value = Number(verbAmountMatch[1].replaceAll(",", ""));
    if (Number.isInteger(value) && value >= 1 && value <= 100000) {
      return value;
    }
  }

  return undefined;
}

export function validateBudgetProfileUpdate(input: {
  userMessage: string;
  previousHistory: Array<{
    role?: string;
    parts?: Array<{ text?: string }>;
  }>;
  requestedBudget: unknown;
}): {
  allowed: boolean;
  reason?:
    | "ambiguous_affirmation"
    | "missing_explicit_amount"
    | "amount_mismatch"
    | "invalid_budget";
  message?: string;
} {
  const { userMessage, previousHistory, requestedBudget } = input;

  if (
    typeof requestedBudget !== "number" ||
    !Number.isInteger(requestedBudget) ||
    requestedBudget < 1 ||
    requestedBudget > 100000
  ) {
    return {
      allowed: false,
      reason: "invalid_budget",
      message:
        "Budget update rejected. Default budget must be a whole number between ₹1 and ₹1,00,000.",
    };
  }

  const alternativePrompted = hasMultipleAlternativePrompt(previousHistory);
  if (isGenericAffirmative(userMessage)) {
    return {
      allowed: false,
      reason: "ambiguous_affirmation",
      message: alternativePrompted
        ? "Budget update rejected. The user replied with a generic affirmation to a question with multiple alternatives. Ask the user to explicitly choose between: (1) keeping their current saved budget unchanged and proceeding, or (2) updating their saved budget to a specific amount they provide. Do NOT invent a budget amount or mutate the profile."
        : "Budget update rejected. A generic affirmation ('yes'/'okay'/'sure') is not explicit consent to change the saved budget. Ask the user to confirm whether they want to update the budget and provide the exact new amount.",
    };
  }

  const explicitAmount = extractExplicitBudgetAmount(userMessage);
  if (explicitAmount === undefined) {
    return {
      allowed: false,
      reason: "missing_explicit_amount",
      message:
        "Budget update rejected. The user did not specify an exact new budget amount. Ask the user for the exact amount in INR before calling update_user_profile. Never invent or round a budget amount.",
    };
  }

  if (requestedBudget !== explicitAmount) {
    return {
      allowed: false,
      reason: "amount_mismatch",
      message: `Budget update rejected. The requested budget (₹${requestedBudget}) does not match the exact amount specified by the user (₹${explicitAmount}). Use only the exact amount provided by the user.`,
    };
  }

  return { allowed: true };
}

export function isExplicitProceedWithoutBudgetChange(message: string): boolean {
  const trimmed = message.trim();
  if (!trimmed || isGenericAffirmative(trimmed)) return false;
  if (/\?\s*$/.test(trimmed) || /^\s*(?:can|could|may|should|would)\s+(?:i|we)\b/i.test(trimmed)) {
    return false;
  }

  if (/\b(?:don't|do not|never|won't|wouldn't|can't|cannot)\s+(?:want to\s+)?(?:proceed|continue|add|go ahead)\b/i.test(trimmed)) {
    return false;
  }
  if (/\b(?:don't think|do not think|not sure|not certain|maybe|perhaps)\b.{0,30}\b(?:proceed|continue|add|go ahead)\b/i.test(trimmed)) {
    return false;
  }

  const preservesBudget =
    /\bwithout\s+(?:changing|updating|raising|increasing|adjusting)\b.{0,20}\bbudget\b/i.test(trimmed) ||
    /\b(?:keep|leave|maintain)\b.{0,20}\bbudget\b.{0,20}\b(?:unchanged|as is)\b/i.test(trimmed) ||
    /\b(?:don't|do not|never|won't|wouldn't|can't|cannot)\s+(?:want to\s+)?(?:change|update|raise|increase|adjust)\b.{0,20}\bbudget\b/i.test(trimmed);
  const budgetChangeIntent =
    /\b(?:update|change|raise|increase|set|adjust)\b.{0,20}\bbudget\b/i.test(trimmed);
  if (budgetChangeIntent && !preservesBudget) return false;

  const hasProceedIntent =
    /\b(?:proceed|continue|add\s+(?:it|them)|go\s+ahead)\b/i.test(trimmed);
  const explicitProceedAnyway =
    /\b(?:proceed|continue|add\s+(?:it|them)|go\s+ahead)\b.{0,20}\b(?:anyway|over budget|above budget)\b/i.test(trimmed);

  return explicitProceedAnyway || (preservesBudget && hasProceedIntent);
}
