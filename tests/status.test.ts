// The dashboard snapshot: "running" means a live lease, and nothing sensitive leaves.
import assert from "node:assert/strict";
import { test } from "node:test";
import { spec } from "../src/pipeline/specs.ts";
import { snapshot } from "../src/status/snapshot.ts";
import { makeApp } from "./helpers.ts";

test("an agent is running only while its lease is unexpired, and tokens stay private", async () => {
  const { app } = await makeApp();
  app.jobs.enqueue(spec(app.config, "availability_check", { objective: "Check the priority pages", dedupKey: "status-test:1" }), "test");
  const now = () => app.db.clock.now();
  const technical = (at: number) => snapshot(app.db, "fixture", at).agents.find((a) => a.role === "technical")!;

  assert.equal(technical(now()).state, "queued");
  const job = app.jobs.claim({ workerId: "w", leaseMs: 60_000, concurrency: 1 })!;
  assert.equal(technical(now()).state, "running");
  assert.equal(technical(now()).job?.type, "availability_check");
  assert.equal(technical(now() + 61_000).state, "idle"); // dead worker, not yet recovered
  assert.ok(!JSON.stringify(snapshot(app.db, "fixture", now())).includes(job.leaseToken!));
  assert.equal(snapshot(app.db, "fixture", now()).agents.length, 9);
});
