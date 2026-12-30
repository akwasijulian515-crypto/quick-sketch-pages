import { describe, it as test } from "node:test";
import assert from "node:assert/strict";
import { neonConfig } from "@neondatabase/serverless";
import { strFromU8, unzipSync } from "fflate";
import { handleApiRequest } from "../server/api";
import { retiredBillingPaths, retiredBillingResponse } from "./billing-retirement";

describe("safe legacy billing retirement", () => {
  for (const path of retiredBillingPaths.filter(
    (path) => !path.endsWith("/archive") && !path.endsWith("/live"),
  )) {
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
  ]) {
    test(`${path} is not blocked by term billing retirement`, () => {
      assert.equal(retiredBillingResponse(path), null);
    });
  }

  for (const path of [
    "/api/school/term-billing/archive",
    "/api/school/term-billing/live",
    "/api/school/term-billing/live-generate",
  ]) {
    test(`${path} is retired`, async () => {
      const response = retiredBillingResponse(path);
      assert.equal(response?.status, 410);
      assert.equal((await response?.json())?.code, "LEGACY_BILLING_RETIRED");
    });
  }
});

// All database traffic is intercepted in-process. No real account or row is used.
async function withFixtureDatabase(
  role: string,
  run: (queries: string[]) => Promise<void>,
) {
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
      if (query.includes("information_schema.columns"))
        return {
          fields: [{ name: "table_name", dataTypeID: 25 }],
          rows: [["payments"], ["students"]],
        };
      if (query.includes('public."students"'))
        return {
          fields: [{ name: "record", dataTypeID: 3802 }],
          rows: [
            [
              JSON.stringify({
                id: "00000000-0000-4000-8000-000000000007",
                school_id: "00000000-0000-4000-8000-000000000002",
                first_name: "Fictional",
              }),
            ],
          ],
        };
      if (query.includes("to_jsonb(")) return { fields: [], rows: [] };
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
          const method = path.endsWith("/archive") || path.endsWith("/live") ? "GET" : "POST";
          const response = await handleApiRequest(new Request(`http://localhost${path}?tenant=fixture-school`, {
            method,
            headers: { authorization: "Bearer fixture-session" },
            ...(method === "GET" ? {} : { body: "malformed body must not be processed" }),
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

  describe("school data archive", () => {
    test("school admins can download a ZIP scoped to the current tenant", async () => {
      await withFixtureDatabase("school_admin", async (queries) => {
        const response = await handleApiRequest(
          new Request("http://localhost/api/school/data-archive?tenant=fixture-school", {
            headers: { authorization: "Bearer fixture-session" },
          }),
          fixtureEnv,
        );
        assert.equal(response.status, 200);
        assert.equal(response.headers.get("content-type"), "application/zip");
        assert.match(response.headers.get("content-disposition") ?? "", /school-data-fixture-school/);
        assert.equal(response.headers.get("cache-control"), "no-store");

        const archive = unzipSync(new Uint8Array(await response.arrayBuffer()));
        const manifestFile = archive["manifest.json"];
        assert.ok(manifestFile);
        const manifest = JSON.parse(strFromU8(manifestFile)) as {
          format: string;
          school: { subdomain: string };
          table_counts: Record<string, number>;
        };
        assert.equal(manifest.format, "klasora-school-archive");
        assert.equal(manifest.school.subdomain, "fixture-school");
        assert.ok("students" in manifest.table_counts);
        assert.ok(archive["data/students.json"]);
        assert.deepEqual(JSON.parse(strFromU8(archive["data/students.json"]!)), [
          {
            id: "00000000-0000-4000-8000-000000000007",
            school_id: "00000000-0000-4000-8000-000000000002",
            first_name: "Fictional",
          },
        ]);
        assert.ok(
          queries.some(
            (query) =>
              query.includes("archive_row.school_id = $1::uuid") &&
              query.includes('public."students"'),
          ),
        );
        assert.ok(queries.some((query) => query.includes("set local role klasora_runtime")));
      });
    });

    test("non-admin roles cannot download a complete school archive", async () => {
      await withFixtureDatabase("finance", async (queries) => {
        const response = await handleApiRequest(
          new Request("http://localhost/api/school/data-archive?tenant=fixture-school", {
            headers: { authorization: "Bearer fixture-session" },
          }),
          fixtureEnv,
        );
        assert.equal(response.status, 403);
        assert.ok(!queries.some((query) => query.includes("information_schema.columns")));
      });
    });

    test("school admins cannot export another tenant's data", async () => {
      await withFixtureDatabase("school_admin", async (queries) => {
        const response = await handleApiRequest(
          new Request("http://localhost/api/school/data-archive?tenant=another-school", {
            headers: { authorization: "Bearer fixture-session" },
          }),
          fixtureEnv,
        );
        assert.equal(response.status, 403);
        assert.ok(!queries.some((query) => query.includes("information_schema.columns")));
      });
    });
  });
  test("another tenant cannot access the historical archive", async () => {
    await withFixtureDatabase("school_admin", async (queries) => {
      const response = await handleApiRequest(new Request("http://localhost/api/school/term-billing/archive?tenant=another-school", {
        method: "GET",
        headers: { authorization: "Bearer fixture-session" },
      }), fixtureEnv);
      assert.equal(response.status, 403);
      assert.ok(!queries.some((query) => query.includes("from term_bill_snapshots")));
    });
  });
  test("authenticated users receive a retirement response for historical archives", async () => {
    await withFixtureDatabase("finance", async (queries) => {
      const response = await handleApiRequest(new Request("http://localhost/api/school/term-billing/archive?tenant=fixture-school", {
        method: "GET",
        headers: { authorization: "Bearer fixture-session" },
      }), fixtureEnv);
      assert.equal(response.status, 410);
      assert.equal((await response.json())["code"], "LEGACY_BILLING_RETIRED");
      assert.ok(queries.some((query) => query.includes("join memberships")));
      assert.ok(!queries.some((query) => query.includes("from term_bill_snapshots")));
    });
  });
  test("live bill printing endpoints are retired", async () => {
    await withFixtureDatabase("finance", async (queries) => {
      const response = await handleApiRequest(new Request(
        "http://localhost/api/school/term-billing/live?tenant=fixture-school&term_id=00000000-0000-4000-8000-000000000003&all=true",
        { method: "GET", headers: { authorization: "Bearer fixture-session" } },
      ), fixtureEnv);
      assert.equal(response.status, 410);
      assert.equal((await response.json())["code"], "LEGACY_BILLING_RETIRED");
      assert.ok(!queries.some((query) => query.includes("from live_bill_totals bill")));
    });
  });
  test("retired live endpoint ignores term selection parameters", async () => {
    await withFixtureDatabase("finance", async (queries) => {
      const response = await handleApiRequest(new Request(
        "http://localhost/api/school/term-billing/live?tenant=fixture-school&term_id=invalid&all=true",
        { method: "GET", headers: { authorization: "Bearer fixture-session" } },
      ), fixtureEnv);
      assert.equal(response.status, 410);
      assert.ok(!queries.some((query) => query.includes("from live_bill_totals bill")));
    });
  });
  test("term bill generation returns the retirement response", async () => {
    await withFixtureDatabase("finance", async (queries) => {
      const response = await handleApiRequest(new Request(
        "http://localhost/api/school/term-billing/live-generate?tenant=fixture-school",
        {
          method: "POST",
          headers: { authorization: "Bearer fixture-session", "content-type": "application/json" },
          body: JSON.stringify({ source_term_id: "00000000-0000-4000-8000-000000000003" }),
        },
      ), fixtureEnv);
      assert.equal(response.status, 410);
      assert.equal((await response.json())["code"], "LEGACY_BILLING_RETIRED");
      assert.ok(!queries.some((query) => query.includes("live_generate(")));
    });
  });
  test("register state cannot bypass term billing retirement", async () => {
    await withFixtureDatabase("finance", async (queries) => {
      const response = await handleApiRequest(new Request(
        "http://localhost/api/school/term-billing/live-generate?tenant=fixture-school",
        {
          method: "POST",
          headers: { authorization: "Bearer fixture-session", "content-type": "application/json" },
          body: JSON.stringify({ source_term_id: "00000000-0000-4000-8000-000000000003" }),
        },
      ), fixtureEnv);
      assert.equal(response.status, 410);
      assert.ok(!queries.some((query) => query.includes("live_generate(")));
    });
  });
  test("teachers cannot generate live term bills", async () => {
    await withFixtureDatabase("teacher", async (queries) => {
      const response = await handleApiRequest(new Request(
        "http://localhost/api/school/term-billing/live-generate?tenant=fixture-school",
        {
          method: "POST",
          headers: { authorization: "Bearer fixture-session", "content-type": "application/json" },
          body: JSON.stringify({ source_term_id: "00000000-0000-4000-8000-000000000003" }),
        },
      ), fixtureEnv);
      assert.equal(response.status, 403);
      assert.ok(!queries.some((query) => query.includes("live_generate(")));
    });
  });
  test("unauthenticated requests cannot read archive or use legacy generation", async () => {
    await withFixtureDatabase("finance", async (queries) => {
      for (const path of [
        "/api/school/term-billing/archive",
        ...retiredBillingPaths,
      ]) {
        const method = path.endsWith("/archive") || path.endsWith("/live") ? "GET" : "POST";
        const response = await handleApiRequest(new Request(`http://localhost${path}`, { method }), fixtureEnv);
        assert.equal(response.status, 401);
      }
      assert.equal(queries.length, 0);
    });
  });
});
