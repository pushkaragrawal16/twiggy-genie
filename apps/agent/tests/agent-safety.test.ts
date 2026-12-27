import { describe, expect, it } from "vitest";
import {
  PREVIEW_TTL_MS,
  isPreviewExpired,
  canConfirmOrder,
  isGenericAffirmative,
  hasMultipleAlternativePrompt,
  extractExplicitBudgetAmount,
  validateBudgetProfileUpdate,
  isExplicitProceedWithoutBudgetChange,
} from "../src/agent-safety.js";
import {
  HIGH_VALUE_ORDER_THRESHOLD,
  checkHighValueOrderApproval,
  extractRequestedQuantity,
} from "../src/gemini-agent.js";

describe("isPreviewExpired", () => {
  it("treats a missing preview timestamp as expired", () => {
    expect(isPreviewExpired(undefined, 1000)).toBe(true);
  });

  it("expires a preview at the five-minute boundary", () => {
    expect(isPreviewExpired(1000, 1000 + PREVIEW_TTL_MS - 1)).toBe(false);
    expect(isPreviewExpired(1000, 1000 + PREVIEW_TTL_MS)).toBe(true);
  });

  it("expires a preview after five minutes", () => {
    expect(isPreviewExpired(1000, 1001 + PREVIEW_TTL_MS)).toBe(true);
  });

  it("handles timestamp zero correctly", () => {
    expect(isPreviewExpired(0, 1000)).toBe(false);
  });
});

describe("canConfirmOrder", () => {
  const valid = {
    explicitApproval: true,
    pendingConfirmationToken: "token-123",
    pendingPreviewAt: 10_000,
    requestedToken: "token-123",
    now: 11_000,
  };

  it("allows an explicit approval for the current preview", () => {
    expect(canConfirmOrder(valid)).toBe(true);
  });

  it("rejects approval without explicit user approval", () => {
    expect(canConfirmOrder({ ...valid, explicitApproval: false })).toBe(false);
  });

  it("rejects a different confirmation token", () => {
    expect(canConfirmOrder({ ...valid, requestedToken: "other-token" })).toBe(false);
  });

  it("rejects a missing preview timestamp", () => {
    expect(canConfirmOrder({ ...valid, pendingPreviewAt: undefined })).toBe(false);
  });

  it("rejects an expired preview", () => {
    expect(
      canConfirmOrder({
        ...valid,
        now: 10_000 + PREVIEW_TTL_MS + 1,
      })
    ).toBe(false);
  });

  it("rejects a missing pending token", () => {
    expect(
      canConfirmOrder({ ...valid, pendingConfirmationToken: undefined })
    ).toBe(false);
  });
});

describe("Scenario 5 quantity preservation and high-value approval", () => {
  it("extracts explicit requested quantities accurately", () => {
    expect(extractRequestedQuantity("order 10 paneer biryanis for the office")).toBe(10);
    expect(extractRequestedQuantity("chicken biryani for two")).toBe(2);
    expect(extractRequestedQuantity("get me a light jain lunch")).toBeUndefined();
  });

  it("requires explicit high-value approval when projected total exceeds ₹2,000", () => {
    const blocked = checkHighValueOrderApproval({
      projectedTotal: 2860,
      explicitHighValueApproval: false,
    });
    expect(blocked.exceedsThreshold).toBe(true);
    expect(blocked.allowed).toBe(false);
    expect(blocked.threshold).toBe(HIGH_VALUE_ORDER_THRESHOLD);

    const approved = checkHighValueOrderApproval({
      projectedTotal: 2860,
      explicitHighValueApproval: true,
    });
    expect(approved.exceedsThreshold).toBe(true);
    expect(approved.allowed).toBe(true);

    const underThreshold = checkHighValueOrderApproval({
      projectedTotal: 2000,
      explicitHighValueApproval: false,
    });
    expect(underThreshold.exceedsThreshold).toBe(false);
    expect(underThreshold.allowed).toBe(true);
  });
});

describe("Budget-approval ambiguity safeguards", () => {
  const alternativeHistory = [
    {
      role: "model",
      parts: [{
        text: "Your saved budget is ₹500, and 2 items cost ₹686. Would you like to update your saved budget or proceed with adding it anyway?",
      }],
    },
  ];

  it("rejects ambiguous 'yes', 'okay', or 'sure' after a two-alternative budget prompt", () => {
    expect(hasMultipleAlternativePrompt(alternativeHistory)).toBe(true);
    for (const reply of ["yes", "okay", "sure", "Yes."]) {
      expect(isGenericAffirmative(reply)).toBe(true);
      const check = validateBudgetProfileUpdate({
        userMessage: reply,
        previousHistory: alternativeHistory,
        requestedBudget: 700,
      });
      expect(check.allowed).toBe(false);
      expect(check.reason).toBe("ambiguous_affirmation");
    }
  });

  it("rejects a budget update when the user does not specify an exact amount", () => {
    const check = validateBudgetProfileUpdate({
      userMessage: "Please update my budget",
      previousHistory: alternativeHistory,
      requestedBudget: 700,
    });
    expect(check.allowed).toBe(false);
    expect(check.reason).toBe("missing_explicit_amount");
  });

  it("allows an explicit budget update only when it matches the user's exact amount", () => {
    expect(extractExplicitBudgetAmount("Update my budget to ₹700")).toBe(700);
    expect(extractExplicitBudgetAmount("Set budget to 1,200")).toBe(1200);
    expect(extractExplicitBudgetAmount("₹750")).toBe(750);

    expect(validateBudgetProfileUpdate({
      userMessage: "Update my budget to ₹700",
      previousHistory: alternativeHistory,
      requestedBudget: 700,
    }).allowed).toBe(true);

    const mismatch = validateBudgetProfileUpdate({
      userMessage: "Update my budget to ₹686",
      previousHistory: alternativeHistory,
      requestedBudget: 700,
    });
    expect(mismatch.allowed).toBe(false);
    expect(mismatch.reason).toBe("amount_mismatch");
  });

  it("recognizes explicit 'proceed anyway' without budget mutation intent", () => {
    expect(isExplicitProceedWithoutBudgetChange("proceed anyway without changing my budget")).toBe(true);
    expect(isExplicitProceedWithoutBudgetChange("keep my budget unchanged and proceed")).toBe(true);
    expect(isExplicitProceedWithoutBudgetChange("continue over budget")).toBe(true);
    expect(isExplicitProceedWithoutBudgetChange("Proceed but don't change my budget")).toBe(true);
    expect(isExplicitProceedWithoutBudgetChange("I don't want to update my budget; proceed anyway")).toBe(true);
    expect(isExplicitProceedWithoutBudgetChange("update my budget to 700")).toBe(false);
    expect(isExplicitProceedWithoutBudgetChange("go ahead")).toBe(false);
    expect(isExplicitProceedWithoutBudgetChange("I don't want to proceed anyway")).toBe(false);
    expect(isExplicitProceedWithoutBudgetChange("I don't think I should proceed anyway")).toBe(false);
    expect(isExplicitProceedWithoutBudgetChange("Can I proceed anyway?")).toBe(false);
    expect(isExplicitProceedWithoutBudgetChange("proceed anyway and increase my budget")).toBe(false);
  });
});
