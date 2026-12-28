import path from "node:path";
import { board, BoardError } from "@vercel/board";
import { local } from "@vercel/board/backend-local";
import { inspector } from "@vercel/board/inspect";
import { NotAllowed, type Haggle, type State } from "../../src/engine.ts";
import { amountsIn, dollars } from "../../src/money.ts";
import { findLeverage } from "../../src/plan.ts";
import {
  callerFor,
  CALLERS,
  checked,
  postsFor,
  textOf,
  transcript,
  type Post,
  type Stamp,
  type ViewPost,
} from "../../src/posts.ts";
import { comparable } from "../../src/quote.ts";
import { COORDINATOR, RESEARCHER, REVIEWER } from "../../src/workshop.ts";
import { Crew, digest, handle, plain } from "./crew.ts";
import { answerNote, write } from "./external.ts";

export const CALLBOARD = "/eve/v1/callboard";
const names = [
  COORDINATOR,
  RESEARCHER,
  REVIEWER,
  ...CALLERS,
  "Haggle Bells",
  "You",
];
const author = (id: string) => names.find((name) => handle(name) === id);
// Board resolves known @handles to actor IDs and leaves unknown ones as typed.
const display = (text: string) =>
  text.replace(/@\[board:client:([\w-]+)\]/g, (raw, id: string) =>
    author(id) ? "@" + author(id) : raw,
  );
type Note = {
  jobId: string;
  id: string;
  text: string;
  replyTo?: string | undefined;
  strategy: "note" | "match" | "private";
};

export class Callboard {
  readonly crew: Crew;
  readonly page: (request: Request) => Promise<Response>;
  private readonly team;
  private readonly channel: string;
  private readonly answering = new Set<string>();
  private readonly done = new Set<string>();
  private queue: Promise<void> = Promise.resolve();
  private revision = "";
  private generation = 0;
  failed = false;

  constructor(
    data: string,
    channel: "calls" | "practice" | "practice-web" | "research",
  ) {
    this.team = board({
      backend: local({ dir: path.join(data, "callboard") }),
    });
    this.channel = channel;
    this.crew = new Crew(this.team, this.channel);
    this.page = inspector({ board: this.team, basePath: CALLBOARD });
  }

  private async root(state: State) {
    const { job } = state;
    return (
      await this.team.post(this.channel, {
        id: job.id,
        text: plain(
          this.channel.startsWith("practice")
            ? "Practice · " + job.title
            : job.title,
        ),
      })
    ).id;
  }

  /** One Board thread for the job, including notes posted before anyone calls. */
  async post(haggle: Haggle, note: Note): Promise<void> {
    const state = haggle.state;
    if (note.jobId !== state.job.id)
      throw new NotAllowed("This job changed. Open its current board.");
    const root = await this.root(state);
    const parent = note.replyTo
      ? (await this.posts(note.jobId)).find((p) => p.id === note.replyTo)
      : undefined;
    if (note.replyTo && !parent)
      throw new NotAllowed("That post is not in this job.");
    const about =
      note.strategy === "private"
        ? "Keep rival prices private"
        : note.strategy === "match"
          ? "Ask to match verified prices"
          : "Note to the crew";
    const message = await this.team.as("you").reply(parent?.id ?? root, {
      id: note.jobId + "-note-" + note.id,
      text: note.text,
      labels: { by: "You", about, strategy: note.strategy },
    });
    if (
      note.strategy !== "note" &&
      message.labels["strategy"] === note.strategy
    ) {
      haggle.direct(message.id, note.strategy === "private");
    }
    const mention = display(message.text)
      .match(/^@(\w+)\b/)?.[1]
      ?.toLowerCase();
    const recipient = CALLERS.slice(0, state.businesses.length).find(
      (name) => handle(name) === mention,
    );
    const by =
      recipient ??
      (parent && CALLERS.includes(parent.by) ? parent.by : "Haggle Bells");
    if (!this.answering.has(message.id)) {
      this.answering.add(message.id);
      void this.answer(haggle, root, message.id, by)
        .catch((error) => console.error("Crew reply failed:", error))
        .finally(() => this.answering.delete(message.id));
    }
  }

