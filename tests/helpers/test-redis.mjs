// REST protocol test double. It does not execute Lua; test:auth:redis verifies
// the real script on Upstash. Unit/service tests never load .env or use network.
// --test-isolation=none shares one SDK client/fetch transport across test files.
let active;
export function mockRedisRest() {
  if (active) { active.references++; return active.mock; }
  const previous = Object.fromEntries(["UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "AUTH_RATE_LIMIT_NAMESPACE"]
    .map((key) => [key, process.env[key]]));
  const originalFetch = globalThis.fetch;
  const counters = new Map();
  const strings = new Map();
  const state = { unavailable: false, timeout: false, calls: 0, counters };
  function readString(key, now) {
    const entry = strings.get(key);
    if (!entry || entry.expiresAt <= now) return null;
    return entry.value;
  }
  process.env.UPSTASH_REDIS_REST_URL = "https://isolated-test.upstash.io";
  process.env.UPSTASH_REDIS_REST_TOKEN = "isolated-placeholder-token";
  process.env.AUTH_RATE_LIMIT_NAMESPACE = "go-trail:auth:test";
  globalThis.fetch = async (url, options) => {
    state.calls++;
    if (new URL(url).hostname !== "isolated-test.upstash.io") throw new Error("Unit tests must not use external services");
    if (state.unavailable) throw new Error("provider token=must-not-leak");
    if (state.timeout) return new Promise((_resolve, reject) => {
      options.signal.addEventListener("abort", () => reject(options.signal.reason), { once: true });
    });
    const [command, ...args] = JSON.parse(options.body);
    const now = Date.now();
    if (command === "mget") return Response.json({ result: args.map(key => readString(key, now)) });
    if (command === "set") {
      const [key, value, ...flags] = args;
      const ex = flags.indexOf("ex");
      if (flags.includes("nx") && readString(key, now) !== null) return Response.json({ result: null });
      strings.set(key, { value, expiresAt: ex === -1 ? Infinity : now + Number(flags[ex + 1]) * 1000 });
      return Response.json({ result: "OK" });
    }
    const [, keyCount, key, limit, windowMs] = args;
    if (command !== "eval" || Number(keyCount) !== 1) throw new Error("Unexpected mock command");
    let bucket = counters.get(key);
    if (!bucket || bucket.expiresAt <= now) {
      bucket = { attempts: 0, expiresAt: now + Number(windowMs) };
      counters.set(key, bucket);
    }
    bucket.attempts = Math.min(bucket.attempts + 1, Number(limit) + 1);
    return Response.json({ result: [bucket.attempts, bucket.expiresAt - now] });
  };
  const scope = { references: 1, mock: undefined };
  const mock = { counters, strings,
    get calls() { return state.calls; },
    setUnavailable(value) { state.unavailable = value; },
    setTimeout(value) { state.timeout = value; },
    reset() { counters.clear(); strings.clear(); state.unavailable = false; state.timeout = false; state.calls = 0; },
    close() {
      if (scope.references < 1 || --scope.references > 0) return;
      globalThis.fetch = originalFetch;
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) delete process.env[key]; else process.env[key] = value;
      }
      if (active === scope) active = undefined;
    },
  };
  scope.mock = mock; active = scope;
  return mock;
}
