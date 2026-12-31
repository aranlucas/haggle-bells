import { z } from "zod";
import { callFields } from "../../src/brief.ts";
import { turn } from "../../src/intake.ts";
import { NotAllowed } from "../../src/engine.ts";
import { DeskError, type Desk } from "./desk.ts";

const approval = callFields.extend({
  id: z.string(),
  phone: z.string(),
  seal: z.string(),
  opening: z.string(),
  task: z.string(),
});
const round = z.array(approval).min(1).max(5);
const planId = z.object({ id: z.string() });
const pick = z.object({
  businessId: z.string(),
  jobId: z.string(),
  total: z.number().int(),
});
const revision = z.strictObject({ base: z.string() });
const answerTurn = revision.extend({ input: turn });

async function start(at: Desk, body: unknown, batch: boolean) {
  if (at.signIn && !(await at.signIn.linked())) {
    throw new DeskError("Sign in to your call agent first.");
  }

  // The checks run before the first pause, so a refusal gets back and the call then runs on.
  let refused: unknown;
  const seen = batch ? round.parse(body) : approval.parse(body);
  const haggle = at.reviewed(Array.isArray(seen) ? seen : [seen]);
  const pending = Array.isArray(seen)
    ? haggle.collect(seen)
    : haggle.approve(seen.id, seen);
  const call = pending.catch((error: unknown) => {
    refused = error;
  });
  await Promise.race([call, new Promise((resolve) => setImmediate(resolve))]);

  if (refused) {
    throw refused;
  }

  return at.view();
}

export const ACTIONS: Record<
  string,
  (at: Desk, body: unknown) => Promise<unknown>
> = {
  request: async (at, body) => {
    const { base, input } = answerTurn.parse(body);
    return at.request(base, input, false);
  },
  search: async (at, body) => {
    const { base, input } = answerTurn.parse(body);
    return at.request(base, input, true);
  },
  receipts: (at, body) => {
    const { base, input } = revision
      .extend({
        input: z.strictObject({ text: z.string().trim().min(10).max(8000) }),
      })
      .parse(body);
    return at.readReceipts(base, input.text);
  },
  forget: (at, body) => {
    const { base, id } = revision
      .extend({ id: z.string().max(40).optional() })
      .parse(body);
    return at.forgetReceipts(base, id);
  },
  roadbook: async (at, body) => at.importRoadbook(revision.parse(body).base),
  watch: (at, body) => {
    const { base, jump, area } = revision
      .extend({
        jump: z.boolean().optional(),
        area: z.string().trim().max(60).optional(),
      })
      .parse(body);
    return at.watch(base, jump, area);
  },
  switch: (at, body) => {
    const { base, id } = revision.extend({ id: z.string() }).parse(body);
    return at.switchRequest(base, id);
  },
  edit: (at, body) => at.reset(revision.parse(body).base, true),
  reset: (at, body) => at.reset(revision.parse(body).base, false),
  prepare: (at, body) => at.prepare(revision.parse(body).base),
  post: async (at, body) => {
    const note = z
      .object({
        jobId: z.string(),
        id: z.uuid(),
        text: z.string().trim().min(1).max(1000),
        replyTo: z.string().optional(),
        strategy: z.enum(["note", "private", "match"]).default("note"),
      })
      .strict()
      .parse(body);
    await at.callboard.post(at.active(), note);
    return at.view();
  },
  sync: async (at) => {
    at.callboard.update(at.active(), true);
    return at.view();
  },
  signin: async (at) => {
    if (!at.signIn) {
      throw new DeskError("Practice calls need no sign-in.");
    }

    return { url: await at.signIn.start() };
  },
  approve: (at, body) => start(at, body, false),
  collect: (at, body) => start(at, body, true),

  hangup: async (at, body) => (
    at.active().hangUp(planId.parse(body).id),
    at.view()
  ),
  skip: async (at, body) => (
    at.active().skip(planId.parse(body).id),
    at.view()
  ),
  retry: async (at, body) => (
    at.active().retry(planId.parse(body).id),
    at.view()
  ),
  choose: async (at, body) => {
    const { jobId, businessId, total } = pick.parse(body);
    const current = at.active();
    if (
      current.state.job.id !== jobId ||
      !current
        .current()
        .some((q) => q.businessId === businessId && q.total === total)
    ) {
      throw new NotAllowed("The price changed. Check the latest quote.");
    }
    current.choose(businessId);
    return at.view();
  },
};
