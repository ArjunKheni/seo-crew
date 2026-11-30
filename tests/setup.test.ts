// Connecting a project and auditing a site.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { loadProduct, verifiedClaims } from "../src/agents/product.ts";
import { loadConfig, validateConfig } from "../src/core/config.ts";
import { auditConfig } from "../src/setup/audit.ts";
import { init } from "../src/setup/init.ts";
import { tempDir } from "./helpers.ts";

test("init writes a live config with everything risky off, and never overwrites", async () => {
  const root = tempDir();
  mkdirSync(join(root, "config"));
  const answers = { url: "https://my.example/", name: "My Thing", description: "A thing for people who need things.", cta: "https://my.example/start" };
  await init(answers, root, () => {});
  const c = validateConfig(JSON.parse(readFileSync(join(root, "config/config.local.json"), "utf8")));
  assert.deepEqual([c.mode, c.site.id, c.site.url, c.release.target, c.liveModel.enabled, c.autopilot!.enabled, c.dashboard!.github.enabled, c.approvers.length], ["live", "my-thing", "https://my.example", "disabled", false, false, false, 0]);
  assert.equal(verifiedClaims(loadProduct(join(root, "config/evidence/evidence.json"))).size, 0, "the placeholder is not a usable claim");
  await assert.rejects(init(answers, root, () => {}), /already exists/);
});

test("the audit never carries publishing, model or dashboard settings", () => {
  const c = auditConfig("https://my.example/", loadConfig("config/config.fixture.json"), 5, tempDir());
  assert.deepEqual([c.site.url, c.release.target, c.liveModel.enabled, c.dashboard, c.autopilot, c.approvers.length], ["https://my.example", "disabled", false, undefined, undefined, 0]);
  assert.ok(c.schedule.crawlDelayMs >= 500);
  assert.throws(() => auditConfig(undefined, loadConfig("config/config.fixture.json"), 5, tempDir()), /which site/);
  assert.throws(() => auditConfig("http://my.example", loadConfig("config/config.fixture.json"), 5, tempDir()), /https/);
});
