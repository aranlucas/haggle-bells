import { callFields, type CallFields } from "./brief.ts";
import { auditCall, type Slip } from "./audit.ts";
import { firstName, planBargain, planQuote } from "./plan.ts";
import { comparable, readQuote } from "./quote.ts";
import type { Business, Caller, CallPlan, Job, Line, Quote } from "./types.ts";

export interface CallRecord { planId: string; businessId: string; kind: CallPlan["kind"]; lines: Line[]; slips: Slip[]; reached: boolean }

export interface State {
  job: Job;
  businesses: Business[];
  plans: CallPlan[];
  /** Every quote heard, oldest first. The last one from a business is its current quote. */
  quotes: Quote[];
  records: CallRecord[];
  choice?: string;
}

export class NotAllowed extends Error {}

const HUNG_UP = "You hung up this call, so nothing said on it counts.";

/**
 * Runs the haggle. It proposes calls and waits: nothing is dialled without an approval for that
 * exact plan, one call runs at a time, and each business hears from us twice at most.
 */
export class Haggle {
  readonly state: State;
  private readonly caller: Caller;
  private readonly now: () => Date;
  private readonly changed: (state: State) => void;
  /** The call on the phone now, so the owner can hang it up. */
  private hangUps = new Map<string, AbortController>();

  constructor(state: State, caller: Caller, options: { now?: () => Date; changed?: (state: State) => void } = {}) {
    this.state = state;
    this.caller = caller;
    this.now = options.now ?? (() => new Date());
    this.changed = options.changed ?? (() => {});
  }

  static create(job: Job, businesses: Business[]): State {
    return {
      job,
      businesses,
      plans: businesses.map((business) => planQuote(job, business, `${job.id}-quote-${business.id}`)),
      quotes: [],
      records: [],
    };
  }

