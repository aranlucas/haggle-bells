import { callFields, sections } from "./brief.ts";
import { PRACTICE_CALLBACK } from "./practice.ts";
import type { Business, Caller, CallPlan, CallResult, Job, Line } from "./types.ts";

interface CallLog {
  call_id: string;
  completed: boolean;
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
  structuredCalls?: boolean;
  maxSeconds?: number;
  retryMs?: number;
  fetch?: typeof fetch;
}

/** Places the approved call through the owner's own call agent. */
export class DigitsCaller implements Caller {
  private readonly options: DigitsOptions;

  constructor(options: DigitsOptions) {
    this.options = options;
  }

  /** The number calls come from. Reading it dials nobody. */
  async line(): Promise<string> {
    const { lines } = await this.request<{ lines: { phone_number: string }[] }>("/v1/lines");

    if (!lines[0]) {
      throw new Error("The call agent has no phone line.");
    }

    return lines[0].phone_number;
  }

  async call(plan: CallPlan, business: Business, onLine: (line: Line) => void, job: Pick<Job, "line" | "callback">, signal?: AbortSignal): Promise<CallResult> {
    // A practice job has the made-up callback number and no line, and must never reach a real shop.
    if (!job.line || job.callback === PRACTICE_CALLBACK) {
      throw new Error("This job was planned for practice. Plan it again for real calls.");
    }

    if (signal?.aborted) {
      throw new Error("You hung up before it dialled.");
    }

    // Choose before POST. Even a failed response may have started a call.
    const fields = callFields.parse(plan);
    // Keep the reviewed instructions intact even if an older gateway ignores unknown keys.
    const task = [plan.task, ...sections(fields)].join("\n\n");

    // The plan's id is the duplicate guard: repeating this request can never dial twice.
    const created = await this.request<{ call_id: string }>("/v1/calls", {
      phone_number: business.phone,
      first_sentence: plan.opening,
      task,
      ...(this.options.structuredCalls ? fields : {}),
      max_ai_seconds: this.options.maxSeconds ?? 420,
      idempotency_key: `haggle-bells-${plan.id}`,
      // The gateway refuses before dialling if the line changed since the job was planned.
      expected_line: job.line,
    });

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

    let shown = 0;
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
          throw new Error("Lost touch with the call. Check your call history before trying again.", { cause: error });
        }

        await new Promise((resolve) => setTimeout(resolve, this.options.retryMs ?? 2_000));
        continue;
      }

      const lines = log.transcripts.map(toLine);

      for (const line of lines.slice(shown)) {
        onLine(line);
      }

      shown = Math.max(shown, lines.length);

      if (log.completed) {
        signal?.removeEventListener("abort", stop);

        if (log.error?.message && !log.answered_at) {
          throw new Error(log.error.message);
        }

        return {
          callId: log.call_id,
          reached: log.answered_at !== null && lines.some((line) => line.speaker === "business"),
          findings: Object.fromEntries(log.findings.map((finding) => [finding.key, finding.value])),
          lines,
        };
      }
    }
  }

  private async request<T>(path: string, body?: unknown): Promise<T> {
    const response = await (this.options.fetch ?? fetch)(`${this.options.origin}${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        Authorization: `Bearer ${await this.options.token()}`,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

    if (!response.ok) {
      throw new Error(`The call agent answered ${response.status}.`);
    }

    return (await response.json()) as T;
  }
}

function toLine(entry: CallLog["transcripts"][number]): Line {
  return { speaker: entry.user === "assistant" ? "agent" : "business", text: entry.text };
}
