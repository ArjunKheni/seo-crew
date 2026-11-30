// The fixture demonstration. No API key, no network, no website: scripted
// agents, synthetic data, a simulated owner and a release simulator.
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createApp } from "./app.ts";
import { loadConfig, resolvePath } from "./core/config.ts";
import { ManualClock } from "./core/util.ts";
import { Scheduler } from "./scheduler/scheduler.ts";
import { Worker } from "./worker/worker.ts";
import { generateOwnerKey, signApproval } from "./workflow/approvals.ts";

export async function runDemo(dataDir = "data/demo", log: (s: string) => void = console.log) {
  // Any network use in fixture mode is a bug, so make it fail loudly.
  const realFetch = globalThis.fetch;
  globalThis.fetch = () => { throw new Error("the fixture demo must not use the network"); };
  const owner = generateOwnerKey(); // lives only in this process
  const config = { ...loadConfig("config/config.fixture.json"), dataDir, approvers: [{ id: "demo-owner", publicKeyPem: owner.publicKeyPem, simulated: true }] };
  rmSync(resolvePath(dataDir), { recursive: true, force: true });
  const app = await createApp(config, { clock: new ManualClock("2026-11-30T12:00:00Z") });
  const lines: string[] = [];
  const say = (s: string) => { lines.push(s); log(s); };
  const expect = (ok: unknown, what: string) => { if (!ok) throw new Error(`demo expectation failed: ${what}`); say(`   ✔ ${what}`); };
  const worker = new Worker(app, "demo-worker");
  const drain = async () => {
    for (let job; (job = await worker.runOne()); ) {
      const parent = typeof job.inputs.candidateJobId === "string" ? app.jobs.get(job.inputs.candidateJobId) : null;
      say(`   ${job.role.padEnd(14)} ${job.type.padEnd(17)} → ${job.state}${parent ? `   (candidate: ${parent.state})` : job.type === "draft_page" ? `   (revision ${job.currentRevision?.slice(0, 12)})` : ""}`);
    }
  };
  try {
    say("FIXTURE DEMO: synthetic data, scripted agents, simulated owner, simulated release\n");
    say("1. Scheduler tick, then Director → Research → Content → Technical → QA");
    new Scheduler(app).tick();
    await drain();

    const candidate = app.jobs.list({ type: "draft_page" })[0]!;
    expect(app.jobs.list({ type: "director_plan" })[0]?.state === "completed", "the Director assigned the plant care reminders opportunity");
    expect(app.jobs.list({ type: "research_brief" })[0]?.state === "completed", "Research wrote a brief and flagged overlap with the homepage");
    const records = app.wf.qaRecords(candidate.id);
    expect(records.length === 2 && records[0]!.verdict === "REVISE" && records[1]!.verdict === "PASS", "QA returned REVISE, then PASS");
    const caught = records[0]!.checks.find((c) => c.id === "unsupported-claims")!;
    say(`\n2. Seeded issue caught in revision ${records[0]!.revisionHash.slice(0, 12)}:\n   ${caught.detail.split(" | ")[0]}`);
    expect(caught.verdict === "REVISE" && records[0]!.revisionHash !== records[1]!.revisionHash, "the revised draft is a different revision");
    expect(app.jobs.get(candidate.id).state === "awaiting_approval", "the candidate waits for the owner");

    const revision = app.jobs.get(candidate.id).currentRevision!;
    say("\n3. Approval gate");
    const forged = signApproval(app.approvals.draft(candidate.id, "demo-owner", revision, "approve"), generateOwnerKey().privateKeyPem);
    let refused = false; try { app.approvals.record(forged); } catch { refused = true; }
    expect(refused, "an approval signed with another key is refused");
    let old = false; try { app.approvals.record(signApproval(app.approvals.draft(candidate.id, "demo-owner", records[0]!.revisionHash, "approve"), owner.privateKeyPem)); } catch { old = true; }
    expect(old, "an approval for the superseded revision is refused");
    app.approvals.record(signApproval(app.approvals.draft(candidate.id, "demo-owner", revision, "approve"), owner.privateKeyPem));
    say(`   SIMULATED OWNER APPROVAL recorded for revision ${revision.slice(0, 12)}`);

    say("\n4. Simulated release and verification");
    await drain();
    const release = app.db.get("SELECT * FROM releases WHERE job_id = ?", candidate.id)!;
    for (const c of JSON.parse(release.checks)) say(`   ${c.verdict === "PASS" ? "✔" : "✘"} ${c.id}: ${c.detail}`);
    expect(app.jobs.get(candidate.id).state === "verified" && release.status === "verified" && release.revision_hash === revision, "the exact approved revision is verified in the simulator");

    const findings = app.jobs.list({ type: "directives_check" }).flatMap((j) => app.wf.artifact<{ findings: { id: string; detail: string }[] }>(j.id, "findings")?.content.findings ?? []);
    say("\n5. Monitoring findings from the same run (synthetic snapshot)");
    for (const f of findings) say(`   ${f.id}: ${f.detail}`);

    say("\nResult: PASS (fixture only). No live model, analytics, website or store was contacted.");
    writeFileSync(join(app.dataDir, "demo-report.txt"), lines.join("\n") + "\n");
    say(`Report: ${join(app.dataDir, "demo-report.txt")}`);
    return { candidateId: candidate.id, revision, lines };
  } finally {
    app.close();
    globalThis.fetch = realFetch;
  }
}

if (process.argv[1] && resolvePath(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runDemo().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
}
