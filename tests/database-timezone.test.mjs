import assert from "node:assert/strict";
import { test } from "node:test";
import { createTestDatabase } from "./helpers/test-database.mjs";
import { getDb } from "../src/server/db.ts";

test("runtime Prisma sessions preserve UTC instants when PostgreSQL defaults to Vietnam time", async () => {
  // Disposable PGlite only; never load .env or connect to a developer database.
  const fixture = await createTestDatabase();
  const previousUrl = process.env.DATABASE_URL;
  const previousClient = globalThis.prisma;
  let runtime;
  try {
    await fixture.sql.exec("SET TIME ZONE 'Asia/Ho_Chi_Minh'");
    const before = await fixture.sql.query("SELECT current_setting('TimeZone') AS zone");
    assert.equal(before.rows[0].zone, "Asia/Ho_Chi_Minh");
    process.env.DATABASE_URL = fixture.connectionString;
    delete globalThis.prisma;
    runtime = getDb();
    const instant = new Date("2026-12-06T06:01:33.903Z");
    const rows = await runtime.$queryRaw`SELECT ${instant}::timestamptz AS instant, current_setting('TimeZone') AS zone`;
    assert.equal(rows[0].instant.toISOString(), instant.toISOString());
    assert.equal(rows[0].zone, "UTC");
    assert.equal(getDb(), runtime, "The configured runtime client remains shared");
  } finally {
    await runtime?.$disconnect();
    if (previousUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previousUrl;
    if (previousClient === undefined) delete globalThis.prisma;
    else globalThis.prisma = previousClient;
    await fixture.close();
  }
});
