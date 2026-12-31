import { randomBytes, randomUUID } from "node:crypto";
import path from "node:path";
import { Pairing } from "../../src/pairing.ts";
import { DigitsCaller } from "../../src/digits.ts";
import {
  Haggle,
  NotAllowed,
  type Approval,
  type State,
} from "../../src/engine.ts";
import { jobFrom, type HaggleInput } from "../../src/job.ts";
import {
  PRACTICE_CALLBACK,
  PracticeCaller,
  practiceResearch,
} from "../../src/practice.ts";
import { PrivateFile, same, SignIn, type Grant } from "../../src/signin.ts";
import {
  emptyView,
  requestSummary,
  viewOf,
  type View,
} from "../../src/view.ts";
import { numbersIn, type Shop } from "../../src/shops.ts";
import { directOrigin } from "../../mcp/search.ts";
import {
  IntakeError,
  missing,
  publicTerms,
  safeArea,
  scopeFor,
  type Turn,
} from "../../src/intake.ts";
import { research } from "../../src/research.ts";
import type { Work } from "../../src/workshop.ts";
import { digest } from "./crew.ts";
import { Callboard, CALLBOARD } from "./callboard.ts";
import {
  callAgentFetch,
  model,
  planQuestions,
  readPage,
  searchWeb,
} from "./external.ts";
import { shopResponses } from "./simulation.ts";
import { readRoadbook, readWith } from "./dash.ts";
import {
  carPlan,
  count,
  emptyGarage,
  GarageError,
  merge,
  morning,
  plainReading,
  redact,
  requestTurn,
  shortDate,
  today,
  verify,
  type Garage,
  type GarageNote,
} from "../../src/garage.ts";
import { rankPages } from "./pinecone.ts";

const web = { search: searchWeb, read: readPage, rank: rankPages };

export class DeskError extends Error {}

type Saved = (State | { job?: never }) & { work?: Work };

// Browsers share cookies across localhost ports. A practice launch must never
// replace the owner's sign-in for another desk in the same browser.
const practicePort =
  ["yes", "web"].includes(process.env["HAGGLE_PRACTICE"] ?? "") &&
  process.env["HAGGLE_URL"]?.match(/^http:\/\/localhost:(\d+)\/?$/)?.[1];
export const OWNER_COOKIE = practicePort
  ? "haggle_practice_" + practicePort
  : "haggle_owner";

/** Only this app sends it, in answer to its own look from outside. */
export const KNOCK_HEADER = "x-haggle-bells";

/** How long one look at whether the address is still private counts for. */
const PRIVATE_FOR_MS = 60_000;

type SavedDesk = Saved & { history?: Saved[] };

/** Holds the selected request and its history. The board and the chat tools share it. */
export class Desk {
  readonly self = (
    process.env["HAGGLE_URL"] ?? "http://localhost:3000"
  ).replace(/\/$/, "");
  readonly signIn: SignIn | undefined;
  private readonly live: boolean;
  private readonly data: string;
  private readonly board: PrivateFile<SavedDesk>;
  private history: Saved[] = [];
  private readonly place: PrivateFile<{ near: string }>;
  private area = "";
  private readonly notebook: PrivateFile<Garage>;
  private garage = emptyGarage();
  private work: Work | undefined;
  private version: string = randomUUID();
  private changing = false;
  private storageFault = false;
  readonly offline: boolean;
  private readonly simulated: boolean;

  /** The real call agent. Practice has none. */
  private readonly phone: DigitsCaller | undefined;
  private haggle: Haggle | undefined;
  /** Where each caller writes up its call. */
  readonly callboard: Callboard;
  private readonly keys: PrivateFile<{ key: string }>;
  private ownerKey = "";
  private pairing!: Pairing;
  /** Shops the web search turned up, by number. */
  private readonly found = new Map<string, Shop>();
  private lastSearch = 0;
  private guarded: { until: number; answer: Promise<boolean> } | undefined;
  private writing: Promise<void> = Promise.resolve();

