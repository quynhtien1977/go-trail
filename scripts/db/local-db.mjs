import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, statSync } from "node:fs";
import path from "node:path";
import nextEnv from "@next/env";
const { loadEnvConfig } = nextEnv;

const ROOT = process.cwd();
const BACKUP_DIR = path.join(ROOT, "backups");
const DUMP_FILE = path.join(BACKUP_DIR, "gotrail-local.dump");
const CONTAINER_DUMP = "/backups/gotrail-local.dump";

function runDocker(args, { env } = {}) {
  const res = spawnSync("docker", args, {
    cwd: ROOT,
    stdio: "inherit",
    env: env ? { ...process.env, ...env } : process.env,
  });
  if (res.error) throw res.error;
  if (res.status !== 0) {
    throw new Error(`docker ${args.slice(0, 3).join(" ")} failed with exit code ${res.status}`);
  }
}

function waitForPostgres(maxSeconds = 45) {
  const deadline = Date.now() + maxSeconds * 1000;
  while (Date.now() < deadline) {
    const res = spawnSync(
      "docker",
      ["compose", "exec", "-T", "postgres", "pg_isready", "-U", "postgres", "-d", "gotrail"],
      { cwd: ROOT, stdio: "ignore" },
    );
    if (res.status === 0) return;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1000);
  }
  throw new Error("Timed out waiting for local PostgreSQL container.");
}

const mode = process.argv[2] || "sync";
mkdirSync(BACKUP_DIR, { recursive: true });

console.log("[1/4] Starting local PostgreSQL container...");
runDocker(["compose", "up", "-d", "postgres"]);
waitForPostgres();

console.log("[2/4] Ensuring compatibility roles (anon, authenticated, service_role)...");
runDocker([
  "compose", "exec", "-T", "postgres",
  "psql", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "gotrail",
  "-f", "/docker-entrypoint-initdb.d/01-init-roles.sql",
]);

if (mode === "sync" || mode === "dump") {
  loadEnvConfig(ROOT);
  const srcUrl = (
    process.env.SUPABASE_DUMP_URL ||
    process.env.DIRECT_URL ||
    process.env.DATABASE_URL ||
    ""
  ).trim();
  if (!srcUrl) {
    throw new Error("Missing SUPABASE_DUMP_URL / DIRECT_URL / DATABASE_URL for dump.");
  }
  const host = new URL(srcUrl).hostname;
  if (["localhost", "127.0.0.1", "::1"].includes(host)) {
    throw new Error(`Refusing to dump from local host (${host}). Set SUPABASE_DUMP_URL or use 'restore' mode.`);
  }
  console.log(`[3/4] Dumping schema 'public' read-only from ${host} -> backups/gotrail-local.dump ...`);
  runDocker([
    "compose", "exec", "-T",
    "-e", `PG_SRC_URL=${srcUrl}`,
    "postgres",
    "sh", "-c",
    `pg_dump "$PG_SRC_URL" --schema=public --no-owner --no-privileges --format=custom --compress=6 --file=${CONTAINER_DUMP}`,
  ]);
  const sizeKb = Math.round(statSync(DUMP_FILE).size / 1024);
  console.log(`Dump created: backups/gotrail-local.dump (${sizeKb} KB)`);
}

if (mode === "sync" || mode === "restore") {
  if (!existsSync(DUMP_FILE)) {
    throw new Error("backups/gotrail-local.dump not found. Run sync/dump first.");
  }
  console.log("[4/4] Resetting local public schema and restoring dump...");
  runDocker([
    "compose", "exec", "-T", "postgres",
    "psql", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "gotrail",
    "-c", "DROP SCHEMA IF EXISTS public CASCADE;",
  ]);
  runDocker([
    "compose", "exec", "-T", "postgres",
    "pg_restore", "--no-owner", "--no-privileges", "--exit-on-error",
    "-U", "postgres", "-d", "gotrail", CONTAINER_DUMP,
  ]);
  console.log("Local PostgreSQL restore completed cleanly.");
}
