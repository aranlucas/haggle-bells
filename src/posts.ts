import type { CallRecord, State } from "./engine.ts";
import { amountsIn, dollars } from "./money.ts";
import { comparable } from "./quote.ts";
import type { CallPlan, Quote } from "./types.ts";

/** "nice" is a complete quote, "check" needs a second look, "none" is a call that got nowhere. */
export type Stamp = "nice" | "check" | "none";

/** One finished call, written up for the board by the caller who made it. */
export interface Post {
  id: string;
  by: string;
  about: string;
  stamp?: Stamp;
  headline: string;
  points: string[];
}

/** A post as the page shows it: plain words, its first line the headline. */
export interface ViewPost {
  id: string;
  by: string;
  about: string;
  stamp?: Stamp;
  text: string;
  replyTo?: string;
  readers?: string[];
}

/** Every shop gets its own caller, and the callers sign their posts. */
export const CALLERS = ["Tinsel", "Nutmeg", "Figgy", "Jingle", "Pudding"];
export const HOST = "Haggle Bells";

export const callerFor = (state: State, businessId: string) =>
  CALLERS[
    state.businesses.findIndex((business) => business.id === businessId) %
      CALLERS.length
  ] ?? HOST;

export function textOf(post: Post, words?: string): string {
  return [post.headline, ...(words ? [words] : []), ...post.points].join("\n");
}

function headline(
  plan: CallPlan,
  quote: Quote,
  before: Quote | undefined,
): string {
  if (quote.total === undefined) {
    return "No firm price yet";
  }

  if (plan.kind === "bargain" && before?.total !== undefined) {
    return quote.total < before.total
      ? `Down to ${dollars(quote.total)} from ${dollars(before.total)}`
      : quote.total > before.total
        ? `Updated to ${dollars(quote.total)} from ${dollars(before.total)}`
        : `Still ${dollars(quote.total)}`;
  }

  return comparable(quote, new Date(quote.heardAt))
    ? `${dollars(quote.total)} for the whole job`
    : `${dollars(quote.total)}, but check it twice`;
}

function postFor(state: State, plan: CallPlan, record: CallRecord): Post {
  const { businesses, plans, quotes, records } = state;
  const post = {
    id: plan.id,
    by: callerFor(state, plan.businessId),
    about: `${plan.kind === "bargain" ? "Called back" : "Called"} ${businesses.find((business) => business.id === plan.businessId)?.name ?? "a shop"}`,
  };

  if (plan.state === "failed" || !record.reached) {
    const headlines = {
      no_price: "No firm price yet",
      shutdown: "Gateway restarted",
      voicemail: "Voicemail",
      no_answer: "No answer",
      stopped: "Stopped by owner",
      error: "Call interrupted",
    };
    return {
      ...post,
      ...(plan.failure === "error"
        ? {
            about: post.about.replace(
              /^Called(?: back)? /,
              "Call attempt for ",
            ),
          }
        : {}),
      stamp: "none",
      headline: headlines[plan.failure ?? "error"],
      points: plan.note ? [plan.note] : [],
    };
  }

  if (record.slips.length) {
    return {
      ...post,
      stamp: "check",
      headline: "This one doesn't count",
      points: record.slips.map((slip) => `Rule broken: ${slip.why}`),
    };
  }

  // Each clean call that got through left exactly one quote, in the same order.
  const clean = records.filter(
    (other) =>
      other.businessId === plan.businessId &&
      other.reached &&
      !other.slips.length &&
      plans.find((candidate) => candidate.id === other.planId)?.state ===
        "done",
  );
  const heard = quotes.filter((quote) => quote.businessId === plan.businessId);
  const at = clean.indexOf(record);
  const quote = heard[at];

  if (!quote) {
    return {
      ...post,
      stamp: "none",
      headline: "No quote from this call",
      points: [],
    };
  }

  // Only what the caller really said, about a quote the plan really allowed.
  const used = plan.leverage?.cents;
  const mentioned =
    used !== undefined &&
    record.lines.some(
      (line) => line.speaker === "agent" && amountsIn(line.text).includes(used),
    );

  return {
    ...post,
    stamp: comparable(quote, new Date(quote.heardAt)) ? "nice" : "check",
    headline: headline(plan, quote, heard[at - 1]),
    points: [
      ...(mentioned
        ? [
            `I told them about a ${state.businesses.some((s) => s.evidence?.kind === "fixture") ? "simulated" : "real"} ${dollars(used)} quote from another shop.`,
          ]
        : []),
      ...(quote.proof ? [`They said: "${quote.proof}"`] : []),
      // With no total there is nothing yet for the rest of the fine print to be about.
      ...(quote.total === undefined
        ? quote.problems.filter((problem) => problem.code === "no_total")
        : quote.problems
      ).map((problem) => problem.text),
    ],
  };
}

