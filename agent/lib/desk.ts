import { randomBytes } from "node:crypto";
import path from "node:path";
import { DigitsCaller } from "../../src/digits.ts";
import { Haggle, type State } from "../../src/engine.ts";
import { jobFrom, type HaggleInput } from "../../src/job.ts";
import { PRACTICE_CALLBACK, PracticeCaller } from "../../src/practice.ts";
import { PrivateFile, same, SignIn, type Grant } from "../../src/signin.ts";
import type { Caller } from "../../src/types.ts";
import { emptyView, viewOf, type View } from "../../src/view.ts";
import { findShops, numbersIn, type Shop } from "../../src/shops.ts";
import { Callboard, CALLBOARD } from "./callboard.ts";
import { callAgentFetch, readPage, searchWeb } from "./external.ts";

export class DeskError extends Error {}

export const OWNER_COOKIE = "haggle_owner";

/** Only this app sends it, in answer to its own look from outside. */
export const KNOCK_HEADER = "x-haggle-bells";

/** How long one look at whether the address is still private counts for. */
const PRIVATE_FOR_MS = 60_000;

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
  /** Where each caller writes up its call. */
  readonly callboard: Callboard;
  private readonly keys: PrivateFile<{ key: string }>;
  private ownerKey = "";
  /** Shops the web search turned up, by number. */
  private readonly found = new Map<string, Shop>();
  private guarded: { until: number; answer: Promise<boolean> } | undefined;
  private writing: Promise<void> = Promise.resolve();

  private constructor() {
    const gateway = process.env["HAGGLE_GATEWAY"]?.replace(/\/$/, "");
    this.live = gateway !== undefined;
    this.keys = new PrivateFile<{ key: string }>(path.join(this.data, "owner.json"));
    this.board = new PrivateFile<State>(path.join(this.data, this.live ? "board.json" : "practice.json"));
    this.callboard = new Callboard(this.data, this.live);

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

    desk.ownerKey = owner?.key ?? randomBytes(32).toString("base64url");

    if (!owner) {
      await desk.keys.write({ key: desk.ownerKey });
    }

    const saved = await desk.board.read();

    if (saved) {
      // A restart cannot tell how a running call ended, so it is never quietly dialled again.
      for (const plan of saved.plans.filter((candidate) => candidate.state === "calling")) {
        plan.state = "failed";
        plan.note = "Haggle Bells restarted during this call. Check your call history.";
      }

      desk.haggle = desk.run(saved);

      try {
        desk.haggle.reword();
      } catch (error) {
        // The old wording still works, and the owner still has to approve it.
        console.error("Could not update the waiting calls:", error);
      }

      desk.callboard.update(saved);
    }

    return desk;
  }

  isOwnerKey(key: string): boolean {
    return same(key, this.ownerKey);
  }

  /** The owner is whoever holds the owner link's cookie, or anyone their host's own sign-in let through. */
  async isOwner(request: Request): Promise<boolean> {
    const cookies = request.headers.get("cookie")?.split(/;\s*/) ?? [];
    const cookie = cookies.find((candidate) => candidate.startsWith(`${OWNER_COOKIE}=`))?.slice(OWNER_COOKIE.length + 1);

    if (cookie !== undefined && this.isOwnerKey(cookie)) {
      return true;
    }

    // Without our own cookie, a request that changes something must come from this very page.
    const own = request.method === "GET" || request.headers.get("origin") === new URL(this.self).origin;

    return own && process.env["HAGGLE_PRIVATE_ADDRESS"] === "yes" && (await this.hostGuards());
  }

  /**
   * Whether the host still asks strangers to sign in. The app looks at its own address from outside,
   * so if someone ever makes that address public, the board locks again by itself.
   */
  private hostGuards(): Promise<boolean> {
    if (!this.guarded || Date.now() > this.guarded.until) {
      const answer = callAgentFetch(`${this.self}/eve/v1/board/knock`, { redirect: "manual", signal: AbortSignal.timeout(10_000) }).then(
        // The host turns a stranger away with a redirect or a refusal. Our own header means it let them in.
        (response) => [302, 401, 403].includes(response.status) && !response.headers.has(KNOCK_HEADER),
        (error: unknown) => {
          console.error("Could not check that the address is private:", error);
          this.guarded = undefined;

          return false;
        },
      );
      this.guarded = { until: Date.now() + PRIVATE_FOR_MS, answer };
    }

    return this.guarded.answer;
  }

  async view(): Promise<View> {
    const status = { live: this.live, linked: this.signIn ? await this.signIn.linked() : true };

    if (!this.haggle) {
      return emptyView(status);
    }

    const posts = await this.callboard.posts(this.haggle.state.job.id).catch((error: unknown) => {
      console.error("Could not read the callers' board:", error);

      return [];
    });

    return { ...viewOf(this.haggle, status), posts, boardUrl: CALLBOARD };
  }

  /** Looks for shops near the owner. The place they name is remembered, so they only say it once. */
  async findShops(what: string, named?: string): Promise<{ area: string; shops: Shop[] }> {
    const place = new PrivateFile<{ near: string }>(path.join(this.data, "area.json"));
    const near = named ?? (await place.read())?.near ?? process.env["HAGGLE_AREA"];

    if (!near) {
      throw new DeskError("Ask the owner which city they are in, then search again with it.");
    }

    let shops: Shop[];

    try {
      shops = await findShops({ search: searchWeb, read: readPage }, what, near);
    } catch (error) {
      console.error("Search failed:", error);

      throw new DeskError("The web search is not working right now. Ask the owner to try again, or to name a shop and its number.");
    }

    for (const shop of shops) {
      this.found.set(shop.phone, shop);
    }

    if (named && shops.length) {
      await place.write({ near: named });
    }

    return { area: near, shops };
  }

  /** Puts a new job on the board. It dials nobody. `said` is what the owner typed in this chat. */
  async plan(input: HaggleInput, said = ""): Promise<View> {
    if (this.haggle?.state.plans.some((plan) => plan.state === "calling")) {
      throw new DeskError("A call is still going. Wait for it to finish before starting a new job.");
    }

    const { job, businesses } = jobFrom(input, await this.identity(), (phone) => {
      const shop = this.found.get(phone);

      if (shop) {
        return { source: shop.onOwnPage ? `their own page, ${shop.site}` : `a search result for ${shop.site}`, url: shop.url };
      }

      return numbersIn(said).includes(phone) ? { source: "you, in the chat" } : undefined;
    });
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
      return { caller: caller ?? "Lucas Arango", callback: callback ?? PRACTICE_CALLBACK };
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
    this.callboard.update(state);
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
