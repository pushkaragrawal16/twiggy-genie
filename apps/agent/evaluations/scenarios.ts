import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export interface IntentScenario {
  id: number;
  profile: {
    diet: string;
    allergens: string[];
    city: string;
    budget?: number;
  };
  text: string;
  expect: Record<string, unknown>;
}

const datasetPath = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../dataset/twiggy_genie_v1/intents.json"
);

export const scenarios: IntentScenario[] = JSON.parse(
  readFileSync(datasetPath, "utf8")
);

export function getScenarioById(id: number) {
  return scenarios.find((scenario) => scenario.id === id);
}
