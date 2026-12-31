import {
  applyBeatOffer,
  beatView,
  createBeat,
  type BeatState,
  type BeatView,
} from "./beat.ts";

export const BEAT_TTL = 20 * 60_000;

export class BeatError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

interface Rate {
  windowStart: number;
  minuteTotal: number;
  hourStart: number;
  hourly: number;
  clients: Map<string, number>;
}

const freshRate = (now: number): Rate => ({
  windowStart: now,
  minuteTotal: 0,
  hourStart: now,
  hourly: 0,
  clients: new Map(),
});

/** Short-lived game calls. One process owns them; tokens are random UUIDs. */
export class BeatSessions {
  private readonly calls = new Map<string, BeatState>();
  private readonly starts: Rate = freshRate(0);
  private readonly replies: Rate = freshRate(0);
  private readonly random: () => number;
  private readonly makeToken: () => string;

  constructor(
    random: () => number = Math.random,
    makeToken: () => string = () => crypto.randomUUID(),
  ) {
    this.random = random;
    this.makeToken = makeToken;
  }

  private allow(
    rate: Rate,
    client: string,
    now: number,
    perClient: number,
    perMinute: number,
    perHour: number,
  ) {
    if (now - rate.windowStart >= 60_000) {
      rate.windowStart = now;
      rate.minuteTotal = 0;
      rate.clients.clear();
    }
    if (now - rate.hourStart >= 3_600_000) {
      rate.hourStart = now;
      rate.hourly = 0;
    }
    const count = rate.clients.get(client) ?? 0;
    if (
      count >= perClient ||
      rate.minuteTotal >= perMinute ||
      rate.hourly >= perHour
    )
      return false;
    rate.clients.set(client, count + 1);
    rate.minuteTotal++;
    rate.hourly++;
    return true;
  }

  private prune(now: number) {
    for (const [token, call] of this.calls) {
      if (now - call.touched > BEAT_TTL) this.calls.delete(token);
    }
  }

  start(
    client: string,
    now = Date.now(),
  ): { token: string; view: BeatView } {
    this.prune(now);
    if (
      !this.allow(this.starts, client, now, 6, 30, 200) ||
      this.calls.size >= 300
    )
      throw new BeatError(429, "Challenge is busy. Try again in a minute.");
    const state = createBeat(this.random, now);
    const token = this.makeToken();
    this.calls.set(token, state);
    return { token, view: beatView(state) };
  }

  offer(
    token: string,
    text: string,
    client: string,
    now = Date.now(),
  ): BeatView {
    this.prune(now);
    const state = this.calls.get(token);
    if (!state)
      throw new BeatError(410, "This call ended. Start a new one.");
    if (state.done) return beatView(state);
    if (!this.allow(this.replies, client, now, 20, 80, 600))
      throw new BeatError(429, "Challenge is busy. Try again in a minute.");
    const next = applyBeatOffer(state, text, now);
    this.calls.set(token, next);
    return beatView(next);
  }
}
