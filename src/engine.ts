import { callFields, type CallFields } from "./brief.ts";
import { auditCall, type Slip } from "./audit.ts";
import { checkBusiness, firstName, planBargain, planQuote } from "./plan.ts";
import { comparable, readQuote } from "./quote.ts";
import type { Business, Caller, CallPlan, Job, Line, Quote } from "./types.ts";

export interface CallRecord {
  planId: string;
  businessId: string;
  kind: CallPlan["kind"];
  lines: Line[];
  slips: Slip[];
  reached: boolean;
}

export interface State {
  job: Job;
  businesses: Business[];
  plans: CallPlan[];
  /** Every quote heard, oldest first. The last one from a business is its current quote. */
  quotes: Quote[];
  records: CallRecord[];
  /** Private fictional shop terms, kept across callbacks and request switches. */
  scenarios?: Record<string, import("./practice.ts").PracticeScript>;
  choice?: string;
  /** Only the strategy control sets this, never the contents of a Board reply. */
  direction?: { id: string; privatePrices: boolean };
}

export type Approval = CallFields &
  Pick<CallPlan, "id" | "opening" | "task"> & { phone: string; seal?: string };

export class NotAllowed extends Error {}

const NO_PRICE =
  "No firm total from the shop. Try again when a person can quote the work.";
const HUNG_UP = "You hung up this call, so nothing said on it counts.";

/**
 * Runs the haggle. It proposes calls and waits: nothing is dialled without an approval for that
 * exact plan, one call runs at a time, and each business hears from us twice at most.
 */
export class Haggle {
  readonly state: State;
  private readonly caller: Caller;
  reviewing = false;
  callProgress: string | undefined;
  // In the agent, only peer reports read through Board can support a callback.
  // The standalone practice page has no backend.
  private shared: Map<string, string> | undefined;

  direct(id: string, privatePrices: boolean) {
    if (this.state.direction && Number(id) <= Number(this.state.direction.id))
      return;
    this.state.direction = { id, privatePrices };
    if (privatePrices) this.finishReview(new Map());
    this.changed(this.state);
  }

  beginReview(): void {
    this.reviewing = true;
    this.shared = new Map();
  }

  finishReview(decisions: Map<string, string> | undefined): void {
    this.shared = decisions;
    this.reviewing = false;
    this.refreshCallbacks();
  }

  private refreshCallbacks(): void {
    const quotes = this.current();
    this.state.plans.forEach((plan, index) => {
      if (plan.kind !== "bargain" || plan.state !== "waiting") return;
      const quote = quotes.find((q) => q.businessId === plan.businessId);
      if (quote) {
        const peers = this.state.direction?.privatePrices
          ? []
          : quotes.filter(
              (q) =>
                !this.shared ||
                this.shared.get(plan.businessId) === q.businessId,
            );
        const next = planBargain(
          this.state.job,
          this.business(plan.businessId),
          quote,
          peers,
          plan.id,
          this.now(),
        );
        if (
          plan.task !== next.task ||
          plan.opening !== next.opening ||
          plan.leverage?.fromBusinessId !== next.leverage?.fromBusinessId
        ) {
          this.state.plans[index] = next;
        }
      }
    });
  }

  private readonly now: () => Date;
  private readonly beforeDial: ((plan: CallPlan) => Promise<void>) | undefined;
  private readonly changed: (state: State) => void;
  /** The call on the phone now, so the owner can hang it up. */
  private hangUps = new Map<string, AbortController>();

  constructor(
    state: State,
    caller: Caller,
    options: {
      now?: () => Date;
      changed?: (state: State) => void;
      beforeDial?: (plan: CallPlan) => Promise<void>;
    } = {},
  ) {
    this.state = state;
    this.caller = caller;
    this.beforeDial = options.beforeDial;
    this.now = options.now ?? (() => new Date());
    this.changed = options.changed ?? (() => {});
  }

  static create(job: Job, businesses: Business[]): State {
    const unique = (values: string[]) => new Set(values).size === values.length;
    if (
      !businesses.length ||
      !unique(businesses.map((b) => b.phone)) ||
      !unique(businesses.map((b) => b.id)) ||
      businesses.some((b) => b.phone === job.callback || b.phone === job.line)
    ) {
      throw new NotAllowed(
        "Use different business main lines, separate from the owner’s numbers.",
      );
    }
    return {
      job,
      businesses,
      plans: businesses.map((business) =>
        planQuote(job, business, `${job.id}-quote-${business.id}`),
      ),
      quotes: [],
      records: [],
    };
  }