/** What the callers have to report so far, oldest first. */
export function postsFor(state: State): Post[] {
  const { businesses, plans, quotes, records, choice } = state;
  const posts = records.flatMap((record) => {
    const plan = plans.find((candidate) => candidate.id === record.planId);

    return plan && (plan.state === "done" || plan.state === "failed")
      ? [postFor(state, plan, record)]
      : [];
  });

  if (
    !posts.length ||
    plans.some((plan) => plan.state === "waiting" || plan.state === "calling")
  ) {
    return posts;
  }

  const current = businesses.flatMap(
    ({ id }) => quotes.filter((quote) => quote.businessId === id).at(-1) ?? [],
  );
  const named = (quote: Quote) =>
    businesses.find((business) => business.id === quote.businessId)?.name ??
    "a shop";
  const best = current
    .filter((quote) => comparable(quote))
    .sort((a, b) => a.total - b.total)[0];
  const picked = current.find((quote) => quote.businessId === choice);
  const interrupted = plans.some(
    (p) =>
      (p.failure === "shutdown" || p.failure === "error") &&
      !plans.some(
        (retry) => retry.id === p.id + "-again" && retry.state === "done",
      ),
  );
  posts.push({
    // A retry finishes the calls once more, so it gets a fresh wrap-up.
    id: `${state.job.id}-wrap-${posts.length}`,
    by: HOST,
    about: interrupted ? "Round interrupted" : "All calls done",
    headline: best
      ? `Best full price: ${dollars(best.total)}`
      : interrupted
        ? "No complete quote yet"
        : "Nobody gave a full price",
    points: best
      ? [`That's ${named(best)}. Your turn to pick.`]
      : interrupted
        ? ["Check DIGITS history before approving a retry."]
        : ["You can try again another day."],
  });

  if (picked?.total !== undefined) {
    posts.push({
      id: `${state.job.id}-pick-${picked.businessId}-${picked.total}`,
      by: HOST,
      about: "Your pick",
      headline: `${named(picked)}, ${dollars(picked.total)}`,
      points: ["Nothing is booked. Calling back to say yes is yours to do."],
    });
  }

  return posts;
}

const RIVALS =
  /\b(another|other|different|rival|compet\w*|elsewhere|lower|cheaper|match\w*|beat\w*|undercut\w*)\b/i;

/** What the writer gets to see of a call. */
export function transcript(record: CallRecord): string {
  return record.lines
    .map(
      (line) =>
        `${line.speaker === "agent" ? "Caller" : "Shop"}: ${line.text.replace(/\s+/g, " ")}`,
    )
    .join("\n")
    .slice(0, 12_000);
}

/**
 * The writer is a model that just read a stranger's words, so its text is checked like theirs:
 * plain words only, no links or tags, no price that nobody said on this call, and nothing about
 * rival offers. Whether one was used is a fact, so the post says it from the plan instead.
 */
export function checked(words: string, record: CallRecord): string | undefined {
  const plain = words
    .replace(/\s+/g, " ")
    .replace(/[<>`*_#[\]@|\\]/g, "")
    .trim();
  const said = new Set(record.lines.flatMap((line) => amountsIn(line.text)));

  if (
    !plain ||
    plain.length > 500 ||
    RIVALS.test(plain) ||
    /https?:|www\.|\d{3}[ .-]?\d{4}/i.test(plain) ||
    amountsIn(plain).some((cents) => !said.has(cents))
  ) {
    return undefined;
  }

  return plain;
}
