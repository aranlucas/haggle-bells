import { auditCall, type Slip } from "./audit.ts";
import { firstName } from "./plan.ts";
import type { Haggle, State } from "./engine.ts";
import type { ViewPost } from "./posts.ts";
import type { GarageView } from "./garage.ts";
import { comparable } from "./quote.ts";
import { compare, type Comparison, type Work } from "./workshop.ts";
import type { Business, CallPlan, Fee, Line, Quote } from "./types.ts";

export interface ViewQuote {
  proof?: string;
  detail?: string;
  availability?: string;
  base?: number;
  heardAt: string;
  includes: { label: string; answer: Quote["includes"][string] }[];
  asks: string[];
  businessId: string;
  name: string;
  total?: number;
  first?: number;
  fees: Fee[];
  extras: [string, string][];
  problems: string[];
  usable: boolean;
}

export interface RequestSummary {
  id: string;
  title: string;
}

export function requestSummary(work?: Work, state?: State): RequestSummary {
  const draft = work?.draft;
  const service =
    draft?.kind === "pads"
      ? "Brake pads"
      : draft?.kind === "oil"
        ? "Oil change"
        : draft?.work;
  const title =
    state?.job.title ||
    [service, draft?.vehicle].filter(Boolean).join(" · ") ||
    "Request";
  return {
    id: state?.job.id ?? work!.id,
    title: [title, draft?.area].filter(Boolean).join(" · "),
  };
}

/** Everything the screen shows, as plain data. The owner's price limit is deliberately not in it. */
export interface View {
  title: string;
  jobId?: string;
  revision?: string;
  requests?: RequestSummary[];
  work?: Work;
  /** The owner's car and what Dash knows about it. */
  garage?: GarageView;
  area?: string;
  radio?: boolean;
  offline?: boolean;
  simulated?: boolean;
  sharePrices?: boolean;
  comparison?: Comparison;
  request?: string;
  scope?: string[];
  extras?: string[];
  records?: {
    planId: string;
    businessId: string;
    kind: CallPlan["kind"];
    lines: Line[];
    slips: Slip[];
    readbackChecked?: boolean;
  }[];
  reviewing?: boolean;
  callProgress?: string;
  boardError?: string;
  live: boolean;
  linked: boolean;
  /** The number shops are given to call the owner back. */
  callback?: string;
  names: Record<string, string>;
  phones: Record<
    string,
    {
      phone: string;
      source?: string;
      url?: string;
      evidence?: Business["evidence"];
    }
  >;
  plans: ({ seal?: string } & Pick<
    CallPlan,
    | "id"
    | "phone"
    | "businessId"
    | "kind"
    | "state"
    | "opening"
    | "task"
    | "brief"
    | "permissions"
    | "note"
    | "leverage"
    | "failure"
  >)[];
  /** Failed calls the owner may try once more. */
  retry: string[];
  queued?: string[];
  record?: {
    businessId: string;
    kind: CallPlan["kind"];
    lines: Line[];
    slips: Slip[];
  };
  quotes: ViewQuote[];
  choice?: string;
  /** What the callers pinned on the message board about this job. */
  posts?: ViewPost[];
  /** Where the whole message board can be read. */
  boardUrl?: string;
}

/** The screen before there is a job. */
export function emptyView(status: { live: boolean; linked: boolean }): View {
  return {
    title: "",
    ...status,
    names: {},
    phones: {},
    plans: [],
    retry: [],
    quotes: [],
  };
}

export function viewOf(
  haggle: Haggle,
  status: { live: boolean; linked: boolean },
): View {
  const { job, businesses, plans, records, choice } = haggle.state;
  const names = Object.fromEntries(
    businesses.map((business) => [business.id, business.name]),
  );
  const record = records.at(-1);

  return {
    title: job.title,
    jobId: job.id,
    request: job.request,
    scope: job.scope.map((s) => s.label),
    extras: job.extras?.map((e) => e.label) ?? [],
    sharePrices: !haggle.state.direction?.privatePrices,
    comparison: compare(haggle.current(), businesses, new Date(), {
      job,
      records,
    }),
    records: records.map((r) => {
      // Keep the audit as filed. A corrected decimal readback can explain that historical
      // warning to the owner, but it cannot create a quote, retry, or matching permission.
      const plan = plans.find((p) => p.id === r.planId);
      if (
        r.slips.length &&
        r.slips.every((s) => s.kind === "made_up_price") &&
        plan &&
        !auditCall(plan, r.lines, firstName(job)).length
      )
        return { ...r, readbackChecked: true };
      return r;
    }),
    reviewing: haggle.reviewing,
    ...(haggle.callProgress ? { callProgress: haggle.callProgress } : {}),
    queued: haggle.queued,
    ...status,
    callback: job.callback,
    names,
    phones: Object.fromEntries(
      businesses.map(({ id, phone, source, url, evidence }) => [
        id,
        {
          phone,
          ...(evidence ? { evidence } : {}),
          ...(source ? { source } : {}),
          ...(url ? { url } : {}),
        },
      ]),
    ),
    plans: plans.map(
      ({
        id,
        businessId,
        kind,
        state,
        opening,
        task,
        brief,
        permissions,
        note,
        leverage,
        failure,
      }) => ({
        ...(failure ? { failure } : {}),
        id,
        phone: businesses.find((b) => b.id === businessId)!.phone,
        businessId,
        kind,
        state,
        opening,
        task,
        brief,
        permissions,
        ...(note ? { note } : {}),
        ...(leverage ? { leverage } : {}),
      }),
    ),
    retry: plans
      .filter(
        (plan) =>
          plan.state === "failed" &&
          !plan.id.endsWith("-again") &&
          !plans.some((other) => other.id === `${plan.id}-again`),
      )
      .map((plan) => plan.id),
    ...(record
      ? {
          record: {
            businessId: record.businessId,
            kind: record.kind,
            lines: record.lines,
            slips: record.slips,
          },
        }
      : {}),
    quotes: haggle.current().map((quote) => {
      const first = haggle.first(quote.businessId)?.total;

      return {
        businessId: quote.businessId,
        name: names[quote.businessId] ?? "",
        ...(quote.total === undefined ? {} : { total: quote.total }),
        ...(first === undefined ? {} : { first }),
        ...(quote.proof ? { proof: quote.proof } : {}),
        ...(quote.detail ? { detail: quote.detail } : {}),
        ...(quote.availability ? { availability: quote.availability } : {}),
        ...(quote.base !== undefined ? { base: quote.base } : {}),
        heardAt: quote.heardAt,
        includes: job.scope.map((s) => ({
          label: s.label,
          answer: quote.includes[s.key] ?? "unknown",
        })),
        asks: [...new Set(quote.problems.flatMap((p) => p.ask ?? []))],
        fees: quote.fees,
        extras: Object.entries(quote.extras),
        problems: quote.problems.map((problem) => problem.text),
        usable: comparable(quote),
      };
    }),
    ...(choice ? { choice } : {}),
  };
}