  static resume(saved: State): void {
    // A restart cannot tell how a running call ended, so it is never quietly dialled again.
    for (const plan of saved.plans.filter(
      (candidate) => candidate.state === "calling",
    )) {
      plan.state = "failed";
      plan.failure = "error";
      plan.note =
        "Haggle Bells restarted during this call. Check your call history.";
    }

    // Refresh unapproved scripts only. Older boards may contain an unanswered
    // transfer saved as a quote with no price.
    for (const plan of saved.plans.filter((p) => p.kind === "quote")) {
      const empty = saved.quotes.find(
        (q) => q.businessId === plan.businessId && q.total === undefined,
      );
      if (
        plan.state === "done" &&
        empty &&
        !saved.plans.some(
          (p) => p.businessId === plan.businessId && p.kind === "bargain",
        )
      ) {
        plan.state = "failed";
        plan.failure = "no_price";
        plan.note = NO_PRICE;
        saved.quotes = saved.quotes.filter((q) => q !== empty);
      }
    }
  }

  // Only the owner's reviewed first round is queued. A restart discards all pending approvals.
  private queue: Approval[] = [];

  get queued(): string[] {
    return this.queue.map((call) => call.id);
  }

  async collect(calls: Approval[]): Promise<void> {
    const waiting = this.state.plans.filter(
      (p) =>
        p.kind === "quote" && p.state === "waiting" && !p.id.endsWith("-again"),
    );
    if (
      !waiting.length ||
      waiting.length !== calls.length ||
      this.state.plans.some((p) => p.state === "calling")
    ) {
      throw new NotAllowed("The call list changed. Review it again.");
    }
    const numbers = new Set<string>();
    for (const [index, plan] of waiting.entries()) {
      const seen = calls[index];
      const phone = this.business(plan.businessId).phone;
      if (
        !seen ||
        seen.id !== plan.id ||
        seen.phone !== phone ||
        seen.opening !== plan.opening ||
        seen.task !== plan.task ||
        JSON.stringify(callFields.parse(seen)) !==
          JSON.stringify(callFields.parse(plan)) ||
        numbers.has(phone)
      ) {
        throw new NotAllowed(
          "Check the shop numbers and call instructions again.",
        );
      }
      numbers.add(phone);
    }

    this.queue = calls.slice();
    try {
      while (this.queue.length) {
        const seen = this.queue.shift()!;
        const plan = this.plan(seen.id);
        if (plan.state === "skipped") continue;
        await this.approve(plan.id, seen);
        // Do not start another call if we lost contact with the gateway or the owner stopped us.
        if (
          plan.state === "failed" &&
          plan.failure !== "no_answer" &&
          plan.failure !== "no_price" &&
          plan.failure !== "shutdown" &&
          plan.failure !== "voicemail"
        )
          break;
      }
    } finally {
      this.queue = [];
      this.changed(this.state);
    }
  }

