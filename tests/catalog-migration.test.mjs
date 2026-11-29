import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

test("catalog migration preserves existing catalog/departures and revokes even Supabase default routine grants", async () => {
  const db = await PGlite.create();
  const migrationRoot = new URL("../prisma/migrations/", import.meta.url);
  const catalogMigration = "20261014000000_catalog_management";
  try {
    await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      ALTER DEFAULT PRIVILEGES GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;`);
    const migrations = (await readdir(migrationRoot)).filter((value) => /^\d+_/.test(value)).sort();
    for (const name of migrations.filter((value) => value < catalogMigration)) {
      await db.exec(await readFile(new URL(`${name}/migration.sql`, migrationRoot), "utf8"));
    }
    await db.exec(`INSERT INTO trips(name,city,location_name,length_km,base_price,description,schedule_content,
      source_url,source_fetched_at) VALUES('Existing catalog','Tây Ninh','Núi',8.5,500000,'Fixture','Fixture',
      'https://gotrail.vn/bus/trail-bus-ba-den/','2026-10-11T00:00:00Z');
      INSERT INTO departures(trip_id,departure_date,booking_deadline,min_passengers,status)
      VALUES(1,'2030-01-01','2029-12-31',6,'Open');`);
    const beforeTrip = (await db.query("SELECT * FROM trips")).rows[0];
    const beforeDeparture = (await db.query("SELECT * FROM departures")).rows[0];
    await db.exec(await readFile(new URL(`${catalogMigration}/migration.sql`, migrationRoot), "utf8"));
    const { is_active, ...afterTrip } = (await db.query("SELECT * FROM trips")).rows[0];
    assert.equal(is_active, true);
    assert.deepEqual(afterTrip, beforeTrip);
    assert.deepEqual((await db.query("SELECT * FROM departures")).rows[0], beforeDeparture);
    assert.equal((await db.query(`SELECT prosecdef FROM pg_proc
      WHERE oid='public.enforce_active_trip_departure()'::regprocedure`)).rows[0].prosecdef, false);
    for (const role of ["anon", "authenticated", "service_role"]) {
      assert.equal((await db.query("SELECT has_function_privilege($1,'public.enforce_active_trip_departure()','EXECUTE') AS allowed", [role])).rows[0].allowed, false);
    }
    await db.exec("UPDATE trips SET is_active=false WHERE trip_id=1");
    await assert.rejects(db.exec(`INSERT INTO departures(trip_id,departure_date,booking_deadline,min_passengers)
      VALUES(1,'2030-01-02','2030-01-01',6)`), { code: "23514" });
  } finally { await db.close(); }
});

test("SCRUM-75 backfills reviewed metadata on upgrade and preserves manual and legacy trip data", async () => {
  const db = await PGlite.create();
  const root = new URL("../prisma/migrations/", import.meta.url);
  const target = "20261129000000_trip_catalog_metadata";
  try {
    const migrations = (await readdir(root)).filter((name) => /^\d+_/.test(name)).sort();
    for (const name of migrations.filter((name) => name < target)) {
      await db.exec(await readFile(new URL(`${name}/migration.sql`, root), "utf8"));
    }
    await db.exec(`INSERT INTO trips(name, city, location_name, length_km, base_price, description, schedule_content,
      difficulty_level, source_url, is_active) VALUES
      ('Edited imported trip', 'Tây Ninh', 'Núi', 5, 510000, 'Preserve this', 'Fixture', NULL, 'https://gotrail.vn/bus/trail-bus-ba-den/', false),
      ('Imported level set by staff', 'Đồng Nai', 'Núi', 6, 470000, 'Fixture', 'Fixture', '1', 'https://gotrail.vn/bus/bus-trail-chua-chan/', true),
      ('Manual trip', 'Đồng Nai', 'Núi', 6, 470000, 'Fixture', 'Fixture', '99', NULL, true);
      INSERT INTO departures(trip_id, departure_date, booking_deadline, min_passengers)
      VALUES(2, '2030-01-01', '2029-12-31', 6);`);
    const before = (await db.query("SELECT * FROM trips ORDER BY trip_id")).rows;
    const departures = (await db.query("SELECT * FROM departures")).rows;
    await db.exec(await readFile(new URL(`${target}/migration.sql`, root), "utf8"));
    const after = (await db.query("SELECT * FROM trips ORDER BY trip_id")).rows;
    assert.deepEqual(after, [
      { ...before[0], difficulty_level: "4", tags: ["Đường Cột Điện", "Dốc đá"] },
      { ...before[1], tags: ["Cây đa ba gốc", "Chùa Bửu Quang"] },
      { ...before[2], tags: [] },
    ]);
    assert.deepEqual((await db.query("SELECT * FROM departures")).rows, departures);
    await assert.rejects(db.exec("UPDATE trips SET tags = ARRAY[NULL::text] WHERE trip_id = 1"), { code: "23514" });
  } finally { await db.close(); }
});
