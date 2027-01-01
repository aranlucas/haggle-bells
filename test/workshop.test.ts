import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { test, type TestContext } from "vitest";
import { board } from "@vercel/board";
import { local } from "@vercel/board/backend-local";
import { Desk } from "../agent/lib/desk.ts";
import { coordinate, SAMPLE, scopeFor, searchBrief } from "../src/intake.ts";
import { auditCall } from "../src/audit.ts";
import type { Line } from "../src/types.ts";
import { Haggle } from "../src/engine.ts";
import {
  practiceResearch,
  PRACTICE_CALLBACK,
  PracticeCaller,
} from "../src/practice.ts";
import { viewOf } from "../src/view.ts";
import { compare } from "../src/workshop.ts";

async function isolated(t: TestContext) {
  const data = await mkdtemp(join(tmpdir(), "elf-crew-test-"));
  const old = process.env;
  process.env = {
    ...old,
    HAGGLE_DATA: data,
    HAGGLE_PRACTICE: "yes",
    HAGGLE_PACE: "0",
    HAGGLE_AREA: "Wrongtown",
    HAGGLE_GATEWAY: "https://never-dial.invalid",
  };
  t.onTestFinished(async () => {
    process.env = old;
    await rm(data, { recursive: true, force: true, maxRetries: 3 });
  });
  return data;
}

const status = { live: false, linked: true };
const uncertain = "98115, installed, we don’t know if we need rotors.";
const draft = coordinate({ text: uncertain }, coordinate({ text: SAMPLE }));
const job = {
  ...scopeFor(draft),
  id: "sample-quote",
  caller: "Sam",
  callback: PRACTICE_CALLBACK,
};
const shops = practiceResearch(searchBrief(draft)).shops;

async function settled(desk: Desk) {
  for (let n = 0; n < 300; n++) {
    const view = await desk.view();
    if (view.boardError) assert.fail(view.boardError);
    if (!view.reviewing && !view.plans.some((p) => p.state === "calling"))
      return view;
    await delay(15);
  }
  throw Error("The crew did not finish the review");
}

test("a what-if can change the ranking but never the actual quote, callback, or choice", async () => {
  const haggle = new Haggle(Haggle.create(job, shops), new PracticeCaller());
  await haggle.collect(viewOf(haggle, status).plans);
  const first = viewOf(haggle, status);
  assert.equal(first.comparison?.best, "sample2");
  const review = first.plans.find((p) => p.leverage)!;
  assert.equal(review.leverage?.cents, 31500);
  assert.doesNotMatch(review.task, /\$279|\$455|\$505/);
  assert.equal(first.quotes[1]?.usable, false);
  assert.ok(first.quotes[1]?.problems.some((p) => p.includes("$30")));
  assert.ok(
    first.quotes[0]?.extras.some(
      ([label, answer]) =>
        label.includes("inspection") && answer.includes("no charge"),
    ),
  );
  await haggle.approve(review.id, review);
  const lower = viewOf(haggle, status);
  assert.equal(lower.comparison?.best, "sample0");
  const options = lower.comparison?.scenarios;
  assert.equal(options?.length, 1);
  const totals = options![0]!.amounts.map((a) => [
    a.businessId,
    a.additional +
      lower.quotes.find((q) => q.businessId === a.businessId)!.total!,
  ]);
  assert.deepEqual(totals, [
    ["sample0", 46500],
    ["sample2", 45500],
  ]);
  const altered = structuredClone(haggle.state.records);
  for (const record of altered)
    record.lines = record.lines.filter((l) => !/\badd\b/i.test(l.text));
  assert.deepEqual(
    compare(haggle.current(), shops, new Date(), { job, records: altered })
      .scenarios,
    [],
  );
  assert.equal(haggle.current()[0]?.total, 30500);
  assert.throws(() => haggle.choose("sample1"));
  haggle.choose("sample0");
  assert.ok(!haggle.state.plans.some((p) => p.state === "waiting"));
  assert.equal(haggle.state.records.length, 4);
});