  /** What the owner saw on screen comes back with the approval, so a changed plan is never dialled. */
  async approve(
    planId: string,
    seen: CallFields & { opening: string; task: string; phone?: string },
  ): Promise<void> {
    const plan = this.plan(planId);

    if (plan.state !== "waiting" || this.state.choice) {
      throw new NotAllowed("That call is not waiting for approval.");
    }

    if (plan.kind === "bargain") {
      if (
        this.state.plans.some(
          (other) => other.kind === "quote" && other.state === "waiting",
        )
      ) {
        throw new NotAllowed("Finish or drop the remaining quote calls first.");
      }
      if (this.reviewing)
        throw new NotAllowed(
          "The elves are checking the board. Review the callback in a moment.",
        );
      this.refreshCallbacks();
      if (this.plan(planId) !== plan)
        throw new NotAllowed("The offer changed. Review the callback again.");
    }

    const sameFields =
      JSON.stringify(callFields.parse(seen)) ===
      JSON.stringify(callFields.parse(plan));
    if (
      seen.phone !== this.business(plan.businessId).phone ||
      plan.phone !== seen.phone ||
      seen.opening !== plan.opening ||
      seen.task !== plan.task ||
      !sameFields
    ) {
      throw new NotAllowed(
        "The plan changed since it was shown. Look at it again.",
      );
    }

    if (this.state.plans.some((other) => other.state === "calling")) {
      throw new NotAllowed("Another call is still going.");
    }

    const business = this.business(plan.businessId);
    checkBusiness(business);
    if (
      business.phone === this.state.job.callback ||
      business.phone === this.state.job.line ||
      this.state.businesses.some(
        (b) => b !== business && b.phone === business.phone,
      )
    ) {
      throw new NotAllowed("Check this duplicate or private phone number.");
    }
    const record: CallRecord = {
      planId,
      businessId: business.id,
      kind: plan.kind,
      lines: [],
      slips: [],
      reached: false,
    };
    plan.state = "calling";
    this.state.records.push(record);
    this.changed(this.state);
    const hangUp = new AbortController();
    this.hangUps.set(planId, hangUp);

    try {
      // The server commits "calling" and claims the matching Board task before any gateway request.
      if (this.beforeDial) await this.beforeDial(plan);
      hangUp.signal.throwIfAborted();
      const result = await this.caller.call(
        plan,
        business,
        (line, index = record.lines.length) => {
          record.lines[index] = line;
          this.changed(this.state);
        },
        this.state.job,
        hangUp.signal,
        (message) => {
          this.callProgress = message;
          this.changed(this.state);
        },
      );

      record.lines = result.lines;
      record.reached = result.reached;
      record.slips = auditCall(plan, result.lines, firstName(this.state.job));
      plan.state = result.reached && !hangUp.signal.aborted ? "done" : "failed";

      if (hangUp.signal.aborted) {
        // Half a call is not a quote, so nothing said on it counts.
        plan.failure = "stopped";
        plan.note = HUNG_UP;
      } else if (result.interruption || result.unconfirmed) {
        plan.state = "failed";
        plan.failure = result.unconfirmed ? "error" : result.interruption!;
        plan.note = result.unconfirmed
          ? "DIGITS could not confirm hangup. Check call history before retrying."
          : result.interruption === "shutdown"
            ? "DIGITS restarted during this call. A new call needs your approval."
            : "Reached voicemail. No live quote.";
      } else if (!result.reached) {
        plan.failure = "no_answer";
        plan.note = "Nobody picked up.";
      } else if (record.slips.length) {
        // A price won with a slip was not won honestly, so it does not count.
        plan.note =
          "The assistant broke a rule on this call, so its result is set aside.";
      } else {
        const quote = readQuote(this.state.job, business, result, this.now());
        const availability = result.findings["earliest_time"]?.trim();
        const spoken = result.lines.filter(
          (line) => line.speaker === "business",
        );
        const slot =
          availability &&
          availability.length >= 3 &&
          spoken.find(
            (line) =>
              line.text.toLowerCase().includes(availability.toLowerCase()) &&
              !/\b(?:not|no|unavailable|can’t|can't|maybe|unsure)\b/i.test(
                line.text,
              ),
          );
        if (slot) quote.availability = slot.text;
        if (quote.problems.length && !quote.detail) {
          const detail = spoken.findLast((line) =>
            /\b(?:fees?|tax|labor|installation|includ\w*|parts|extra|excluded|we’ll see|we'll see)\b/i.test(
              line.text,
            ),
          );
          if (detail) quote.detail = detail.text;
        }
        if (plan.kind === "quote" && quote.total === undefined) {
          plan.state = "failed";
          plan.failure = "no_price";
          const issue = quote.problems[0];
          plan.note =
            issue && issue.code !== "no_total" ? issue.text : NO_PRICE;
        } else {
          this.keep(plan, quote);
        }
      }
    } catch (error) {
      plan.state = "failed";
      plan.failure = hangUp.signal.aborted ? "stopped" : "error";
      plan.note = hangUp.signal.aborted
        ? HUNG_UP
        : error instanceof Error
          ? error.message
          : "The call failed.";
    } finally {
      this.callProgress = undefined;
      this.hangUps.delete(planId);
    }

    this.next();
    this.changed(this.state);
  }

  /**
   * Gives calls that still wait for approval the wording this version uses. Nothing is approved or
   * dialled by it: the owner sees the new words on the card and approves those.
   */
  reword(): void {
    const { job, plans } = this.state;

    plans.forEach((plan, index) => {
      if (plan.state !== "waiting") {
        return;
      }

      const business = this.business(plan.businessId);
      const quote = this.current().find(
        (candidate) => candidate.businessId === plan.businessId,
      );

      if (plan.kind === "quote") {
        plans[index] = planQuote(job, business, plan.id);
      } else if (quote) {
        plans[index] = planBargain(
          job,
          business,
          quote,
          this.state.direction?.privatePrices ? [] : this.current(),
          plan.id,
          this.now(),
        );
      }
    });
    this.changed(this.state);
  }

  /** Ends the call on the phone now. Only the owner's button does this. */
  hangUp(planId: string): void {
    const hangUp = this.hangUps.get(planId);

    if (this.plan(planId).state !== "calling" || !hangUp) {
      throw new NotAllowed("That call is not on the phone.");
    }

    this.queue = [];
    hangUp.abort();
  }

  skip(planId: string): void {
    const plan = this.plan(planId);

    if (plan.state !== "waiting") {
      throw new NotAllowed("That call is not waiting.");
    }

    this.queue = this.queue.filter((call) => call.id !== planId);
    plan.state = "skipped";
    this.next();
    this.changed(this.state);
  }