  private constructor(sessionDir?: string) {
    this.data = sessionDir ?? process.env["HAGGLE_DATA"] ?? ".data";
    const practice = !sessionDir && process.env["HAGGLE_PRACTICE"] === "yes";
    const webPractice =
      !!sessionDir || process.env["HAGGLE_PRACTICE"] === "web";
    const gateway =
      practice || webPractice
        ? undefined
        : process.env["HAGGLE_GATEWAY"]?.trim().replace(/\/$/, "") || undefined;
    this.live = !!gateway;
    this.offline =
      practice ||
      (!webPractice && !this.live && process.env["HAGGLE_RESEARCH"] !== "web");
    this.simulated = this.offline || webPractice;
    const mode = webPractice
      ? "practice-web"
      : this.live
        ? ""
        : this.offline
          ? "practice"
          : "research";
    const folder = mode ? path.join(this.data, mode) : this.data;
    this.place = new PrivateFile(
      path.join(this.data, mode ? mode + "-area.json" : "area.json"),
    );
    this.notebook = new PrivateFile(
      path.join(this.data, mode ? mode + "-garage.json" : "garage.json"),
    );
    this.keys = new PrivateFile<{ key: string }>(
      path.join(this.data, "owner.json"),
    );
    this.board = new PrivateFile<SavedDesk>(
      path.join(this.data, mode ? mode + ".json" : "board.json"),
    );
    this.callboard = new Callboard(folder, mode || "calls");

    if (gateway) {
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
    }
  }

  static async open(sessionDir?: string): Promise<Desk> {
    const desk = new Desk(sessionDir);
    const owner = await desk.keys.read();

    desk.ownerKey = owner?.key ?? randomBytes(32).toString("base64url");

    desk.pairing = new Pairing(desk.data, desk.ownerKey);
    if (!owner) {
      await desk.keys.write({ key: desk.ownerKey });
    }

    const named =
      (await desk.place.read())?.near ??
      (desk.offline ? "" : (process.env["HAGGLE_AREA"] ?? ""));
    desk.area = safeArea(named) ? named : "";
    desk.garage = (await desk.notebook.read()) ?? emptyGarage();
    const { history = [], ...saved } = (await desk.board.read()) ?? {};
    desk.history = history;
    desk.work = saved?.work;
    if (desk.work?.phase === "researching") {
      desk.work.phase = "details";
      desk.work.warning =
        "Research was interrupted. Your request is saved. Find shops again when ready.";
      await desk.commit();
    }

    desk.restore(saved);
    return desk;
  }

  private restore(saved: Saved) {
    this.work = saved.work;
    this.haggle = undefined;
    if (saved.job) {
      Haggle.resume(saved);
      const { work: _work, ...state } = saved;
      this.haggle = this.run(state);

      try {
        this.haggle.reword();
      } catch (error) {
        // The old wording still works, and the owner still has to approve it.
        console.error("Could not update the waiting calls:", error);
      }

      this.callboard.update(this.haggle);
    }
  }

  isOwnerKey(key: string): boolean {
    return same(key, this.ownerKey);
  }

  ownerCookie(clear = false): string {
    const secure = this.self.startsWith("https://") ? "; Secure" : "";
    return `${OWNER_COOKIE}=${clear ? "" : this.ownerKey}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${clear ? 0 : 1209600}${secure}`;
  }

  issueCode() {
    return this.pairing.issue();
  }

  redeemCode(code: string) {
    return this.pairing.redeem(code);
  }

  hasCookie(request: Request): boolean {
    const cookies = request.headers.get("cookie")?.split(/;\s*/) ?? [];
    const cookie = cookies
      .find((candidate) => candidate.startsWith(`${OWNER_COOKIE}=`))
      ?.slice(OWNER_COOKIE.length + 1);

    return cookie !== undefined && this.isOwnerKey(cookie);
  }

  /** The private host can vouch for this request, but cannot issue lasting credentials. */
  async isOwner(request: Request): Promise<boolean> {
    if (this.hasCookie(request)) return true;
    if (process.env["HAGGLE_SINGLE_SITE"] === "yes") return false;

    // Without our own cookie, a request that changes something must come from this very page.
    const own =
      request.method === "GET" ||
      request.headers.get("origin") === new URL(this.self).origin;

    // Only the throwaway loopback launcher sets this flag. Never issue a cookie
    // or carry this access into a web or DIGITS desk, even with the same port.
    if (
      this.simulated &&
      practicePort &&
      process.env["HAGGLE_LOCAL_DEMO"] === "yes"
    )
      return own;
    return (
      own &&
      process.env["HAGGLE_PRIVATE_ADDRESS"] === "yes" &&
      (await this.hostGuards())
    );
  }

