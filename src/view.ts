import type { Slip } from "./audit.ts";
import type { Haggle } from "./engine.ts";
import type { ViewPost } from "./posts.ts";
import { comparable } from "./quote.ts";
import type { CallPlan, Fee, Line } from "./types.ts";

export interface ViewQuote { businessId: string; name: string; total?: number; first?: number; fees: Fee[]; extras: [string, string][]; problems: string[]; usable: boolean }

/** Everything the screen shows, as plain data. The owner's price limit is deliberately not in it. */
export interface View {
  title: string;
  jobId?: string;
  reviewing?: boolean;
  callProgress?: string;
  boardError?: string;
  live: boolean;
  linked: boolean;
  /** The number shops are given to call the owner back. */
  callback?: string;
  names: Record<string, string>;
  phones: Record<string, { phone: string; source?: string; url?: string }>;
  plans: Pick<CallPlan, "id" | "businessId" | "kind" | "state" | "opening" | "task" | "brief" | "permissions" | "note" | "leverage">[];
  /** Failed calls the owner may try once more. */
  retry: string[];
  queued?: string[];
  record?: { businessId: string; kind: CallPlan["kind"]; lines: Line[]; slips: Slip[] };
  quotes: ViewQuote[];
  choice?: string;
  /** What the callers pinned on the message board about this job. */
  posts?: ViewPost[];
  /** Where the whole message board can be read. */
  boardUrl?: string;
}

/** The screen before there is a job. */
export function emptyView(status: { live: boolean; linked: boolean }): View {
  return { title: "", ...status, names: {}, phones: {}, plans: [], retry: [], quotes: [] };
}

export function viewOf(haggle: Haggle, status: { live: boolean; linked: boolean }): View {
  const { job, businesses, plans, records, choice } = haggle.state;
  const names = Object.fromEntries(businesses.map((business) => [business.id, business.name]));
  const record = records.at(-1);

  return {
    title: job.title,
    jobId: job.id,
    reviewing: haggle.reviewing,
    ...(haggle.callProgress ? { callProgress: haggle.callProgress } : {}),
    queued: haggle.queued,
    ...status,
    callback: job.callback,
    names,
    phones: Object.fromEntries(businesses.map(({ id, phone, source, url }) => [id, { phone, ...(source ? { source } : {}), ...(url ? { url } : {}) }])),
    plans: plans.map(({ id, businessId, kind, state, opening, task, brief, permissions, note, leverage }) => ({
      id, businessId, kind, state, opening, task, brief, permissions, ...(note ? { note } : {}), ...(leverage ? { leverage } : {}),
    })),
    retry: plans.filter((plan) => plan.state === "failed" && !plan.id.endsWith("-again") && !plans.some((other) => other.id === `${plan.id}-again`)).map((plan) => plan.id),
    ...(record ? { record: { businessId: record.businessId, kind: record.kind, lines: record.lines, slips: record.slips } } : {}),
    quotes: haggle.current().map((quote) => {
      const first = haggle.first(quote.businessId)?.total;

      return {
        businessId: quote.businessId,
        name: names[quote.businessId] ?? "",
        ...(quote.total === undefined ? {} : { total: quote.total }),
        ...(first === undefined ? {} : { first }),
        fees: quote.fees,
        extras: Object.entries(quote.extras),
        problems: quote.problems.map((problem) => problem.text),
        usable: comparable(quote),
      };
    }),
    ...(choice ? { choice } : {}),
  };
}
