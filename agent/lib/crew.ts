import { createHash, randomUUID } from "node:crypto";
import type { Board, ClaimedTask } from "@vercel/board";
import { NotAllowed, type Haggle, type State } from "../../src/engine.ts";
import {
  IntakeError,
  coordinate,
  searchBrief,
  type SearchBrief,
  type Turn,
} from "../../src/intake.ts";
import { tailor, type Planner } from "../../src/questions.ts";
import { callerFor } from "../../src/posts.ts";
import type { Research } from "../../src/shortlist.ts";
import type { CallPlan } from "../../src/types.ts";
import {
  COORDINATOR,
  RESEARCHER,
  REVIEWER,
  compare,
  scopeSummary,
  researchSummary,
  type Ticket,
  type Work,
} from "../../src/workshop.ts";

export const handle = (by: string) =>
  by.toLowerCase().replace(/[^a-z0-9]+/g, "-");
export const digest = (data: unknown) =>
  createHash("sha256").update(JSON.stringify(data)).digest("hex").slice(0, 32);
export const plain = (text: string) =>
  text.replace(/[<>`*_#[\]@|\\]/g, "").replace(/https?:\/\//gi, "");
const HOST = "haggle-bells";

/**
 * The desk owns the typed artifacts. Board supplies task dependencies, leases, result references
 * and the shared thread. A comment, even one by a familiar handle, is never deserialized as work.
 */
export class Crew {
  private readonly team: Board;
  private readonly channel: string;
  private readonly claims = new Map<string, ClaimedTask>();

  constructor(team: Board, channel: string) {
    this.team = team;
    this.channel = channel;
  }

  private async root(job: string) {
    return (
      await this.team.post(this.channel, {
        id: job,
        text: this.channel.startsWith("practice")
          ? "Practice · Quote request"
          : "Quote request",
      })
    ).id;
  }

  private async verify(job: string, ref: Ticket, data: unknown) {
    const { message } = await this.team.thread(ref.id);
    const thread = await this.team.thread(await this.root(job));
    const found = thread.replies.find(
      (r) =>
        r.id === ref.result &&
        !r.deleted &&
        r.author?.handle === handle(ref.by),
    );
    if (
      message.task?.state !== "completed" ||
      message.task.result !== ref.result ||
      message.labels["job"] !== job ||
      message.labels["step"] !== ref.step ||
      !found ||
      found.labels["artifact"] !== digest(data) ||
      found.text !== plain(ref.summary)
    ) {
      throw new NotAllowed(
        "The Board handoff changed. Check the request and find shops again.",
      );
    }
  }

  private async publish(
    claim: ClaimedTask,
    job: string,
    by: string,
    step: Ticket["step"],
    about: string,
    summary: string,
    data: unknown,
  ): Promise<Ticket> {
    const post = await this.team.as(handle(by)).reply(await this.root(job), {
      id: "result-" + claim.task.id,
      text: plain(summary),
      labels: { by, about, step, artifact: digest(data) },
    });
    await claim.complete(post.id);
    return { id: claim.task.id, result: post.id, by, step, summary };
  }

  async scope(
    input: Turn,
    previous: Work | undefined,
    area: string,
    plan?: Planner,
  ): Promise<Work> {
    const id = previous?.id ?? randomUUID();
    const revision = randomUUID();
    const { task } = await this.team
      .as(HOST)
      .tasks.create(this.channel + "/work", {
        id: "scope-" + revision,
        text: "Check the job, location and items to price separately.",
        labels: { job: id, step: "scope", elf: COORDINATOR },
        needs: previous?.scopeTask ? [previous.scopeTask.id] : [],
      });
    const claim = await this.team
      .as(handle(COORDINATOR))
      .tasks.claim(task.id, { lease: 60 });
    try {
      const parsed = coordinate(input, previous?.draft, area);
      const draft = !previous && plan ? await tailor(parsed, plan) : parsed;
      if (
        this.channel === "practice-web" &&
        !previous &&
        draft.guide?.source !== "agent"
      )
        throw new IntakeError("Pip couldn’t prepare questions. Please retry.");
      const scopeTask = await this.publish(
        claim,
        id,
        COORDINATOR,
        "scope",
        "Checked the request",
        scopeSummary(draft),
        draft,
      );
      return { id, revision, phase: "details", draft, scopeTask };
    } catch (error) {
      await claim.fail("The request needs an edit.").catch(() => {});
      throw error;
    }
  }

  async search(work: Work, lookup: (brief: SearchBrief) => Promise<Research>) {
    const scope = work.scopeTask!;
    await this.verify(work.id, scope, work.draft);
    const brief = searchBrief(work.draft);
    const { task } = await this.team
      .as(handle(COORDINATOR))
      .tasks.create(this.channel + "/work", {
        id: "research-" + work.revision,
        text: plain(
          `Check ${brief.terms} in ${brief.area}. Verify service, area and main lines.`,
        ),
        labels: {
          job: work.id,
          step: "research",
          elf: RESEARCHER,
          scope: scope.result,
        },
        needs: [scope.id],
      });
    const elf = this.team.as(handle(RESEARCHER));
    const claim = await elf.tasks.claim(task.id, { lease: 90 });
    try {
      await elf.react(scope.result, "eyes");
      const result = await lookup(brief);
      const lines = result.shops.map((shop) =>
        [
          shop.name,
          shop.evidence?.reason,
          shop.url && new URL(shop.url).hostname,
        ]
          .filter(Boolean)
          .join(" · "),
      );
      const summary = [researchSummary(result), ...lines].join("\n");
      const researchTask = await this.publish(
        claim,
        work.id,
        RESEARCHER,
        "research",
        "Checked the shortlist",
        summary,
        result,
      );
      return { result, researchTask };
    } catch (error) {
      await claim
        .fail("Could not finish checking the shop pages.")
        .catch(() => {});
      throw error;
    }
  }

  /** Only reached inside an already approved call. A Board task alone grants no authority. */
  async takeCall(work: Work, state: State, plan: CallPlan) {
    if (plan.kind !== "quote") return;
    const { scopeTask, researchTask, result } = work;
    const shop = result?.shops.find((s) => s.id === plan.businessId);
    if (
      !scopeTask ||
      !researchTask ||
      !shop ||
      shop.phone !== plan.phone ||
      work.id !== state.job.id
    ) {
      throw new NotAllowed(
        "This shop doesn’t match the shortlist. Check it again.",
      );
    }
    await this.verify(work.id, scopeTask, work.draft);
    await this.verify(work.id, researchTask, result);
    const by = callerFor(state, plan.businessId);
    const { task } = await this.team
      .as(handle(RESEARCHER))
      .tasks.create(this.channel + "/work", {
        id: "quote-" + plan.id,
        text: "Check the approved request and report one quote.",
        labels: {
          job: work.id,
          step: "quote",
          elf: by,
          source: researchTask.result,
          plan: plan.id,
        },
        needs: [researchTask.id],
      });
    const elf = this.team.as(handle(by));
    const claim = await elf.tasks.claim(task.id, { lease: 1200 });
    this.claims.set(plan.id, claim);
    await elf.react(researchTask.result, "eyes");
  }

  /** A restart can reconcile an interrupted task with its failure report. It cannot restart a call. */
  async report(planId: string, postId: string) {
    const claim = this.claims.get(planId);
    if (claim) {
      await claim.complete(postId);
      this.claims.delete(planId);
      return;
    }
    const sender = this.team.as(handle(RESEARCHER));
    const task = await sender.posted("quote-" + planId).catch(() => undefined);
    if (task?.task?.state === "claimed" || task?.task?.state === "ready") {
      await sender.tasks.cancel(
        task.id,
        "Call interrupted. Check its report and DIGITS history.",
      );
    }
  }

  /** The reviewer consumes caller reports by ID, rechecks the typed quotes, and hands back only eligible peers. */
  async compare(haggle: Haggle, reports: Map<string, string>, root: string) {
    const { job, records, businesses } = haggle.state;
    const reviewer = this.team.as(handle(REVIEWER));
    const { replies } = await reviewer.thread(root);
    const visible = [...reports].filter(([, id]) =>
      replies.some((r) => r.id === id && !r.deleted),
    );
    const needs: string[] = [];
    for (const record of records.filter((r) => r.kind === "quote")) {
      const assignment = await this.team
        .as(handle(RESEARCHER))
        .posted("quote-" + record.planId)
        .catch(() => undefined);
      if (assignment?.task?.state === "completed") needs.push(assignment.id);
    }
    const key = digest([job.id, records.map((r) => r.planId), visible]);
    const { task } = await this.team
      .as(HOST)
      .tasks.create(this.channel + "/work", {
        id: "compare-" + key,
        text: "Compare firm totals for the same work. Set aside missing fees and unconfirmed items.",
        labels: {
          job: job.id,
          step: "compare",
          elf: REVIEWER,
          reports: visible.map(([, id]) => id).join(",") || "none",
        },
        needs,
      });
    const allowed = visible.map(([id]) => id);
    const reviewed = haggle
      .current()
      .filter((q) => allowed.includes(q.businessId));
    if (task.task?.state !== "completed") {
      const claim = await reviewer.tasks.claim(task.id, { lease: 60 });
      try {
        for (const [, id] of visible) await reviewer.react(id, "eyes");
        const decision = compare(reviewed, businesses, new Date(), {
          job,
          records,
        });
        await this.publish(
          claim,
          job.id,
          REVIEWER,
          "compare",
          "Compared the same work",
          decision.summary,
          decision,
        );
      } catch (error) {
        await claim.release().catch(() => {});
        throw error;
      }
    }
    return { id: task.id, reviewed };
  }
}
