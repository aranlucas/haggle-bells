import { callFields, sections } from "./brief.ts";
import { PRACTICE_CALLBACK } from "./practice.ts";
import { checkBusiness } from "./plan.ts";
import type {
  Business,
  Caller,
  CallPlan,
  CallResult,
  Job,
  Line,
} from "./types.ts";

interface CallLog {
  call_id: string;
  completed: boolean;
  ended_by?: string;
  status?: string;
  cleanup?: string;
  answered_at: string | null;
  error?: { message?: string } | null;
  findings: { key: string; value: string }[];
  /** The gateway calls its own voice `assistant` and the person who picked up `user`. */
  transcripts: { user: "user" | "assistant"; text: string }[];
}

export interface DigitsOptions {
  /** The gateway's address, without a trailing slash. */
  origin: string;
  /** Returns a fresh access token. It is asked for before every request, since tokens are short-lived. */
  token: () => Promise<string>;
  maxSeconds?: number;
  retryMs?: number;
  fetch?: typeof fetch;
}

class GatewayError extends Error {
  readonly status: number;
  constructor(status: number) {
    super("The call agent answered " + status + ".");
    this.status = status;
  }
}

interface Readiness {
  ready?: boolean;
  line?: string;
  call_id?: string;
}

/** Places the approved call through the owner's own call agent. */
export class DigitsCaller implements Caller {
  private readonly options: DigitsOptions;

  constructor(options: DigitsOptions) {
    this.options = options;
  }

  /** The number calls come from. Reading it dials nobody. */
  async line(): Promise<string> {
    const { lines } = await this.request<{ lines: { phone_number: string }[] }>(
      "/v1/lines",
    );

    if (!lines[0]) {
      throw new Error("The call agent has no phone line.");
    }

    return lines[0].phone_number;
  }

  // An ambiguous POST is reconciled by reading its receipt. Never replay the POST.
  private async ready(
    key: string,
    line: string,
    signal?: AbortSignal,
  ): Promise<Readiness> {
    for (let attempt = 0; attempt < 31; attempt++) {
      signal?.throwIfAborted();
      let state: Readiness | undefined;
      try {
        state = await this.request<Readiness>(
          "/v1/call-readiness",
          undefined,
          key,
        );
      } catch (error) {
        if (error instanceof GatewayError && error.status < 500) throw error;
      }
      if (state?.call_id) return state;
      if (state?.ready) {
        if (state.line !== line)
          throw new Error("The DIGITS line changed. Plan the calls again.");
        return state;
      }
      if (attempt < 30)
        await new Promise((resolve) =>
          setTimeout(resolve, this.options.retryMs ?? 2000),
        );
    }
    throw new Error(
      "DIGITS is still unavailable or busy. No new call was placed.",
    );
  }