  /**
   * Whether the host still asks strangers to sign in. The app looks at its own address from outside,
   * so if someone ever makes that address public, the board locks again by itself.
   */
  private hostGuards(): Promise<boolean> {
    if (!this.guarded || Date.now() > this.guarded.until) {
      const answer = callAgentFetch(`${this.self}/eve/v1/board/knock`, {
        redirect: "manual",
        signal: AbortSignal.timeout(10_000),
      }).then(
        // The host turns a stranger away with a redirect or a refusal. Our own header means it let them in.
        (response) =>
          [302, 401, 403].includes(response.status) &&
          !response.headers.has(KNOCK_HEADER),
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
    const status = {
      live: this.live,
      linked: this.signIn ? await this.signIn.linked() : true,
    };
    const before = this.haggle?.state.job.id ?? this.work?.id;
    const posts = before
      ? await this.callboard.posts(before).catch(() => undefined)
      : [];
    const current = this.haggle;
    const id = current?.state.job.id ?? this.work?.id;
    const view = current ? viewOf(current, status) : emptyView(status);
    const radio =
      !this.offline &&
      !!(
        process.env["HAGGLE_MODEL_URL"] ||
        (process.env["ZEROROUTER_API_KEY"] && directOrigin())
      );
    return {
      ...view,
      area: this.area,
      garage: this.car(),
      offline: this.offline,
      simulated: this.simulated,
      radio,
      revision: this.version,
      requests: [
        ...(current || this.work
          ? [requestSummary(this.work, current?.state)]
          : []),
        ...this.history.map((item) =>
          requestSummary(item.work, item.job ? item : undefined),
        ),
      ],
      plans: view.plans.map((p) => ({ ...p, seal: this.seal(p.id) })),
      ...(this.work ? { work: this.work } : {}),
      posts: before === id ? (posts ?? []) : [],
      boardUrl: CALLBOARD,
      ...(this.storageFault
        ? {
            boardError:
              "Couldn’t save the desk. No more calls until it can save. Check disk access.",
          }
        : !posts || this.callboard.failed
          ? {
              boardError:
                "Board sync failed. Retry to update the crew’s plans.",
            }
          : {}),
    };
  }

  private seal(id: string) {
    return digest([this.version, id, this.haggle?.state.direction?.id]);
  }

  reviewed(approvals: Approval[]) {
    if (
      this.changing ||
      this.storageFault ||
      approvals.some((p) => !p.seal || p.seal !== this.seal(p.id))
    ) {
      throw new NotAllowed(
        "The desk changed. Review the latest numbers and call instructions.",
      );
    }
    const active = this.active();
    if (
      active.state.businesses.some((s) =>
        s.source?.startsWith("a search result"),
      )
    ) {
      throw new NotAllowed(
        "This older list contains an unverified number. Start a new search.",
      );
    }
    return active;
  }

  /** Compare-and-set is synchronous. No awaited search, model tool or stale browser tab can swap in a new round. */
  private async change(base: string, run: () => Promise<void>): Promise<View> {
    if (this.changing || base !== this.version)
      throw new DeskError("This request changed. Check the latest version.");
    if (
      this.haggle?.state.plans.some((p) => p.state === "calling") ||
      this.haggle?.queued.length
    ) {
      throw new DeskError(
        "A call round is running. Hang up or wait for it to finish.",
      );
    }
    this.changing = true;
    try {
      await run();
      await this.commit();
    } finally {
      this.changing = false;
    }
    return this.view();
  }

  private get roadbook() {
    return this.simulated ? "" : (process.env["HAGGLE_ROADBOOK_URL"] ?? "");
  }

  private car() {
    const plan = carPlan(this.garage.receipts);
    return {
      ...this.garage,
      ...(plan ? { plan } : {}),
      ...(this.roadbook ? { roadbook: true } : {}),
    };
  }

  /** Dash reads the receipts. A model may find the lines, and the text itself has to prove them. */
  readReceipts(base: string, raw: string) {
    return this.change(base, async () => {
      const text = redact(raw);
      let readBy: Garage["readBy"] = "rules";
      let result = verify(text, plainReading(text));
      if (!this.offline) {
        try {
          const read = verify(text, await readWith(model)(text));
          if (read.length) {
            result = read;
            readBy = "agent";
          }
        } catch {
          // The plain reading above still stands, and the page says which one it was.
        }
      }
      if (!result.length)
        throw new GarageError(
          "I couldn’t find a dated visit. Include the date, odometer and work lines.",
        );
      const { note: _old, ...garage } = this.garage;
      await this.keep({
        ...garage,
        receipts: merge(garage.receipts, result),
        readBy,
      });
    });
  }

  forgetReceipts(base: string, id?: string) {
    return this.change(base, () =>
      this.keep(
        id
          ? {
              ...this.garage,
              receipts: this.garage.receipts.filter((r) => r.id !== id),
            }
          : emptyGarage(),
      ),
    );
  }

  private async sync() {
    if (!this.roadbook) return;
    const receipts = await readRoadbook(this.roadbook, today());
    // The log is the source of truth, so a corrected entry replaces the old copy.
    await this.keep({
      receipts,
      started: this.garage.started,
      readBy: "roadbook",
      ...(this.garage.note ? { note: this.garage.note } : {}),
    });
  }

  importRoadbook(base: string) {
    if (!this.roadbook)
      throw new DeskError("Set HAGGLE_ROADBOOK_URL on the Live server first.");
    return this.change(base, () => this.sync());
  }

  /**
   * One morning's check. It may start a request and let Holly look for shops. Every call still waits
   * for the owner. Practice may jump to the day Dash would have woken up.
   */
  async watch(base: string, jump = false, area = ""): Promise<View> {
    if (jump && !this.simulated)
      throw new DeskError("Only Practice can skip ahead.");
    let now = today();
    let trouble = "";
    if (area && !safeArea(area))
      throw new DeskError("Use a town or a five-digit ZIP.");
    await this.change(base, async () => {
      if (area) {
        this.area = area;
        await this.place.write({ near: area });
      }
      try {
        await this.sync();
      } catch {
        trouble = "I couldn’t reach Roadbook, so I used the last copy I have. ";
      }
    });
    if (jump) now = carPlan(this.garage.receipts, now)?.wakeOn ?? now;
    const { plan, items, quiet } = morning(this.garage, now);
    const say = async (text: string, extra: Partial<GarageNote> = {}) => {
      await this.keep({
        ...this.garage,
        checkedAt: new Date().toISOString(),
        note: { date: now, text: trouble + text, ...extra },
      });
      return this.view();
    };
    if (!items) {
      // Keep the note that points at a request Dash already started.
      const note = this.garage.note;
      if (note?.requestId && plan && this.garage.started.includes(plan.stop)) {
        await this.keep({
          ...this.garage,
          checkedAt: new Date().toISOString(),
        });
        return this.view();
      }
      return say(quiet);
    }
    const due = `The ${count(plan.stop)}-mile service is ${plan.overdue ? "overdue" : "due by " + shortDate(plan.by!)}.`;
    if (this.work || this.haggle)
      return say(
        `${due} Finish or put away the current request and I’ll start the quotes.`,
      );
    try {
      await this.request(
        this.version,
        requestTurn(items, this.area),
        true,
        true,
      );
    } catch (error) {
      if (!(error instanceof DeskError || error instanceof IntakeError))
        throw error;
      return say(`${due} I couldn’t start the request. I’ll try again.`);
    }
    const work = this.work as Work | undefined;
    const shops = work?.result?.shops.length ?? 0;
    this.garage.started.push(plan.stop);
    return say(
      due +
        (shops
          ? ` Holly found ${shops} ${shops === 1 ? "shop" : "shops"}. Nobody has been called. Check the plan and approve the calls you want.`
          : work?.phase === "shortlist"
            ? " I started the request, but Holly found no shops yet. Open it to search again."
            : " I started the request. It needs a detail from you."),
      work ? { requestId: work.id } : {},
    );
  }

  private async keep(garage: Garage) {
    await this.notebook.write(garage);
    this.garage = garage;
  }

  /** `unattended` skips optional questions when nobody is there to answer. Required details still stop it. */
  request(base: string, input: Turn, find: boolean, unattended = false) {
    return this.change(base, async () => {
      if (this.haggle || this.work?.phase === "shortlist")
        throw new DeskError("Use Edit request or start a new job first.");
      const first = !this.work;
      const work = await this.callboard.crew.scope(
        input,
        this.work,
        this.area,
        this.offline ? undefined : planQuestions,
      );
      this.work = work;
      if (work.draft.area) {
        this.area = work.draft.area;
        await this.place.write({ near: this.area });
      }
      if (
        !find ||
        missing(work.draft).length ||
        (first && !unattended && work.draft.guide?.questions.length)
      ) {
        if (find) work.needsAnswer = true;
        return;
      }
      work.phase = "researching";
      await this.commit();
      try {
        const avoid = [process.env["HAGGLE_CALLBACK"] ?? "", PRACTICE_CALLBACK];
        const evidence = await this.callboard.crew.search(
          work,
          async (brief) =>
            this.offline
              ? practiceResearch(brief)
              : research(web, brief, avoid),
        );
        Object.assign(work, evidence);
        work.phase = "shortlist";
        await this.commit();
        if (
          work.result?.shops.length &&
          (this.simulated || (this.live && (await this.signIn?.linked())))
        ) {
          await this.prepareWork(work);
        }
      } catch (error) {
        work.phase = work.result ? "shortlist" : "details";
        work.warning =
          error instanceof DeskError || error instanceof NotAllowed
            ? error.message
            : work.result
              ? "Your shortlist is saved. Check the call agent and try preparing the calls again."
              : "The crew couldn’t finish research. Your request is saved. Retry or add a published main line.";
      }
    });
  }

  prepare(base: string) {
    return this.change(base, async () => {
      if (this.haggle || this.work?.phase !== "shortlist")
        throw new DeskError("Find shops first.");
      await this.prepareWork(this.work);
    });
  }

  private async prepareWork(work: Work) {
    const shops = work.result?.shops;
    if (!shops?.length)
      throw new DeskError(
        "Check the location or provide a published business main line.",
      );
    if (!this.live && !this.simulated)
      throw new DeskError(
        "Web research only. Configure the call agent for live calls.",
      );
    if (this.live && shops.some((s) => s.evidence?.kind === "fixture"))
      throw new DeskError("Practice shops cannot receive real calls.");
    const identity = await this.identity();
    const state = Haggle.create(
      { id: work.id, ...scopeFor(work.draft), ...identity },
      shops,
    );
    delete work.warning;
    work.phase = "ready";
    this.haggle = this.run(state);
    this.callboard.update(this.haggle);
  }

  switchRequest(base: string, id: string) {
    return this.change(base, async () => {
      if (this.haggle?.reviewing)
        throw new DeskError(
          "Wait for the crew to finish reviewing this request.",
        );
      const index = this.history.findIndex(
        (item) => (item.job?.id ?? item.work?.id) === id,
      );
      if (id && index < 0)
        throw new DeskError("This request is no longer available.");
      const selected = id ? this.history.splice(index, 1)[0]! : {};
      if (this.work || this.haggle) this.history.unshift(this.snapshot());
      this.found.clear();
      this.restore(selected);
    });
  }

  reset(base: string, edit: boolean) {
    return this.change(base, async () => {
      if (edit && (!this.work || this.haggle?.state.records.length))
        throw new DeskError(
          "Start a new request to change work that has already been quoted.",
        );
      const old = this.haggle?.state;
      if (old)
        await new PrivateFile<Saved>(
          path.join(this.data, "past", old.job.id + ".json"),
        ).write(this.snapshot());
      this.haggle = undefined;
      this.work =
        edit && this.work
          ? {
              id: randomUUID(),
              revision: randomUUID(),
              phase: "details",
              draft: this.work.draft,
            }
          : undefined;
      if (!edit && this.offline) {
        this.area = "";
        await this.place.write({ near: "" });
      }
      this.found.clear();
    });
  }

  /** Looks for shops near the owner. The place they name is remembered, so they only say it once. */
  async findShops(
    what: string,
    named?: string,
  ): Promise<{ area: string; shops: Shop[] }> {
    if (this.offline)
      throw new DeskError("Use the offline practice request form.");
    const area = named ?? this.area;
    if (!area)
      throw new DeskError(
        "Ask the owner which city they are in, then search again with it.",
      );
    if (!publicTerms(what) || !safeArea(area))
      throw new DeskError("Use a service and town only.");
    const result = await research(web, { area, terms: what, named: [] }, [
      process.env["HAGGLE_CALLBACK"] ?? "",
    ]);
    if (!result.shops.length && result.issue?.startsWith("Search"))
      throw new DeskError(result.issue);
    const shops: Shop[] = result.shops.map((shop) => ({
      title: shop.name,
      phone: shop.phone,
      url: shop.url!,
      site: new URL(shop.url!).hostname.replace(/^www\./, ""),
      onOwnPage: true,
      about: shop.evidence?.reason ?? "",
    }));
    this.found.clear();
    this.lastSearch = Date.now();
    for (const shop of shops) this.found.set(shop.phone, shop);
    if (named && !this.haggle && !this.work) {
      this.area = area;
      await this.place.write({ near: area });
    }
    return { area, shops };
  }

  /** Puts a new job on the board. It dials nobody. `said` is what the owner typed in this chat. */
  async plan(input: HaggleInput, said = ""): Promise<View> {
    if (this.haggle || this.work || !this.live)
      throw new DeskError("The owner must start a new request from the desk.");
    return this.change(this.version, async () => {
      const identity = await this.identity();
      const { job, businesses } = jobFrom(input, identity, (phone) => {
        const shop = this.found.get(phone);
        if (shop?.onOwnPage && Date.now() - this.lastSearch < 30 * 60_000) {
          return { source: `their own page, ${shop.site}`, url: shop.url };
        }
        return numbersIn(said).includes(phone) &&
          /\b(?:published|main line|business number)\b/i.test(said)
          ? { source: "you, in the chat" }
          : undefined;
      });
      for (const business of businesses) {
        const verified = this.found.get(business.phone);
        if (verified) business.name = verified.title;
      }
      this.haggle = this.run(Haggle.create(job, businesses));
      this.callboard.update(this.haggle);
    });
  }

  /** Who the calls are for, and where shops can call back: the owner's own line unless they set another. */
  private async identity(): Promise<{
    caller: string;
    callback: string;
    line?: string;
  }> {
    const caller = process.env["HAGGLE_CALLER"];
    const callback = process.env["HAGGLE_CALLBACK"];

    if (!this.phone) {
      return { caller: "Sam", callback: PRACTICE_CALLBACK };
    }

    if (!caller) {
      throw new DeskError(
        "The owner has to set their name before real calls can be planned.",
      );
    }

    if (!(await this.signIn?.linked())) {
      throw new DeskError(
        "The owner has to sign in to their call agent first, with the button on the board.",
      );
    }

    const line = await this.phone.line();

    return { caller, callback: callback ?? line, line };
  }

  /** The running haggle. Only the board's buttons use this, never a tool. */
  active(): Haggle {
    if (this.changing)
      throw new DeskError("The request is changing. Check the desk again.");
    if (!this.haggle) {
      throw new DeskError("There is no job on the board yet.");
    }

    return this.haggle;
  }

  private run(state: State): Haggle {
    const caller =
      this.phone ??
      new PracticeCaller(
        Number(process.env["HAGGLE_PACE"] ?? 750),
        this.simulated && !this.offline
          ? shopResponses(state, model)
          : undefined,
      );
    return new Haggle(state, caller, {
      changed: (next) => {
        if (this.haggle?.state !== next) return;
        this.callboard.update(this.haggle);
        this.save();
      },
      beforeDial: async (plan) => {
        await this.writing;
        if (this.storageFault || this.haggle?.state !== state)
          throw new DeskError("Could not save this call. Nothing was dialed.");
        if (this.work)
          await this.callboard.crew.takeCall(this.work, state, plan);
      },
    });
  }

  private snapshot(): Saved {
    return structuredClone({
      ...this.haggle?.state,
      ...(this.work ? { work: this.work } : {}),
    }) as Saved;
  }

  private save() {
    this.version = randomUUID();
    const copy = { ...this.snapshot(), history: [...this.history] };
    this.writing = this.writing
      .then(() => this.board.write(copy))
      .then(
        () => {
          this.storageFault = false;
        },
        () => {
          this.storageFault = true;
        },
      );
  }

  async flush() {
    await this.writing;
    if (this.storageFault)
      throw new DeskError("The desk couldn’t save. Check the data directory.");
  }

  private async commit() {
    this.save();
    await this.flush();
  }
}

const shared = globalThis as { haggleDesk?: Promise<Desk> };

/** One desk for the whole process, however the build splits the code. */
export function desk(): Promise<Desk> {
  return (shared.haggleDesk ??= Desk.open());
}