  /** What the owner saw on screen comes back with the approval, so a changed plan is never dialled. */
  async approve(planId: string, seen: CallFields & { opening: string; task: string }): Promise<void> {
    const plan = this.plan(planId);

    if (plan.state !== "waiting") {
      throw new NotAllowed("That call is not waiting for approval.");
    }

    const sameFields = JSON.stringify(callFields.parse(seen)) === JSON.stringify(callFields.parse(plan));
    if (seen.opening !== plan.opening || seen.task !== plan.task || !sameFields) {
      throw new NotAllowed("The plan changed since it was shown. Look at it again.");
    }

    if (this.state.plans.some((other) => other.state === "calling")) {
      throw new NotAllowed("Another call is still going.");
    }

    const business = this.business(plan.businessId);
    const record: CallRecord = { planId, businessId: business.id, kind: plan.kind, lines: [], slips: [], reached: false };
    plan.state = "calling";
    this.state.records.push(record);
    this.changed(this.state);
    const hangUp = new AbortController();
    this.hangUps.set(planId, hangUp);

    try {
      const result = await this.caller.call(plan, business, (line) => {
        record.lines.push(line);
        this.changed(this.state);
      }, this.state.job, hangUp.signal);

      record.lines = result.lines;
      record.reached = result.reached;
      record.slips = auditCall(plan, result.lines, firstName(this.state.job));
      plan.state = result.reached && !hangUp.signal.aborted ? "done" : "failed";

      if (hangUp.signal.aborted) {
        // Half a call is not a quote, so nothing said on it counts.
        plan.note = HUNG_UP;
      } else if (!result.reached) {
        plan.note = "Nobody picked up.";
      } else if (record.slips.length) {
        // A price won with a slip was not won honestly, so it does not count.
        plan.note = "The assistant broke a rule on this call, so its result is set aside.";
      } else {
        this.keep(plan, readQuote(this.state.job, business, result, this.now()));
      }
    } catch (error) {
      plan.state = "failed";
      plan.note = hangUp.signal.aborted ? HUNG_UP : error instanceof Error ? error.message : "The call failed.";
    } finally {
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
      const quote = this.current().find((candidate) => candidate.businessId === plan.businessId);

      if (plan.kind === "quote") {
        plans[index] = planQuote(job, business, plan.id);
      } else if (quote) {
        plans[index] = planBargain(job, business, quote, this.current(), plan.id, this.now());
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

    hangUp.abort();
  }

  skip(planId: string): void {
    const plan = this.plan(planId);

    if (plan.state !== "waiting") {
      throw new NotAllowed("That call is not waiting.");
    }

    plan.state = "skipped";
    this.next();
    this.changed(this.state);
  }

  /** One more try when nobody picked up. It is a new plan, so it needs its own approval. */
  retry(planId: string): void {
    const plan = this.plan(planId);

    if (plan.state !== "failed" || plan.id.endsWith("-again")) {
      throw new NotAllowed("That call cannot be tried again.");
    }

    const { note: _, ...rest } = plan;
    const id = `${plan.id}-again`;

    if (this.state.plans.some((other) => other.id === id)) {
      throw new NotAllowed("That call was already tried again.");
    }

    this.state.plans.push({ ...rest, id, state: "waiting" });
    this.changed(this.state);
  }

  /** Marks the owner's pick. It books nothing and calls nobody. */
  choose(businessId: string): void {
    if (!this.current().some((quote) => quote.businessId === businessId && comparable(quote, this.now()))) {
      throw new NotAllowed("There is no complete quote from them to choose.");
    }

    this.state.choice = businessId;
    this.changed(this.state);
  }

  current(): Quote[] {
    return this.state.businesses.flatMap((business) => this.state.quotes.filter((q) => q.businessId === business.id).at(-1) ?? []);
  }

  first(businessId: string): Quote | undefined {
    return this.state.quotes.find((quote) => quote.businessId === businessId);
  }

  private keep(plan: CallPlan, quote: Quote): void {
    const before = this.current().find((old) => old.businessId === quote.businessId);

    // "No" on a callback leaves the earlier quote standing, unless they cleared something up.
    if (plan.kind === "bargain" && quote.total === undefined && before) {
      const includes = { ...before.includes };

      for (const [key, answer] of Object.entries(quote.includes)) {
        if (answer !== "unknown") {
          includes[key] = answer;
        }
      }

      const labels = this.state.job.scope;
      const cleared = before.problems.filter((problem) => problem.code !== "unclear" && problem.code !== "left_out");
      const open = labels.flatMap((item) =>
        includes[item.key] === "yes"
          ? []
          : before.problems.filter((problem) => problem.text.includes(item.label)),
      );
      this.state.quotes.push({ ...before, extras: { ...before.extras, ...quote.extras }, includes, problems: [...cleared, ...open], callId: quote.callId });

      return;
    }

    this.state.quotes.push({ ...quote, extras: { ...before?.extras, ...quote.extras } });
  }

  private next(): void {
    const { plans, job } = this.state;

    const quotes = this.current();

    if (plans.some((plan) => plan.kind === "bargain")) {
      // A price won on the last callback is real leverage for the next one.
      plans.forEach((plan, index) => {
        const quote = quotes.find((candidate) => candidate.businessId === plan.businessId);

        if (plan.kind === "bargain" && plan.state === "waiting" && quote) {
          plans[index] = planBargain(job, this.business(plan.businessId), quote, quotes, plan.id, this.now());
        }
      });

      return;
    }

    if (plans.some((plan) => plan.state === "waiting" || plan.state === "calling")) {
      return;
    }

    for (const quote of quotes) {
      const business = this.business(quote.businessId);
      plans.push(planBargain(job, business, quote, quotes, `${job.id}-bargain-${business.id}`, this.now()));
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
    const business = this.state.businesses.find((candidate) => candidate.id === id);

    if (!business) {
      throw new NotAllowed("No such business.");
    }

    return business;
  }
}
