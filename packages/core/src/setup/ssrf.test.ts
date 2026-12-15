import { Pool } from "pg";
import { expect, it, vi } from "vitest";
import { buildPgPoolConfig } from "../db/postgres/client";
import { createRedisCacheProvider, probeRedis } from "../providers/cache/redis";
import { requestMeili } from "../providers/search/http";
import { assertSafeSetupHost, createSafeLookup, type DnsLookupFn } from "./ssrf";

const lookup = vi.hoisted(() => vi.fn<DnsLookupFn>());
vi.mock("node:dns/promises", () => ({ lookup }));
const local = { address: "127.0.0.1", family: 4 };
const blocked = { address: "::ffff:169.254.169.254", family: 6 };

it("rejects a changed DNS answer on each actual pg, Redis and Meilisearch connection", async () => {
  lookup.mockResolvedValueOnce([local]).mockResolvedValue([local, blocked]);
  const host = "service.test";
  await assertSafeSetupHost(host);
  const pool = new Pool(buildPgPoolConfig("postgres://service.test/db", "disable"));
  try {
    for (let i = 0; i < 2; i++)
      await expect(pool.connect()).rejects.toMatchObject({ code: "blocked_host" });
  } finally {
    await pool.end();
  }
  await expect(createRedisCacheProvider("redis://service.test")).rejects.toMatchObject({
    code: "blocked_host",
  });
  await expect(
    requestMeili(new URL("https://service.test/health"), {
      headers: {},
      signal: AbortSignal.timeout(1000),
    }),
  ).rejects.toMatchObject({ code: "blocked_host" });
  expect(lookup).toHaveBeenCalledTimes(5);
});

it("preserves absolute names through pg connect while enforcing host and IP restrictions", async () => {
  const host = "db.example.org.";
  lookup.mockResolvedValue([blocked]);
  const config = buildPgPoolConfig("postgres://db.example.org./db", "disable");
  expect(config.host).toBe(host);
  const pool = new Pool(config);
  try {
    await expect(pool.connect()).rejects.toMatchObject({ code: "blocked_host" });
    expect(lookup).toHaveBeenLastCalledWith(host, { all: true, verbatim: true });
  } finally {
    await pool.end();
  }
  await expect(assertSafeSetupHost("metadata.google.internal.")).rejects.toMatchObject({
    code: "blocked_host",
  });
});

it("classifies malformed Redis targets before connecting", async () => {
  expect(await probeRedis("redis://cache:bad")).toMatchObject({
    ok: false,
    status: "invalid_config",
  });
  expect(await probeRedis("redis://metadata.goog")).toMatchObject({
    ok: false,
    status: "blocked_host",
  });
});

it("supports single and all-address Node callbacks and fails closed on resolution failure", async () => {
  const dns = vi
    .fn<DnsLookupFn>()
    .mockResolvedValueOnce([local])
    .mockResolvedValueOnce([local])
    .mockResolvedValueOnce([])
    .mockRejectedValueOnce(new Error("dns"));
  const resolve = createSafeLookup(dns);
  const run = (all: boolean) =>
    new Promise((ok, fail) =>
      resolve("service.test", { all }, (err, address, family) =>
        err ? fail(err) : ok({ address, family }),
      ),
    );
  await expect(run(true)).resolves.toEqual({ address: [local] });
  await expect(run(false)).resolves.toEqual(local);
  for (const all of [true, false])
    await expect(run(all)).rejects.toMatchObject({ code: "probe_failed" });
});
