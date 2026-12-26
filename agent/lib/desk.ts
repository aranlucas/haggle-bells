import { randomBytes } from "node:crypto";
import path from "node:path";
import { DigitsCaller } from "../../src/digits.ts";
import { Haggle, type State } from "../../src/engine.ts";
import { jobFrom, type HaggleInput } from "../../src/job.ts";
import { PracticeCaller } from "../../src/practice.ts";
import { PrivateFile, same, SignIn, type Grant } from "../../src/signin.ts";
import type { Caller } from "../../src/types.ts";
import { emptyView, viewOf, type View } from "../../src/view.ts";
import { callAgentFetch } from "./external.ts";

export class DeskError extends Error {}

export const OWNER_COOKIE = "haggle_owner";

/** Holds the one haggle in progress. The board and the chat tools share it. */
export class Desk {
  readonly self = (process.env["HAGGLE_URL"] ?? "http://localhost:3000").replace(/\/$/, "");
  readonly signIn: SignIn | undefined;
  private readonly live: boolean;
  private readonly data = process.env["HAGGLE_DATA"] ?? ".data";
  private readonly board: PrivateFile<State>;
  private readonly caller: Caller;
  private haggle: Haggle | undefined;
  private ownerKey = "";
  private writing: Promise<void> = Promise.resolve();

  private constructor() {
    const gateway = process.env["HAGGLE_GATEWAY"]?.replace(/\/$/, "");
    this.live = gateway !== undefined;
    this.board = new PrivateFile<State>(path.join(this.data, this.live ? "board.json" : "practice.json"));

    if (gateway === undefined) {
      this.caller = new PracticeCaller(Number(process.env["HAGGLE_PACE"] ?? 750));
    } else {
      const signIn = new SignIn({
        gateway,
        self: this.self,
        done: "/eve/v1/board/signin/done",
        store: new PrivateFile<Grant>(path.join(this.data, "grant.json")),
        fetch: callAgentFetch,
      });
      const expectedLine = process.env["HAGGLE_LINE"];
      this.signIn = signIn;
      this.caller = new DigitsCaller({
        origin: gateway,
        token: () => signIn.token(),
        fetch: callAgentFetch,
        ...(expectedLine ? { expectedLine } : {}),
      });
    }
  }

  static async open(): Promise<Desk> {
    const desk = new Desk();
    const keys = new PrivateFile<{ key: string }>(path.join(desk.data, "owner.json"));
    let owner = await keys.read();

    if (!owner) {
      owner = { key: randomBytes(32).toString("base64url") };
      await keys.write(owner);
    }

    desk.ownerKey = owner.key;
    const saved = await desk.board.read();

    if (saved) {
      // A restart cannot tell how a running call ended, so it is never quietly dialled again.
      for (const plan of saved.plans.filter((candidate) => candidate.state === "calling")) {
        plan.state = "failed";
        plan.note = "Haggle Bells restarted during this call. Check your call history.";
      }

      desk.haggle = desk.run(saved);
    }

    return desk;
  }

  isOwnerKey(key: string): boolean {
    return same(key, this.ownerKey);
  }

  isOwner(request: Request): boolean {
    const cookies = request.headers.get("cookie")?.split(/;\s*/) ?? [];
    const cookie = cookies.find((candidate) => candidate.startsWith(`${OWNER_COOKIE}=`))?.slice(OWNER_COOKIE.length + 1);

    return cookie !== undefined && this.isOwnerKey(cookie);
  }

  async view(): Promise<View> {
    const status = { live: this.live, linked: this.signIn ? await this.signIn.linked() : true };

    return this.haggle ? viewOf(this.haggle, status) : emptyView(status);
  }

  /** Puts a new job on the board. It dials nobody. */
  async plan(input: HaggleInput): Promise<View> {
    if (this.haggle?.state.plans.some((plan) => plan.state === "calling")) {
      throw new DeskError("A call is still going. Wait for it to finish before starting a new job.");
    }

    const caller = process.env["HAGGLE_CALLER"] ?? (this.live ? "" : "Lucas Arango");
    const callback = process.env["HAGGLE_CALLBACK"] ?? (this.live ? "" : "+12065550100");

    if (!caller || !callback) {
      throw new DeskError("The owner has to set their name and callback number before real calls can be planned.");
    }

    const { job, businesses } = jobFrom(input, { caller, callback });
    const state = Haggle.create(job, businesses);

    if (this.haggle) {
      const old = this.haggle.state;
      await new PrivateFile<State>(path.join(this.data, "past", `${old.job.id}.json`)).write(old);
    }

    this.haggle = this.run(state);
    this.save(state);

    return this.view();
  }

  /** The running haggle. Only the board's buttons use this, never a tool. */
  active(): Haggle {
    if (!this.haggle) {
      throw new DeskError("There is no job on the board yet.");
    }

    return this.haggle;
  }

  private run(state: State): Haggle {
    return new Haggle(state, this.caller, { changed: (next) => this.save(next) });
  }

  private save(state: State): void {
    const copy = structuredClone(state);
    this.writing = this.writing
      .then(() => this.board.write(copy))
      .catch((error: unknown) => console.error("Could not save the board:", error));
  }
}

const shared = globalThis as { haggleDesk?: Promise<Desk> };

/** One desk for the whole process, however the build splits the code. */
export function desk(): Promise<Desk> {
  return (shared.haggleDesk ??= Desk.open());
}
