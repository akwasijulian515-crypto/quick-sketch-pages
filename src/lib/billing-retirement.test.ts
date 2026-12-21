import { describe, it as test } from "node:test";
import assert from "node:assert/strict";
import { neonConfig } from "@neondatabase/serverless";
import { handleApiRequest } from "../server/api";
import { retiredBillingPaths, retiredBillingResponse } from "./billing-retirement";

describe("safe legacy billing retirement", () => {
  for (const path of retiredBillingPaths) {
    test(`${path} refuses legacy billing without accepting a write`, async () => {
      const response = retiredBillingResponse(path);
      assert.equal(response?.status, 410);
      assert.equal(response?.headers.get("cache-control"), "no-store");
      assert.equal((await response?.json())?.code, "LEGACY_BILLING_RETIRED");
    });
  }

  for (const path of [
    "/api/school/payments",
    "/api/school/daily-payments",
    "/api/school/other-payments",
    "/api/school/fees",
    "/api/school/terminal-reports",
    "/api/school/term-billing/archive",
  ]) {
    test(`${path} is not blocked by term billing retirement`, () => {
      assert.equal(retiredBillingResponse(path), null);
    });
  }
});

// All database traffic is intercepted in-process. No real account or row is used.
async function withFixtureDatabase(role: string, run: (queries: string[]) => Promise<void>) {
  const previous = neonConfig.fetchFunction;
  const queries: string[] = [];
  const result = (row: Record<string, string | boolean>) => ({
    fields: Object.keys(row).map((name) => ({ name, dataTypeID: typeof row[name] === "boolean" ? 16 : 25 })),
    rows: [Object.values(row).map((value) => typeof value === "boolean" ? value ? "t" : "f" : value)],
  });
  neonConfig.fetchFunction = async (_url: unknown, init: RequestInit) => {
    const payload = JSON.parse(String(init.body)) as { query?: string; queries?: { query: string }[] };
    const respond = (query: string) => {
      queries.push(query);
      assert.doesNotMatch(query, /\b(insert|update|delete|truncate|drop)\b/i);
      if (query.includes("from neon_auth.session")) return result({ user_id: "00000000-0000-4000-8000-000000000001", email: "cashier@example.test" });
      if (query.includes("from neon_auth.user")) return result({ id: "00000000-0000-4000-8000-000000000001", email: "cashier@example.test", email_verified: true });
      if (query.includes("join memberships")) return result({
        user_id: "00000000-0000-4000-8000-000000000001",
        school_id: "00000000-0000-4000-8000-000000000002",
        role, subdomain: "fixture-school", school_name: "Fictional School", primary_color: "#1f5c3b", school_status: "active",
      });
      if (query.includes("from term_bill_snapshots")) return { fields: [], rows: [] };
      assert.match(query, /set local role|set_config/);
      return { fields: [], rows: [] };
    };
    return Response.json(payload.queries ? { results: payload.queries.map((q) => respond(q.query)) } : respond(payload.query ?? ""));
  };
  try { await run(queries); } finally { neonConfig.fetchFunction = previous; }
}

const fixtureEnv = {
  DATABASE_URL: "postgresql://fixture:fixture@billing-fixture.neon.tech/fixture",
  NEON_AUTH_URL: "https://auth.example.test",
  NEON_AUTH_BASE_URL: "https://auth.example.test",
  NEON_AUTH_JWKS_URL: "https://auth.example.test/.well-known/jwks.json",
};

describe("billing retirement API authorization and preservation", () => {
  for (const role of ["school_admin", "finance"]) {
    for (const path of retiredBillingPaths) {
      test(`${role}: ${path} returns 410 after authorization without billing queries`, async () => {
        await withFixtureDatabase(role, async (queries) => {
          const response = await handleApiRequest(new Request(`http://localhost${path}?tenant=fixture-school`, {
            method: "POST", headers: { authorization: "Bearer fixture-session" }, body: "malformed body must not be processed",
          }), fixtureEnv);
          assert.equal(response.status, 410);
          assert.equal((await response.json())["code"], "LEGACY_BILLING_RETIRED");
          assert.ok(queries.some((query) => query.includes("join memberships")));
          assert.ok(!queries.some((query) => /term_bill_snapshots|invoice_arrears|from invoices/i.test(query)));
        });
      });
    }
  }
  test("a teacher cannot bypass retirement authorization", async () => {
    await withFixtureDatabase("teacher", async () => {
      const response = await handleApiRequest(new Request("http://localhost/api/school/term-billing/generate?tenant=fixture-school", {
        method: "POST", headers: { authorization: "Bearer fixture-session" },
      }), fixtureEnv);
      assert.equal(response.status, 403);
    });
  });
  test("another tenant cannot access the historical archive", async () => {
    await withFixtureDatabase("school_admin", async (queries) => {
      const response = await handleApiRequest(new Request("http://localhost/api/school/term-billing/archive?tenant=another-school", {
        headers: { authorization: "Bearer fixture-session" },
      }), fixtureEnv);
      assert.equal(response.status, 403);
      assert.ok(!queries.some((query) => query.includes("from term_bill_snapshots")));
    });
  });
  test("archive uses tenant context and does not change financial records", async () => {
    await withFixtureDatabase("finance", async (queries) => {
      const response = await handleApiRequest(new Request("http://localhost/api/school/term-billing/archive?tenant=fixture-school", {
        headers: { authorization: "Bearer fixture-session" },
      }), fixtureEnv);
      assert.equal(response.status, 200);
      assert.equal((await response.json())["status"], "legacy_read_only");
      assert.ok(queries.some((query) => query.includes("set local role klasora_runtime")));
      assert.ok(queries.some((query) => query.includes("app.school_id")));
      assert.ok(queries.some((query) => query.includes("snapshot.school_id =") && query.includes("limit 100")));
    });
  });
  test("unauthenticated requests cannot read archive or use legacy generation", async () => {
    await withFixtureDatabase("finance", async (queries) => {
      for (const path of ["/api/school/term-billing/archive", ...retiredBillingPaths]) {
        const response = await handleApiRequest(new Request(`http://localhost${path}`, { method: path.endsWith("archive") ? "GET" : "POST" }), fixtureEnv);
        assert.equal(response.status, 401);
      }
      assert.equal(queries.length, 0);
    });
  });
});