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

interface Owner { key: string; claimed: boolean }

const DOOR_OPEN_MS = 10 * 60_000;

/** Holds the one haggle in progress. The board and the chat tools share it. */
export class Desk {
  readonly self = (process.env["HAGGLE_URL"] ?? "http://localhost:3000").replace(/\/$/, "");
  readonly signIn: SignIn | undefined;
  private readonly live: boolean;
  private readonly data = process.env["HAGGLE_DATA"] ?? ".data";
  private readonly board: PrivateFile<State>;
  private readonly caller: Caller;
  /** The real call agent. Practice has none. */
  private readonly phone: DigitsCaller | undefined;
  private haggle: Haggle | undefined;
  private readonly keys: PrivateFile<Owner>;
  private owner: Owner = { key: "", claimed: true };
  private doorOpenUntil = 0;
  private writing: Promise<void> = Promise.resolve();

  private constructor() {
    const gateway = process.env["HAGGLE_GATEWAY"]?.replace(/\/$/, "");
    this.live = gateway !== undefined;
    this.keys = new PrivateFile<Owner>(path.join(this.data, "owner.json"));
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
      this.signIn = signIn;
      this.phone = new DigitsCaller({
        origin: gateway,
        token: () => signIn.token(),
        fetch: callAgentFetch,
      });
      this.caller = this.phone;
    }
  }

  static async open(): Promise<Desk> {
    const desk = new Desk();
    const owner = await desk.keys.read();

    if (owner) {
      desk.owner = owner;
    } else {
      desk.owner = { key: randomBytes(32).toString("base64url"), claimed: false };
      await desk.keys.write(desk.owner);
    }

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
    return same(key, this.owner.key);
  }

  isOwner(request: Request): boolean {
    const cookies = request.headers.get("cookie")?.split(/;\s*/) ?? [];
    const cookie = cookies.find((candidate) => candidate.startsWith(`${OWNER_COOKIE}=`))?.slice(OWNER_COOKIE.length + 1);

    return cookie !== undefined && this.isOwnerKey(cookie);
  }

  /**
   * On a private address, where the host already lets in only the owner, the first browser to ask
   * becomes theirs. After that the door stays shut unless they open it again for another device.
   */
  canClaim(): boolean {
    return process.env["HAGGLE_FIRST_VISIT"] === "yes" && (!this.owner.claimed || Date.now() < this.doorOpenUntil);
  }

  /** Takes the open place, once, and returns the key for that browser's cookie. */
  async claim(): Promise<string> {
    if (!this.canClaim()) {
      throw new DeskError("Haggle Bells already has its owner. Open the door from the device you used first.");
    }

    this.doorOpenUntil = 0;
    this.owner = { ...this.owner, claimed: true };
    await this.keys.write(this.owner);

    return this.owner.key;
  }

  openDoor(): void {
    this.doorOpenUntil = Date.now() + DOOR_OPEN_MS;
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

    const { job, businesses } = jobFrom(input, await this.identity());
    const state = Haggle.create(job, businesses);

    if (this.haggle) {
      const old = this.haggle.state;
      await new PrivateFile<State>(path.join(this.data, "past", `${old.job.id}.json`)).write(old);
    }

    this.haggle = this.run(state);
    this.save(state);

    return this.view();
  }

  /** Who the calls are for, and where shops can call back: the owner's own line unless they set another. */
  private async identity(): Promise<{ caller: string; callback: string; line?: string }> {
    const caller = process.env["HAGGLE_CALLER"];
    const callback = process.env["HAGGLE_CALLBACK"];

    if (!this.phone) {
      return { caller: caller ?? "Lucas Arango", callback: callback ?? "+12065550100" };
    }

    if (!caller) {
      throw new DeskError("The owner has to set their name before real calls can be planned.");
    }

    if (!(await this.signIn?.linked())) {
      throw new DeskError("The owner has to sign in to their call agent first, with the button on the board.");
    }

    const line = await this.phone.line();

    return { caller, callback: callback ?? line, line };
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