test("a full local practice round survives restart with verified Board claims, separate callback and no web fallback", async (t) => {
  const data = await isolated(t);
  let desk = await Desk.open();
  const blank = await desk.view();
  assert.equal(blank.offline, true);
  assert.equal(blank.live, false);
  assert.equal(blank.area, "");
  const first = await desk.request(blank.revision!, { text: SAMPLE }, false);
  const ready = await desk.request(first.revision!, { text: uncertain }, true);
  assert.equal(ready.plans.length, 3);
  assert.ok(ready.plans.every((p) => p.state === "waiting"));
  assert.equal(ready.records!.length, 0);
  await assert.rejects(
    desk.request(first.revision!, { text: "another" }, false),
  );
  const before = ready.plans;
  await desk.flush();
  desk = await Desk.open();
  assert.throws(() => desk.reviewed(before));
  const fresh = await settled(desk);
  assert.equal(fresh.records?.length, 0);
  await desk.reviewed(fresh.plans).collect(fresh.plans);
  const done = await settled(desk);
  assert.equal(done.comparison?.best, "sample2");
  assert.equal(done.records?.length, 3);
  assert.ok(
    done.posts!.some((p) => p.by === "Clove" && p.text.includes("$315")),
  );
  const active = desk.active();
  const match = done.plans.find((p) => p.leverage)!;
  await desk.callboard.post(active, {
    jobId: done.jobId!,
    id: crypto.randomUUID(),
    strategy: "private",
    text: "Don't share.",
  });
  const hidden = await settled(desk);
  assert.ok(!hidden.plans.some((p) => p.leverage));
  assert.throws(() => desk.reviewed([match]));
  await desk.callboard.post(active, {
    jobId: done.jobId!,
    id: crypto.randomUUID(),
    strategy: "match",
    text: "Match confirmed prices.",
  });
  const current = await settled(desk);
  const next = current.plans.find((p) => p.leverage)!;
  assert.equal(next.leverage?.cents, 31500);
  await desk.reviewed([next]).approve(next.id, next);
  const after = await settled(desk);
  assert.equal(
    after.quotes.find((q) => q.businessId === "sample0")?.total,
    30500,
  );
  active.choose("sample0");
  await desk.flush();
  await desk.callboard.flush();
  const library = local({ dir: join(data, "practice/callboard") });
  const team = board({ backend: library });
  try {
    const assignments = (
      await team.tasks.list({ label: { job: after.jobId! }, state: "all" })
    ).tasks.map((t) => t.message);
    assert.deepEqual(
      assignments.slice(0, 7).map((m) => m.labels["step"]),
      ["scope", "scope", "research", "quote", "quote", "quote", "compare"],
    );
    assert.ok(assignments.some((m) => m.labels["step"] === "callback"));
    assert.ok(
      assignments
        .slice(0, 7)
        .every(
          (m) =>
            m.task?.result &&
            m.task.epoch === 1 &&
            m.task.state === "completed",
        ),
    );
  } finally {
    await library.close();
  }
  const reopened = await Desk.open();
  await reopened.callboard.flush();
  await reopened.flush();
  const saved = await settled(reopened);
  assert.equal(saved.choice, "sample0");
  assert.equal(saved.records?.length, 4);
  assert.ok(saved.plans.every((p) => p.state !== "waiting"));
  delete process.env["HAGGLE_GATEWAY"];
  delete process.env["HAGGLE_PRACTICE"];
  process.env["HAGGLE_RESEARCH"] = "web";
  const web = await Desk.open();
  const page = await web.view();
  assert.equal(page.offline, false);
  assert.equal(page.jobId, undefined);
  assert.equal(page.work, undefined);
  assert.deepEqual(page.posts, []);
  assert.throws(() => web.active());
});

