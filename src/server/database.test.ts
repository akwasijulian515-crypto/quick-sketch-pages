import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { pooledNeonDatabaseUrl } from "./database.ts";

describe("pooledNeonDatabaseUrl", () => {
  it("uses Neon's pooler for direct endpoint URLs while preserving credentials and options", () => {
    const url = new URL(
      pooledNeonDatabaseUrl(
        "postgresql://runtime:secret@ep-example.c-6.us-east-2.aws.neon.tech/neondb?sslmode=require",
      ),
    );

    assert.equal(url.hostname, "ep-example-pooler.c-6.us-east-2.aws.neon.tech");
    assert.equal(url.username, "runtime");
    assert.equal(url.password, "secret");
    assert.equal(url.searchParams.get("sslmode"), "require");
  });

  it("leaves an already pooled Neon URL unchanged", () => {
    const url = "postgresql://runtime:secret@ep-example-pooler.c-6.us-east-2.aws.neon.tech/neondb";
    assert.equal(pooledNeonDatabaseUrl(url), url);
  });

  it("leaves non-Neon database URLs unchanged", () => {
    const url = "postgresql://runtime:secret@db.example.com/neondb";
    assert.equal(pooledNeonDatabaseUrl(url), url);
  });
});
