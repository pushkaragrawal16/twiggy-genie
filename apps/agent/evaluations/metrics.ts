import type { EvaluationCheck } from "./evaluator.js";
import { getCheckStatus } from "./evaluator.js";

export interface EvaluationResult {
  scenarioId: number;
  checks: EvaluationCheck[];
}

export function calculateMetrics(results: EvaluationResult[]) {
  const checks = results.flatMap((result) => result.checks);
  let passed = 0;
  let failed = 0;
  let inconclusive = 0;

  const categories: Record<string, {
    total: number;
    passed: number;
    failed: number;
    inconclusive: number;
  }> = {};

  for (const check of checks) {
    const status = getCheckStatus(check);
    const category = check.name;
    categories[category] ??= { total: 0, passed: 0, failed: 0, inconclusive: 0 };

    categories[category].total++;

    if (status === "passed") {
      passed++;
      categories[category].passed++;
    } else if (status === "inconclusive") {
      inconclusive++;
      categories[category].inconclusive++;
    } else {
      failed++;
      categories[category].failed++;
    }
  }

  const conclusiveChecks = passed + failed;

  return {
    scenarios: results.length,
    totalChecks: checks.length,
    conclusiveChecks,
    passed,
    failed,
    inconclusive,
    passRate: conclusiveChecks === 0
      ? 0
      : Number(((passed / conclusiveChecks) * 100).toFixed(2)),
    categories,
  };
}
