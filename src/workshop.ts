import { missing, scopeFor, type Draft } from "./intake.ts";
import { dollars, firmAmount } from "./money.ts";
import { comparable } from "./quote.ts";
import type { Business, Quote, Job, Line } from "./types.ts";
import type { Research } from "./shortlist.ts";

export const COORDINATOR = "Pip";
export const RESEARCHER = "Holly";
export const REVIEWER = "Clove";

export interface Ticket {
  id: string;
  result: string;
  by: string;
  step: "scope" | "research" | "compare";
  summary: string;
}

/** One durable workspace, with a new revision on each change before the phones open. */
export interface Work {
  id: string;
  revision: string;
  draft: Draft;
  phase: "details" | "researching" | "shortlist" | "ready";
  scopeTask?: Ticket;
  researchTask?: Ticket;
  result?: Research;
  warning?: string;
  needsAnswer?: boolean;
}

export function scopeSummary(draft: Draft) {
  const gaps = missing(draft);
  const what =
    draft.kind === "pads"
      ? [draft.vehicle, draft.axle, "brake pads"].filter(Boolean).join(" · ")
      : draft.work;
  if (gaps.length)
    return [what, "Still need " + gaps.join(", ") + "."]
      .filter(Boolean)
      .join(". ");
  const { request, scope, extras } = scopeFor(draft);
  const include = scope
    .filter((item) => item.key === "fees_tax" || !request.includes(item.label))
    .map((item) => item.label);
  return [
    request + " · " + draft.area,
    "Include " + include.join(", ") + ".",
    ...(extras?.length
      ? ["Price separately — " + extras.map((e) => e.label).join(", ") + "."]
      : []),
  ].join(" ");
}

export function researchSummary(result: Research) {
  const count = result.shops.length;
  const where =
    result.mode === "fixture"
      ? "fictional listings"
      : result.mode === "owner"
        ? "your main lines"
        : "shop pages";
  const found = count
    ? `${count} from ${where} — ` +
      result.shops.map((s) => s.name).join(", ") +
      "."
    : "No qualifying shops.";
  const ranking =
    result.ranking === "pinecone"
      ? "Pinecone ranked the search results before page checks."
      : result.ranking === "fallback"
        ? "Pinecone unavailable. Used the original search order."
        : "";
  return [
    found,
    ranking,
    result.skipped.length ? `Skipped ${result.skipped.length}.` : "",
    result.issue,
  ]
    .filter(Boolean)
    .join(" ");
}

export interface Comparison {
  best?: string;
  summary: string;
  held: string[];
  scenarios: Scenario[];
}

/** A read-only what-if view. Only an explicit addition can enter the arithmetic.
 * Neither these projections nor the owner's selection go into Quote or a phone script. */
export interface Scenario {
  label: string;
  prompt: string;
  amounts: { businessId: string; additional: number; words: string }[];
}

type Evidence = { job: Job; records: { businessId: string; lines: Line[] }[] };
function scenarios(quotes: Quote[], evidence?: Evidence): Scenario[] {
  if (!evidence) return [];
  const { job, records } = evidence;
  return (job.extras ?? []).flatMap((item) => {
    if (item.key === "inspection") return [];
    const amounts = quotes.flatMap((quote) => {
      const value = quote.extras[item.label];
      const additional = firmAmount(value);
      if (additional === undefined || additional <= 0) return [];
      const keywords =
        item.label
          .toLowerCase()
          .match(/[a-z]{4,}/g)
          ?.filter(
            (word) =>
              !/^(?:both|rear|front|needed|with|just|extra|including|installation)$/.test(
                word,
              ),
          ) ?? [];
      const words = records
        .filter((r) => r.businessId === quote.businessId)
        .flatMap((r) => r.lines)
        .findLast(
          ({ speaker, text }) =>
            speaker === "business" &&
            firmAmount(text) === additional &&
            keywords.some((word) =>
              text.toLowerCase().includes(word.replace(/s$/, "")),
            ) &&
            /\b(?:add|added|additional|extra|more|on top|incremental)\b/i.test(
              text,
            ) &&
            !/\b(?:not|no|can['’]?t|won['’]?t|each|per|before tax|plus tax|plus labor|credit|discount|deposit|maybe|could|depends|total)\b/i.test(
              text,
            ) &&
            !text.includes("?"),
        )?.text;
      return words ? [{ businessId: quote.businessId, additional, words }] : [];
    });
    if (!amounts.length) return [];
    const prompt =
      item.key === "rotors" ? "What if I need rotors?" : "Add " + item.label;
    return [{ label: item.label, prompt, amounts }];
  });
}

/** The same adjudication for the Board reviewer and the disconnected one-file rehearsal. */
export function compare(
  quotes: Quote[],
  businesses: Business[],
  now = new Date(),
  evidence?: Evidence,
): Comparison {
  const valid = quotes
    .filter((q) => comparable(q, now))
    .sort((a, b) => a.total - b.total);
  const best = valid[0];
  const held = quotes.filter(
    (q) => !valid.some((v) => v.businessId === q.businessId),
  );
  const name = (q: Quote) =>
    businesses.find((s) => s.id === q.businessId)?.name ?? "Shop";
  const winner = best
    ? `${name(best)} leads at ${dollars(best.total)}`
    : "No complete price yet";
  const caution = held.map(
    (q) =>
      `${name(q)} set aside. ${q.problems.map((p) => p.text).join(" ") || "Check the age and evidence for this price."}`,
  );
  return {
    ...(best ? { best: best.businessId } : {}),
    summary: [winner + ".", ...caution].join(" "),
    held: held.map((q) => q.businessId),
    scenarios: scenarios(valid, evidence),
  };
}
