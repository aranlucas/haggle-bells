import { z } from "zod";
import {
  safeDetail,
  missing,
  oilQuestions,
  publicTerms,
  type Draft,
} from "./intake.ts";

// Only job facts can cross the planner boundary. Never accept an owner, shop,
// URL, history, search area, model choice, tool call or approval from it.
const field = z.enum(["vehicle", "axle", "service", "rotors", "oil", "filter"]);
export const questionInput = z.strictObject({
  job: z.string().trim().min(3).max(320).refine(safeDetail),
  controls: z.array(field).max(4),
});
export type QuestionInput = z.infer<typeof questionInput>;

// Use simple provider JSON Schema and perform stricter application checks below.
export const questionPlan = z.strictObject({
  service: z.string(),
  questions: z.array(
    z.strictObject({
      field: z.enum([...field.options, "detail"]),
      label: z.string(),
      prompt: z.string(),
      choices: z.array(z.string()),
    }),
  ),
});
export type QuestionPlan = z.infer<typeof questionPlan>;
export type Question = QuestionPlan["questions"][number];
export type Planner = (input: QuestionInput) => Promise<QuestionPlan>;
export interface Guide {
  source: "agent" | "fallback";
  questions: Question[];
}

export function questionBrief(draft: Draft): QuestionInput {
  const controls: QuestionInput["controls"] = [];
  let job = draft.work;
  if (draft.kind === "pads") {
    const gaps = missing(draft);
    if (gaps.includes("year, make and model")) controls.push("vehicle");
    if (!draft.axle) controls.push("axle");
    if (!draft.service) controls.push("service");
    if (!draft.rotors) controls.push("rotors");
    job = [
      draft.axle,
      "brake pads",
      draft.vehicle,
      draft.service,
      draft.rotors ? "rotors " + draft.rotors : "",
    ]
      .filter(Boolean)
      .join(" ");
  } else if (draft.kind === "oil") {
    const need = oilQuestions(draft);
    if (need.vehicle && !draft.vehicle) controls.push("vehicle");
    if (need.type && !draft.oil) controls.push("oil");
    if (need.filter && !draft.filter) controls.push("filter");
  }
  if (draft.include) job += ", including " + draft.include;
  if (draft.separate) job += ", separately price " + draft.separate;
  return questionInput.parse({ job, controls });
}

const sensitive =
  /\b(?:price range|budget|spending|afford|deadline|zip|postal|town|city|neighborhood|location|address|e-?mail|street|phone number|telephone|callback|contact|identity|password|account|username|payment|credit card|vin|licen[cs]e plate|serial number|(?:your|full|first|last) (?:name|number)|where|sign in|website|link|call me|call us|order now|appointment|when|what date|which shop|call today)\b/i;
const skip =
  /^(?:unsure|not sure|i[’']?m not sure|unknown|other|don[’']?t know|no preference|n\/a)$/i;
const concise = (text: string, limit: number) =>
  text.length > 0 &&
  text.length <= limit &&
  safeDetail(text) &&
  !sensitive.test(text) &&
  !/[;:|*#]|\b[\w-]+\.[a-z]{2,}\b/i.test(text);

/** The same validation runs at the server and at the consumer. A generated
 * question has no authority to add work, choose a default, or place a call. */
export function checkPlan(input: QuestionInput, value: unknown): QuestionPlan {
  const plan = questionPlan.parse(value);
  const service = plan.service.trim().toLowerCase();
  if (
    !publicTerms(service) ||
    !concise(service, 48) ||
    service.split(/\s+/).length > 6 ||
    plan.questions.length > 4
  )
    throw new Error("Invalid question plan.");
  const questions: Question[] = [];
  const used = new Set<string>();
  for (const raw of plan.questions) {
    const { field } = raw;
    const label = raw.label.trim();
    const prompt = raw.prompt.trim();
    const custom = field === "detail";
    const key = custom ? label.toLowerCase() : field;
    if (
      used.has(key) ||
      questions.some((q) => q.prompt.toLowerCase() === prompt.toLowerCase()) ||
      (!custom && !input.controls.some((f) => f === field))
    )
      continue;
    if (
      !prompt.endsWith("?") ||
      !concise(prompt, 118) ||
      (custom &&
        (!concise(label, 32) || !/^[\p{L}][\p{L}\p{N} /&'’-]*$/u.test(label)))
    )
      continue;
    const choices = custom
      ? [
          ...new Set(
            raw.choices
              .map((v) => v.trim())
              .filter((v) => concise(v, 42) && !skip.test(v) && !/[?]/.test(v)),
          ),
        ].slice(0, 4)
      : [];
    questions.push({ field, label: custom ? label : field, prompt, choices });
    used.add(key);
    if (questions.length === 3) break;
  }
  if (plan.questions.length && !questions.length)
    throw new Error("No usable questions.");
  return { service, questions };
}

/** Ask once per new request, before publishing Pip's scope on Board. */
export async function tailor(draft: Draft, plan: Planner): Promise<Draft> {
  try {
    const input = questionBrief(draft);
    const result = checkPlan(input, await plan(input));
    return {
      ...draft,
      terms: draft.kind === "other" ? result.service : draft.terms,
      guide: { source: "agent", questions: result.questions },
    };
  } catch {
    return { ...draft, guide: { source: "fallback", questions: [] } };
  }
}