  private async answer(haggle: Haggle, root: string, id: string, by: string) {
    const elf = this.team.as(handle(by));
    const { replies } = await elf.thread(root);
    const note = replies.find((m) => m.id === id && m.author?.handle === "you");
    if (!note || (await this.find(handle(by), "answer-" + id))) return;
    await elf.react(id, "eyes");
    const context = JSON.stringify({
      by,
      note: display(note.text),
      job: haggle.state.job.title,
      assignedShop: haggle.state.businesses[CALLERS.indexOf(by)]?.name,
      parent: replies.find((m) => m.id === note.replyTo)?.text,
      facts: haggle.current().map((q) => ({
        shop: haggle.state.businesses.find((b) => b.id === q.businessId)?.name,
        complete: comparable(q),
        missing: q.problems.map((p) => p.text),
        extras: q.extras,
      })),
    });
    const strategy = note.labels["strategy"];
    let text =
      strategy === "private"
        ? "I’ll keep rival prices out of the remaining callback scripts."
        : strategy === "match"
          ? "We’ll only ask for a match when another elf has verified a lower, comparable total."
          : "";
    if (!text) {
      const response =
        this.channel === "practice"
          ? ""
          : plain(await answerNote(context).catch(() => "")).trim();
      text =
        response &&
        response.length <= 420 &&
        !amountsIn(response).length &&
        !/\d|https?:|www\./i.test(response)
          ? response
          : "I’ve read your note. The call scripts are unchanged.";
    }
    await elf.reply(id, {
      id: "answer-" + id,
      text,
      labels: { by, about: "Reply to you" },
    });
  }

  /** Reports land before the elves claim their reviews. Calls never wait on a model to hang up. */
  update(haggle: Haggle, force = false): void {
    const state = haggle.state;
    const posts = postsFor(state);
    const fresh = posts.filter((p) => !this.done.has(p.id));
    const waiting = state.plans.some((p) => p.state === "calling")
      ? []
      : state.plans.filter(
          (p) => p.kind === "bargain" && p.state === "waiting",
        );
    const revision = digest([
      state.job.id,
      posts.map((p) => p.id),
      waiting.map((p) => p.id),
      state.direction?.id,
    ]);
    if (!force && revision === this.revision && !fresh.length) return;
    this.revision = revision;
    const generation = ++this.generation;
    for (const post of fresh) this.done.add(post.id);
    const snapshot = structuredClone(state);
    if (waiting.length) haggle.beginReview();
    else if (haggle.reviewing) haggle.finishReview(new Map());
    this.queue = this.queue.then(async () => {
      try {
        const root = await this.root(snapshot);
        await Promise.all(fresh.map((post) => this.pin(snapshot, post, root)));
        if (generation !== this.generation) return;
        // The reviewer must also explain a round in which nobody could quote a full price.
        if (
          waiting.length ||
          (snapshot.records.length &&
            !snapshot.plans.some(
              (p) => p.state === "calling" || p.state === "waiting",
            ))
        ) {
          await this.review(haggle, root, generation);
        }
        this.failed = false;
      } catch (error) {
        for (const post of fresh) this.done.delete(post.id);
        if (generation === this.generation) {
          this.failed = true;
          haggle.finishReview(new Map());
        }
        console.error("Crew board sync failed:", error);
      }
    });
  }

  /** Drain already scheduled reports before closing or moving a local desk. */
  async flush() {
    await this.queue;
  }

