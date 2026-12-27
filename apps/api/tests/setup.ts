const testDatabaseUrl = process.env.TEST_DATABASE_URL;

if (!testDatabaseUrl) {
  throw new Error(
    "TEST_DATABASE_URL is required. Refusing to run API tests without an isolated database."
  );
}

const databaseName = new URL(testDatabaseUrl).pathname.slice(1);

if (databaseName !== "twiggy_genie_test") {
  throw new Error(
    `Unsafe test database: ${databaseName}. Expected twiggy_genie_test.`
  );
}

process.env.DATABASE_URL = testDatabaseUrl;