  /** One more try when nobody picked up. It is a new plan, so it needs its own approval. */
  retry(planId: string): void {
    const plan = this.plan(planId);

    if (
      this.state.choice ||
      this.state.plans.some((p) => p.state === "calling") ||
      plan.state !== "failed" ||
      plan.id.endsWith("-again")
    ) {
      throw new NotAllowed("That call cannot be tried again.");
    }

    const { note: _, failure: _failure, ...rest } = plan;
    const id = `${plan.id}-again`;

    if (this.state.plans.some((other) => other.id === id)) {
      throw new NotAllowed("That call was already tried again.");
    }

    this.state.plans.push(
      plan.kind === "quote"
        ? planQuote(this.state.job, this.business(plan.businessId), id)
        : { ...rest, id, state: "waiting" },
    );
    this.changed(this.state);
  }

  /** Marks the owner's pick. It books nothing and calls nobody. */
  choose(businessId: string): void {
    if (
      this.state.plans.some(
        (p) =>
          p.state === "calling" ||
          (p.kind === "quote" && p.state === "waiting"),
      )
    ) {
      throw new NotAllowed(
        "Finish or drop the remaining first calls before picking a shop.",
      );
    }
    if (
      !this.current().some(
        (quote) =>
          quote.businessId === businessId && comparable(quote, this.now()),
      )
    ) {
      throw new NotAllowed("There is no complete quote from them to choose.");
    }

    this.state.choice = businessId;
    for (const plan of this.state.plans) {
      if (plan.state === "waiting") plan.state = "skipped";
    }
    this.changed(this.state);
  }

  current(): Quote[] {
    return this.state.businesses.flatMap(
      (business) =>
        this.state.quotes.filter((q) => q.businessId === business.id).at(-1) ??
        [],
    );
  }

  first(businessId: string): Quote | undefined {
    return this.state.quotes.find((quote) => quote.businessId === businessId);
  }

  private keep(plan: CallPlan, quote: Quote): void {
    const before = this.current().find(
      (old) => old.businessId === quote.businessId,
    );

    // A declined discount preserves the previous offer. A withdrawal or inspection
    // condition leaves the old price in history, out of the current matching pool.
    const withdrawn = quote.problems.some(
      (p) => p.code === "withdrawn" || p.code === "needs_inspection",
    );
    if (
      plan.kind === "bargain" &&
      quote.total === undefined &&
      before &&
      !withdrawn
    ) {
      const includes = { ...before.includes };

      for (const [key, answer] of Object.entries(quote.includes)) {
        if (answer !== "unknown") {
          includes[key] = answer;
        }
      }

      const cleared = before.problems.filter(
        (p) => p.code !== "unclear" && p.code !== "left_out",
      );
      const open = this.state.job.scope.flatMap((item) => {
        if (includes[item.key] === "yes") return [];
        const source = quote.includes[item.key] === "unknown" ? before : quote;
        return source.problems.filter(
          (p) =>
            (p.code === "unclear" || p.code === "left_out") &&
            p.text.includes(item.label),
        );
      });
      this.state.quotes.push({
        ...before,
        extras: { ...before.extras, ...quote.extras },
        includes,
        ...(quote.detail ? { detail: quote.detail } : {}),
        ...(quote.availability ? { availability: quote.availability } : {}),
        problems: [...cleared, ...open],
        callId: quote.callId,
      });

      return;
    }

    this.state.quotes.push({
      ...(before?.availability ? { availability: before.availability } : {}),
      ...quote,
      extras: { ...before?.extras, ...quote.extras },
    });
  }

  private next(): void {
    const { plans, job } = this.state;

    const quotes = this.current();

    if (
      plans.some(
        (plan) =>
          plan.kind === "quote" &&
          (plan.state === "waiting" || plan.state === "calling"),
      )
    )
      return;
    this.refreshCallbacks();
    for (const quote of quotes) {
      if (
        quote.total === undefined ||
        !quote.proof ||
        plans.some(
          (plan) =>
            plan.kind === "bargain" && plan.businessId === quote.businessId,
        )
      )
        continue;
      const business = this.business(quote.businessId);
      plans.push(
        planBargain(
          job,
          business,
          quote,
          this.shared || this.state.direction?.privatePrices ? [] : quotes,
          `${job.id}-bargain-${business.id}`,
          this.now(),
        ),
      );
    }
  }

  private plan(id: string): CallPlan {
    const plan = this.state.plans.find((candidate) => candidate.id === id);

    if (!plan) {
      throw new NotAllowed("No such call.");
    }

    return plan;
  }

  private business(id: string): Business {
    const business = this.state.businesses.find(
      (candidate) => candidate.id === id,
    );

    if (!business) {
      throw new NotAllowed("No such business.");
    }

    return business;
  }
}
