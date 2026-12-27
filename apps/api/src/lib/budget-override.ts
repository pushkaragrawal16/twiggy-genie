import { randomUUID } from "node:crypto";

export const BUDGET_OVERRIDE_TTL_MS = 5 * 60 * 1000;

export type BudgetOverrideRecord = {
  token: string;
  userId: string;
  dishId: string;
  quantity: number;
  cartVersion: number;
  projectedSubtotal: number;
  expiresAt: number;
  consumedAt: number | null;
};

export type OverBudgetCartAuthorization = {
  userId: string;
  cartId: string;
  cartVersion: number;
  totalAmount: number;
  expiresAt: number;
  consumedAt: number | null;
};

const overrides = new Map<string, BudgetOverrideRecord>();
const cartAuthorizations = new Map<string, OverBudgetCartAuthorization>();

function pruneExpired(now: number): void {
  for (const [token, record] of overrides.entries()) {
    if (record.expiresAt <= now) {
      overrides.delete(token);
    }
  }
  for (const [cartId, auth] of cartAuthorizations.entries()) {
    if (auth.expiresAt <= now) {
      cartAuthorizations.delete(cartId);
    }
  }
}

export function issueBudgetOverride(input: {
  userId: string;
  dishId: string;
  quantity: number;
  cartVersion: number;
  projectedSubtotal: number;
  now?: number;
}): BudgetOverrideRecord {
  const now = input.now ?? Date.now();
  pruneExpired(now);

  const token = randomUUID();
  const record: BudgetOverrideRecord = {
    token,
    userId: input.userId,
    dishId: input.dishId,
    quantity: input.quantity,
    cartVersion: input.cartVersion,
    projectedSubtotal: input.projectedSubtotal,
    expiresAt: now + BUDGET_OVERRIDE_TTL_MS,
    consumedAt: null,
  };

  overrides.set(token, record);
  return record;
}

export function consumeBudgetOverride(input: {
  token: string;
  userId: string;
  dishId: string;
  quantity: number;
  cartVersion: number;
  projectedSubtotal: number;
  now?: number;
}): {
  allowed: boolean;
  reason?:
    | "OVERRIDE_NOT_FOUND"
    | "OVERRIDE_ALREADY_USED"
    | "OVERRIDE_EXPIRED"
    | "OVERRIDE_MISMATCH";
} {
  const now = input.now ?? Date.now();
  const record = overrides.get(input.token);

  if (!record) {
    return { allowed: false, reason: "OVERRIDE_NOT_FOUND" };
  }

  if (record.consumedAt !== null) {
    return { allowed: false, reason: "OVERRIDE_ALREADY_USED" };
  }

  if (record.expiresAt <= now) {
    overrides.delete(input.token);
    return { allowed: false, reason: "OVERRIDE_EXPIRED" };
  }

  if (
    record.userId !== input.userId ||
    record.dishId !== input.dishId ||
    record.quantity !== input.quantity ||
    record.cartVersion !== input.cartVersion ||
    record.projectedSubtotal !== input.projectedSubtotal
  ) {
    return { allowed: false, reason: "OVERRIDE_MISMATCH" };
  }

  record.consumedAt = now;
  return { allowed: true };
}

export function authorizeOverBudgetCart(input: {
  userId: string;
  cartId: string;
  cartVersion: number;
  totalAmount: number;
  now?: number;
}): OverBudgetCartAuthorization {
  const now = input.now ?? Date.now();
  pruneExpired(now);

  const auth: OverBudgetCartAuthorization = {
    userId: input.userId,
    cartId: input.cartId,
    cartVersion: input.cartVersion,
    totalAmount: input.totalAmount,
    expiresAt: now + BUDGET_OVERRIDE_TTL_MS,
    consumedAt: null,
  };

  cartAuthorizations.set(input.cartId, auth);
  return auth;
}

export function hasValidOverBudgetCartAuthorization(input: {
  userId: string;
  cartId: string;
  cartVersion: number;
  totalAmount: number;
  now?: number;
}): boolean {
  const now = input.now ?? Date.now();
  const auth = cartAuthorizations.get(input.cartId);
  if (!auth) return false;
  if (auth.consumedAt !== null || auth.expiresAt <= now) return false;
  return (
    auth.userId === input.userId &&
    auth.cartVersion === input.cartVersion &&
    auth.totalAmount === input.totalAmount
  );
}

export function consumeOverBudgetCartAuthorization(input: {
  userId: string;
  cartId: string;
  cartVersion: number;
  totalAmount: number;
  now?: number;
}): boolean {
  const now = input.now ?? Date.now();
  const valid = hasValidOverBudgetCartAuthorization({ ...input, now });
  if (!valid) return false;
  const auth = cartAuthorizations.get(input.cartId)!;
  auth.consumedAt = now;
  return true;
}

export function clearBudgetOverridesForTests(): void {
  overrides.clear();
  cartAuthorizations.clear();
}