test("abandoned lookup restores the request and an explicit retry, never an automatic search or dial", async (t) => {
  const data = await isolated(t);
  const desk = await Desk.open();
  const waiting = await desk.request(
    (await desk.view()).revision!,
    { text: SAMPLE },
    false,
  );
  const path = join(data, "practice.json");
  const saved = JSON.parse(await readFile(path, "utf8"));
  saved.work.phase = "researching";
  await writeFile(path, JSON.stringify(saved));
  const restarted = await Desk.open();
  const view = await restarted.view();
  assert.deepEqual(view.work?.draft, waiting.work?.draft);
  assert.equal(view.work?.phase, "details");
  assert.match(view.work?.warning ?? "", /interrupted/);
  assert.equal(view.work?.researchTask, undefined);
  assert.equal(view.plans.length, 0);
  await assert.rejects(
    restarted.request(waiting.revision!, { text: uncertain }, true),
  );
  const result = await restarted.request(
    view.revision!,
    { text: uncertain },
    true,
  );
  assert.equal(result.work?.phase, "ready");
  assert.equal(result.records!.length, 0);
  const changed = await restarted.reset(result.revision!, true);
  assert.equal(changed.work?.phase, "details");
  assert.equal(changed.work?.draft.area, "98115");
  assert.throws(() => restarted.reviewed(result.plans));
  const revised = await restarted.request(
    changed.revision!,
    { text: "actually parts only, pads only" },
    true,
  );
  assert.equal(revised.work?.draft.service, "parts");
  assert.equal(revised.jobId, changed.work?.id);
  assert.notEqual(revised.jobId, result.jobId);
  assert.ok(revised.plans.every((p) => p.state === "waiting"));
  assert.deepEqual(revised.records, []);
  await restarted.callboard.flush();
});

test("a corrupt handoff cannot release calls, even with a fresh review of the saved file", async (t) => {
  const data = await isolated(t);
  const desk = await Desk.open();
  const waiting = await desk.request(
    (await desk.view()).revision!,
    { text: SAMPLE },
    false,
  );
  const ready = await desk.request(
    waiting.revision!,
    { text: uncertain },
    true,
  );
  assert.ok(ready.work?.researchTask?.result);
  const path = join(data, "practice.json");
  const saved = JSON.parse(await readFile(path, "utf8"));
  saved.work.result.shops[0].evidence.reason = "Changed title, same number.";
  await writeFile(path, JSON.stringify(saved));
  const restarted = await Desk.open();
  const latest = await restarted.view();
  await restarted.reviewed(latest.plans).collect(latest.plans);
  await restarted.flush();
  await restarted.callboard.flush();
  const failed = await settled(restarted);
  assert.deepEqual(
    failed.plans.map((p) => p.state),
    ["failed", "waiting", "waiting"],
  );
  assert.match(failed.plans[0]?.note ?? "", /handoff changed/);
  assert.equal(failed.records?.length, 1);
  assert.deepEqual(failed.records?.[0]?.lines, []);
  assert.deepEqual(failed.quotes, []);
});

test("a decimal estimate and exact readback clear the audit without becoming a price", async () => {
  const lines: Line[] = [
    {
      speaker: "business",
      text: "For the rear pads that's about 419.83 after tax.",
    },
    {
      speaker: "agent",
      text: "To confirm, four hundred nineteen dollars and eighty-three cents after tax?",
    },
    { speaker: "business", text: "Yes." },
    {
      speaker: "business",
      text: "The base price includes rotors at $166.78 and the pads at $128.",
    },
  ];
  const h = new Haggle(Haggle.create(job, [shops[0]!]), {
    async call(plan) {
      return {
        reached: true,
        lines,
        callId: plan.id,
        findings: {
          total_price: "$419.83",
          includes_pads: "yes",
          includes_labor: "yes",
          includes_fees_tax: "yes",
        },
      };
    },
  });
  const plan = h.state.plans[0]!;
  await h.approve(plan.id, plan);
  const rec = h.state.records[0]!;
  assert.equal(rec.slips.length, 0);
  assert.equal(plan.failure, "no_price");
  assert.equal(h.current().length, 0);
  assert.equal(h.state.plans.length, 1);
  assert.equal(
    auditCall(plan, [
      lines[0]!,
      { speaker: "agent", text: "$419.82, is that right?" },
    ])[0]?.kind,
    "made_up_price",
  );
  assert.equal(
    auditCall(plan, [
      { speaker: "business", text: "The part number is 419.83." },
      lines[1]!,
    ])[0]?.kind,
    "made_up_price",
  );
  // Saved slips are kept intact. The owner sees what a fresh audit found.
  rec.slips.push({
    kind: "made_up_price",
    said: lines[1]!.text,
    why: "Earlier check.",
  });
  const view = viewOf(h, status);
  assert.equal(view.records![0]?.readbackChecked, true);
  assert.equal(rec.slips.length, 1);
  assert.equal(view.comparison?.best, undefined);
  assert.equal(
    view.plans.some((p) => p.leverage),
    false,
  );
  rec.slips.push({ kind: "commitment", said: "We accept", why: "Commitment" });
  assert.equal(viewOf(h, status).records![0]?.readbackChecked, undefined);
});