  /** Resolve each peer's own durable report ID, never a price parsed from a comment. */
  private async review(haggle: Haggle, root: string, generation: number) {
    const state = haggle.state;
    const reports = new Map<string, string>();
    for (const quote of haggle.current()) {
      const record = state.records.findLast(
        (r) =>
          r.businessId === quote.businessId &&
          r.reached &&
          !r.slips.length &&
          state.plans.some((p) => p.id === r.planId && p.state === "done"),
      );
      if (!record || !quote.proof) continue;
      const id = await this.find(
        handle(callerFor(state, record.businessId)),
        record.planId,
      );
      if (id) reports.set(record.businessId, id);
    }

    const review = await this.crew.compare(haggle, reports, root);
    const direction = state.direction;
    if (generation !== this.generation) return;
    const peers = !direction?.privatePrices ? review.reviewed : [];
    const decisions = new Map<string, string>();
    for (const plan of state.plans.filter(
      (p) => p.kind === "bargain" && p.state === "waiting",
    )) {
      const by = callerFor(state, plan.businessId);
      const elf = this.team.as(handle(by));
      const shop = state.businesses.find((b) => b.id === plan.businessId)!;
      if (generation !== this.generation) return;
      const own = haggle.current().find((q) => q.businessId === shop.id)!;
      // The elf holding the lower offer hands the review to the shop's caller.
      const lead = findLeverage(own, peers);
      const sender = this.team.as(
        lead ? handle(callerFor(state, lead.fromBusinessId)) : "haggle-bells",
      );
      const key = digest([
        plan.id,
        [...reports],
        direction?.id,
        state.records.length,
        lead?.fromBusinessId,
      ]);
      const { task } = await sender.tasks.create(this.channel + "/reviews", {
        id: "review-" + key,
        text: "Check peer offers and missing items for " + plain(shop.name),
        labels: { job: state.job.id, elf: by, step: "callback" },
        needs: [review.id],
      });
      if (task.task?.state === "completed") {
        if (lead && task.task.result === reports.get(lead.fromBusinessId))
          decisions.set(shop.id, lead.fromBusinessId);
        continue;
      }
      const claim = await elf.tasks.claim(task.id, { lease: 30 });
      try {
        const { replies } = await elf.thread(root);
        const best = findLeverage(
          own,
          peers.filter((q) =>
            replies.some(
              (m) => !m.deleted && m.id === reports.get(q.businessId),
            ),
          ),
        );
        const source = best && reports.get(best.fromBusinessId);
        const gaps = own.problems.flatMap((p) => p.ask ?? []);
        const text = [
          best
            ? callerFor(state, best.fromBusinessId) +
              " got " +
              dollars(best.cents) +
              ". I’ll ask " +
              shop.name +
              " to match or beat it."
            : "I’ll ask " +
              shop.name +
              " about discounts without quoting another shop.",
          ...gaps.map((question) => "First check: " + question),
        ].join("\n");
        if (source) await elf.react(source, "eyes");
        await elf.reply(source ?? direction?.id ?? root, {
          id: "brief-" + key,
          text: plain(text),
          labels: {
            by,
            about: "Callback plan · " + plain(shop.name).slice(0, 120),
          },
        });
        // The task result is a reference to the evidence, never free-form price text.
        await claim.complete(source || "no-peer");
        if (best && source) decisions.set(shop.id, best.fromBusinessId);
      } catch (error) {
        await claim.release().catch(() => {});
        throw error;
      }
    }
    if (generation === this.generation) haggle.finishReview(decisions);
  }

  async posts(jobId: string): Promise<ViewPost[]> {
    const root = await this.find(null, jobId);
    if (!root) return [];
    const { replies } = await this.team.thread(root);
    return replies.flatMap(
      ({ id, author: actor, text, labels, reactions, replyTo, deleted }) => {
        const by = author(actor?.handle ?? "");
        if (!by || deleted) return [];
        const readers = (reactions["eyes"] ?? []).flatMap(
          (actor) => author(actor.split(":").at(-1)!) ?? [],
        );
        return [
          {
            id,
            by,
            about: labels["about"] ?? "",
            text: display(text),
            readers,
            ...(replyTo ? { replyTo } : {}),
            ...(labels["stamp"] ? { stamp: labels["stamp"] as Stamp } : {}),
          },
        ];
      },
    );
  }

  private async pin(state: State, post: Post, root: string): Promise<void> {
    const by = handle(post.by);
    const existing = await this.find(by, post.id);
    const labels = {
      by: post.by,
      about: post.about.slice(0, 200),
      ...(post.stamp ? { stamp: post.stamp } : {}),
    };
    const id =
      existing ??
      (
        await this.team.as(by).reply(root, {
          id: post.id,
          text: plain(textOf(post, await this.words(state, post))),
          labels,
        })
      ).id;
    if (
      state.records.some(
        (record) => record.planId === post.id && record.kind === "quote",
      )
    ) {
      await this.crew.report(post.id, id);
    }
  }

  /** The caller's own account of the call, if the writer sticks to what was said. */
  private async words(state: State, post: Post): Promise<string | undefined> {
    const record = state.records.find(
      (candidate) => candidate.planId === post.id,
    );

    if (
      this.channel === "practice" ||
      process.env["HAGGLE_PRIVATE_TRANSCRIPTS"] === "yes" ||
      !record?.reached ||
      record.slips.length
    ) {
      return undefined;
    }

    try {
      return checked(await write(transcript(record)), record);
    } catch (error) {
      console.error("Could not sum up a call:", error);

      return undefined;
    }
  }

  private async find(
    by: string | null,
    id: string,
  ): Promise<string | undefined> {
    try {
      return (await (by ? this.team.as(by) : this.team).posted(id)).id;
    } catch (error) {
      if (error instanceof BoardError && error.status === 404) {
        return undefined;
      }

      throw error;
    }
  }
}