  async call(
    plan: CallPlan,
    business: Business,
    onLine: (line: Line, index?: number) => void,
    job: Pick<Job, "line" | "callback">,
    signal?: AbortSignal,
    progress?: (message?: string) => void,
  ): Promise<CallResult> {
    // A practice job has the made-up callback number and no line, and must never reach a real shop.
    if (
      !job.line ||
      job.callback === PRACTICE_CALLBACK ||
      business.evidence?.kind === "fixture"
    ) {
      throw new Error(
        "This job was planned for practice. Plan it again for real calls.",
      );
    }
    checkBusiness(business);
    if (
      plan.phone !== business.phone ||
      business.phone === job.callback ||
      business.phone === job.line
    ) {
      throw new Error("Check the shop’s main line and review the call again.");
    }

    if (signal?.aborted) {
      throw new Error("You hung up before it dialled.");
    }

    // Never retry creation to detect support. A failed response may have started a call.
    const fields = callFields.parse(plan);
    // Keep the reviewed instructions intact even if an older gateway ignores unknown keys.
    const task = [plan.task, ...sections(fields)].join("\n\n");

    // The same key links the approved plan to its gateway receipt.
    const key = `haggle-bells-${plan.id}`;
    progress?.("Waiting for DIGITS to be ready");
    const receipt = await this.ready(key, job.line, signal);
    if (receipt.call_id)
      throw new Error(
        "DIGITS already has a call for this plan. Check call history before retrying.",
      );
    progress?.();
    signal?.throwIfAborted();
    const created = await this.request<{ call_id: string }>(
      "/v1/calls",
      {
        phone_number: business.phone,
        first_sentence: plan.opening,
        task,
        ...fields,
        max_ai_seconds: this.options.maxSeconds ?? 420,
        idempotency_key: key,
        // The gateway refuses before dialling if the line changed since the job was planned.
        expected_line: job.line,
      },
      undefined,
      signal,
    ).catch(async (error: unknown) => {
      if (error instanceof GatewayError && error.status < 500) throw error;
      progress?.("Checking whether DIGITS placed the call");
      const match = await this.ready(key, job.line!).catch(() => undefined);
      if (match?.call_id) return { call_id: match.call_id };
      const reason =
        error instanceof GatewayError
          ? "HTTP " + error.status
          : "connection lost";
      throw new Error(
        `DIGITS ${reason}. Call unconfirmed. Check call history before retrying. The queue stopped.`,
      );
    });

    progress?.();
    // Hanging up asks the call agent to end the call. The log is still read to the end, so the
    // board shows what was said and only calls it over once the call agent says it is.
    const callPath = `/v1/calls/${encodeURIComponent(created.call_id)}`;
    let stopping: Promise<void> | undefined;
    let stopped = false;
    const stop = () => {
      stopping ??= this.request(`${callPath}/stop`, {}).then(
        () => {
          stopped = true;
        },
        (error: unknown) => {
          console.error("Could not hang up the call:", error);
          stopping = undefined;
        },
      );
    };
    signal?.addEventListener("abort", stop, { once: true });

    let shown: Line[] = [];
    let misses = 0;

    for (;;) {
      let log: CallLog;

      if (signal?.aborted && !stopped) {
        stop();
      }

      try {
        log = await this.request<CallLog>(`${callPath}/wait?timeout_seconds=5`);
        misses = 0;
      } catch (error) {
        // The call goes on without us, so a dropped poll must not look like a finished call.
        if ((misses += 1) > 5) {
          throw new Error(
            "Lost touch with the call. Check your call history before trying again.",
            { cause: error },
          );
        }

        await new Promise((resolve) =>
          setTimeout(resolve, this.options.retryMs ?? 2_000),
        );
        continue;
      }

      const lines = log.transcripts.map(toLine);

      // A turn can start with just "Thank you for" and grow for several polls.
      // Replace that turn in place so the live display catches up before hangup.
      for (const [index, line] of lines.entries()) {
        const old = shown[index];
        if (line.speaker !== old?.speaker || line.text !== old.text)
          onLine(line, index);
      }
      shown = lines;

      if (log.completed) {
        signal?.removeEventListener("abort", stop);

        if (
          log.error?.message &&
          !log.answered_at &&
          log.ended_by !== "shutdown"
        ) {
          throw new Error(log.error.message);
        }

        return {
          callId: log.call_id,
          ...(log.ended_by === "shutdown"
            ? { interruption: "shutdown" as const }
            : log.status === "voicemail"
              ? { interruption: "voicemail" as const }
              : {}),
          ...(log.cleanup === "unconfirmed" ? { unconfirmed: true } : {}),
          reached:
            log.answered_at !== null &&
            lines.some((line) => line.speaker === "business"),
          findings: Object.fromEntries(
            log.findings.map((finding) => [finding.key, finding.value]),
          ),
          lines,
        };
      }
    }
  }

  private async request<T>(
    path: string,
    body?: unknown,
    key?: string,
    beforeSend?: AbortSignal,
  ): Promise<T> {
    const token = await this.options.token();
    beforeSend?.throwIfAborted();
    const response = await (this.options.fetch ?? fetch)(
      `${this.options.origin}${path}`,
      {
        signal: AbortSignal.timeout(key ? 4000 : 25000),
        redirect: "error",
        method: body === undefined ? "GET" : "POST",
        headers: {
          ...(key ? { "x-call-request-key": key } : {}),
          Authorization: `Bearer ${token}`,
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      },
    );

    if (!response.ok) {
      throw new GatewayError(response.status);
    }

    return (await response.json()) as T;
  }
}

function toLine(entry: CallLog["transcripts"][number]): Line {
  return {
    speaker: entry.user === "assistant" ? "agent" : "business",
    text: entry.text,
  };
}