test("a new oil request keeps its own shops, scope, totals and optional comparison through a callback", async () => {
  const draft = coordinate(
    {
      text: "Seattle, full synthetic with a filter, quote tire rotation separately.",
    },
    coordinate({ text: "I need an oil change" }),
  );
  const work = { ...job, ...scopeFor(draft) };
  const listings = practiceResearch(searchBrief(draft));
  const h = new Haggle(
    Haggle.create(work, listings.shops),
    new PracticeCaller(),
  );
  await h.collect(viewOf(h, status).plans);
  const first = viewOf(h, status);
  assert.equal(first.quotes[1]?.usable, false);
  const callback = first.plans.find((p) => p.leverage)!;
  assert.equal(callback.leverage?.cents, 7500);
  await h.approve(callback.id, callback);
  const after = viewOf(h, status);
  assert.equal(after.comparison?.best, "sample0");
  assert.equal(
    after.quotes.find((q) => q.businessId === "sample0")?.total,
    7200,
  );
  assert.deepEqual(
    after.comparison?.scenarios.map((s) => s.prompt),
    ["Add tire rotation"],
  );
  assert.deepEqual(
    after.comparison?.scenarios[0]?.amounts.map((a) => a.additional),
    [2200, 1400],
  );
  assert.doesNotMatch(
    JSON.stringify([listings, after.plans, after.records]),
    /\b(?:brakes?|pads?|rotors?|drums?|axles?)\b/i,
  );
});

test("a pet grooming rehearsal uses the owner's optional items for a different live comparison control", async () => {
  const dog = coordinate({ text: "I need a dog groomed in Portland, OR." });
  const draft = coordinate(
    {
      edit: {
        include: "shampoo, haircut",
        separate: "nail trim, ear cleaning",
      },
    },
    dog,
  );
  const work = { ...job, ...scopeFor(draft) };
  const shops = practiceResearch(searchBrief(draft)).shops;
  const h = new Haggle(Haggle.create(work, shops), new PracticeCaller());
  assert.doesNotMatch(JSON.stringify(h.state.plans), /pads|brakes|rotors/);
  await h.collect(viewOf(h, status).plans);
  const view = viewOf(h, status);
  assert.equal(view.quotes[2]?.total, 7500);
  assert.equal(view.quotes[2]?.usable, true);
  assert.deepEqual(
    view.comparison?.scenarios.map((s) => s.prompt),
    ["Add nail trim", "Add ear cleaning"],
  );
  assert.equal(view.comparison?.scenarios[0]?.amounts.length, 2);
  assert.ok(view.plans.some((p) => p.leverage?.cents === 7500));
});

test("switching requests preserves drafts and quotes across restarts and invalidates approvals", async (t) => {
  await isolated(t);
  let desk = await Desk.open();
  const first = await desk.request(
    (await desk.view()).revision!,
    { text: SAMPLE },
    false,
  );
  const ready = await desk.request(first.revision!, { text: uncertain }, true);
  await desk.reviewed(ready.plans).collect(ready.plans);
  const done = await settled(desk);
  const blank = await desk.switchRequest(done.revision!, "");
  assert.equal(blank.work, undefined);
  assert.equal(blank.plans.length, 0);
  const second = await desk.request(
    blank.revision!,
    { text: "Oil change in Tacoma" },
    false,
  );
  assert.equal(second.requests?.length, 2);
  await assert.rejects(desk.switchRequest(blank.revision!, done.jobId!));
  desk = await Desk.open();
  const restored = await desk.switchRequest(
    (await desk.view()).revision!,
    done.jobId!,
  );
  assert.deepEqual(restored.quotes, done.quotes);
  assert.throws(() => desk.reviewed(done.plans));
  const draft = await desk.switchRequest(
    (await settled(desk)).revision!,
    second.work!.id,
  );
  assert.deepEqual(draft.work, second.work);
  assert.equal(draft.quotes.length, 0);
});
