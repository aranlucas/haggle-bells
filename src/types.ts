import type { CallFields } from "./brief.ts";
import type { Cents } from "./money.ts";

/** One thing the price has to include, e.g. { key: "haul_away", label: "hauling away the old one" }. */
export interface ScopeItem {
  key: string;
  label: string;
}

export interface Job {
  /** Unique per haggle. It keeps a new job from being mistaken for a repeat of an old call. */
  id: string;
  title: string;
  /** What the assistant asks for, in words a business would understand. */
  request: string;
  scope: ScopeItem[];
  /** Prices worth hearing that are not part of the total, e.g. what it costs if more is worn. */
  extras?: ScopeItem[];
  /** Who the call is for, as said at the start of every call. */
  caller: string;
  /** The number a business can call back, in full US form. Every call gives it. */
  callback: string;
  /** The line the calls come from, as it was when the owner's job was planned. */
  line?: string;
  /** Private: the most the owner would pay. It must never reach a call. */
  ceiling?: Cents;
}

export interface Business {
  id: string;
  name: string;
  phone: string;
  /** An AI voice may only call the main line a business publishes, never a mobile or a number of unknown origin. */
  line: "business_main" | "mobile" | "unknown";
  /** Where the number came from, shown to the owner before they approve a call. */
  source?: string;
  /** The page it was found on, if it was found on the web. */
  url?: string;
  /** Who vouched for this line and why. Display only, never passed into a script. */
  evidence?: {
    kind: "website" | "owner" | "fixture";
    reason: string;
    excerpt?: string;
    checkedAt?: string;
  };
}

export interface Line {
  speaker: "agent" | "business";
  text: string;
}

export interface Fee {
  label: string;
  cents: Cents;
}

export interface Problem {
  code: string;
  text: string;
  ask?: string;
}

export interface Quote {
  businessId: string;
  callId: string;
  total?: Cents;
  base?: Cents;
  fees: Fee[];
  includes: Record<string, "yes" | "no" | "unknown">;
  /** Extra prices in their words, by label. */
  extras: Record<string, string>;
  problems: Problem[];
  /** The business's own words that back the total. */
  proof?: string;
  /** Verbatim business-side evidence, never availability inferred from a calendar. */
  availability?: string;
  detail?: string;
  heardAt: string;
}

/** The only outside price the assistant may mention, and the exact words for it. */
export interface Leverage {
  cents: Cents;
  fromBusinessId: string;
  claim: string;
}

export interface CallPlan extends CallFields {
  id: string;
  phone: string;
  businessId: string;
  kind: "quote" | "bargain";
  opening: string;
  task: string;
  /** Extra questions carried over from the first quote's gaps. */
  asks: string[];
  leverage?: Leverage;
  /** Amounts the assistant may say aloud before the business says any. */
  mayMention: Cents[];
  state: "waiting" | "calling" | "done" | "skipped" | "failed";
  note?: string;
  failure?:
    "shutdown" | "voicemail" | "no_answer" | "no_price" | "stopped" | "error";
}

export interface CallResult {
  interruption?: "shutdown" | "voicemail";
  unconfirmed?: boolean;
  callId: string;
  reached: boolean;
  findings: Record<string, string>;
  lines: Line[];
}

export interface Caller {
  /** `signal` aborts when the owner hangs up. The caller ends the call and still returns or throws. */
  call(
    plan: CallPlan,
    business: Business,
    onLine: (line: Line, index?: number) => void,
    job: Job,
    signal?: AbortSignal,
    progress?: (message?: string) => void,
  ): Promise<CallResult>;
}
