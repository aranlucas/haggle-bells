import type { Business, Caller, CallPlan, CallResult, Line } from "./types.ts";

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
  /** The line the calls must come from; the gateway refuses if it has changed. */
  expectedLine?: string;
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

  async call(plan: CallPlan, business: Business, onLine?: (line: Line) => void): Promise<CallResult> {
    // The plan's id is the duplicate guard: repeating this request can never dial twice.
    const created = await this.request<{ call_id: string }>("/v1/calls", {
      phone_number: business.phone,
      first_sentence: plan.opening,
      task: plan.task,
      max_ai_seconds: this.options.maxSeconds ?? 420,
      idempotency_key: `haggle-bells-${plan.id}`,
      ...(this.options.expectedLine ? { expected_line: this.options.expectedLine } : {}),
    });

    let shown = 0;
    let misses = 0;

    for (;;) {
      let log: CallLog;

      try {
        log = await this.request<CallLog>(`/v1/calls/${encodeURIComponent(created.call_id)}/wait?timeout_seconds=5`);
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
        onLine?.(line);
      }

      shown = Math.max(shown, lines.length);

      if (log.completed) {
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
