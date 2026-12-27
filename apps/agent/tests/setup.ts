import { beforeAll } from "vitest";

beforeAll(() => {
  const testDatabaseUrl = process.env.TEST_DATABASE_URL;

  if (!testDatabaseUrl) {
    throw new Error(
      "TEST_DATABASE_URL is required for agent tests"
    );
  }

  const parsed = new URL(testDatabaseUrl);

  if (parsed.pathname !== "/twiggy_genie_test") {
    throw new Error(
      `Unsafe test database: ${parsed.pathname}`
    );
  }

  process.env.DATABASE_URL = testDatabaseUrl;
});