import { afterAll, describe, expect, it } from "vitest";
import request from "supertest";

import app from "../src/app.js";
import { prisma } from "../src/lib/prisma.js";

describe("Commerce API", () => {
  it("returns healthy when the test database is connected", async () => {
    const response = await request(app).get("/health");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      status: "healthy",
      service: "twiggy-commerce-api",
      database: "connected",
    });
  });

  it("returns 404 for an unknown route", async () => {
    const response = await request(app).get("/api/does-not-exist");

    expect(response.status).toBe(404);
    expect(response.body).toEqual({
      error: "Route not found",
    });
  });
});

afterAll(async () => {
  await prisma.$disconnect();
});
