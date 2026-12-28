import {
  FORESTER_SPECS,
  hasRearDiscs,
  missing,
  oilQuestions,
} from "../../src/intake.ts";
import { dollars } from "../../src/money.ts";
import type { View } from "../../src/view.ts";
import { scopeSummary } from "../../src/workshop.ts";

/** Repeat the desk's optional arithmetic without giving the calculated amount to a caller. */
export function estimates(view: View) {
  return (view.comparison?.scenarios ?? []).map(({ label, amounts }) => ({
    option: label,
    calculations: amounts.flatMap(({ businessId, additional, words }) => {
      const quote = view.quotes.find((q) => q.businessId === businessId);
      if (!quote?.usable || quote.total === undefined) return [];
      return [
        {
          shop: quote.name,
          common_total: dollars(quote.total),
          add: dollars(additional),
          calculated_estimate: dollars(quote.total + additional),
          evidence_for_addition: words,
        },
      ];
    }),
  }));
}

/** Use the same status for chat intake and later questions. Keep approval data off the radio. */
export function requestStatus(view: View) {
  const { work, live, offline, linked } = view;
  const mode = offline
    ? "practice"
    : view.simulated
      ? "practice with real web research and simulated calls and prices"
      : live
        ? "calling available with approval"
        : "web research only";
  if (!work) return { mode };

  const { draft, result, phase } = work;
  const needed = missing(draft);
  const status = {
    mode,
    phase,
    request: scopeSummary(draft),
    ...(draft.corrected ? { interpreted_vehicle: draft.vehicle } : {}),
    ...(work.warning ? { warning: work.warning } : {}),
  };
  if (
    phase === "details" &&
    draft.guide?.source === "agent" &&
    draft.guide.questions.length
  ) {
    const details = draft.guide.questions.filter((q) => q.field === "detail");
    const optional = draft.guide.questions.flatMap((q) => {
      if (q.field !== "detail")
        return draft.kind === "oil" && !draft[q.field] ? [q.prompt] : [];
      const index = details.indexOf(q);
      return draft.answers?.[index]
        ? []
        : [
            String(index + 1) +
              ". " +
              q.prompt +
              (q.choices.length ? " (" + q.choices.join(", ") + ")" : ""),
          ];
    });
    if (optional.length)
      return {
        ...status,
        needed,
        optional,
        next: "Ask these optional questions once. Use numbered answers for custom details or the form. Say skip to leave them open.",
      };
  }
  if (needed.length) {
    const oil = draft.kind === "oil" ? oilQuestions(draft) : undefined;
    const optional = oil
      ? [
          ...(oil.vehicle && !draft.vehicle ? ["year, make and model"] : []),
          ...(oil.type && !draft.oil ? ["oil preference"] : []),
          ...(oil.filter && !draft.filter
            ? ["whether to include a new oil filter"]
            : []),
        ]
      : [];
    return {
      ...status,
      needed,
      ...(optional.length ? { optional } : {}),
      ...(hasRearDiscs(draft) && !draft.rotors
        ? {
            brake_note:
              "The US 2020 Subaru Forester has rear disc brakes. If unsure, ask how the shop checks the rotors, any inspection fee and the added cost only if needed. Pads alone and rotors included or priced separately are also options.",
            source: FORESTER_SPECS,
          }
        : {}),
      next: optional.length
        ? "Ask for the missing location and invite any optional details the owner knows."
        : "Ask for only the missing details together. The owner can reply here or use the form.",
    };
  }

  if (!result)
    return {
      ...status,
      next:
        phase === "researching"
          ? "Research is in progress."
          : "Review the request and find shops from the form.",
    };
  const shops = result.shops.map((shop) => ({
    name: shop.name,
    source: shop.url ?? shop.source,
  }));
  let next =
    "No matching businesses. Edit the search area or add a published main line on the desk.";
  if (shops.length) {
    if (phase === "ready")
      next =
        "Read the board for calls and quotes. Each new call requires the owner's approval.";
    else if (!live && !view.simulated)
      next = "Web research only. The shortlist is saved. Calling is disabled.";
    else if (!linked)
      next = "Sign in to the call agent on the desk to review plans.";
    else next = "Review the shortlist and prepare calls on the desk.";
  }
  return {
    ...status,
    shops,
    ...(result.issue ? { issue: result.issue } : {}),
    next,
  };
}
