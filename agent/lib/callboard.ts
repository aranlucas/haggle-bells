import path from "node:path";
import { board, BoardError } from "@vercel/board";
import { local } from "@vercel/board/backend-local";
import { inspector } from "@vercel/board/inspect";
import type { State } from "../../src/engine.ts";
import { checked, postsFor, textOf, transcript, type Post, type Stamp, type ViewPost } from "../../src/posts.ts";
import { write } from "./external.ts";

/** Where the whole board can be read, behind the same lock as everything else. */
export const CALLBOARD = "/eve/v1/callboard";

const handle = (by: string) => by.toLowerCase().replace(/[^a-z0-9]+/g, "-");

/**
 * The callers' message board: Vercel Board, kept in a file next to the app's other data. One thread
 * per job, one post per finished call. Nothing reads it back into the agent, so no post can start a call.
 */
export class Callboard {
  readonly page: (request: Request) => Promise<Response>;
  private readonly team;
  private readonly channel: string;
  private readonly done = new Set<string>();
  private queue: Promise<void> = Promise.resolve();

  constructor(data: string, live: boolean) {
    this.team = board({ backend: local({ dir: path.join(data, "callboard") }) });
    this.channel = live ? "calls" : "practice";
    this.page = inspector({ board: this.team, basePath: CALLBOARD });
  }

  /** Pins up whatever is new. It runs behind the calls and can never hold one up or break one. */
  update(state: State): void {
    const posts = postsFor(state).filter((post) => !this.done.has(post.id));

    if (!posts.length) {
      return;
    }

    for (const post of posts) {
      this.done.add(post.id);
    }

    const now = structuredClone(state);
    this.queue = this.queue.then(async () => {
      for (const post of posts) {
        await this.pin(now, post).catch((error: unknown) => {
          this.done.delete(post.id);
          console.error("Could not post to the callers' board:", error);
        });
      }
    });
  }

  /** The posts about one job, oldest first. */
  async posts(jobId: string): Promise<ViewPost[]> {
    const root = await this.find(null, jobId);

    if (!root) {
      return [];
    }

    const { replies } = await this.team.thread(root);

    return replies.flatMap(({ id, text, labels }) =>
      labels["by"] ? [{ id, by: labels["by"], about: labels["about"] ?? "", ...(labels["stamp"] ? { stamp: labels["stamp"] as Stamp } : {}), text }] : []);
  }

  private async pin(state: State, post: Post): Promise<void> {
    const by = handle(post.by);

    // After a restart the earlier posts are already up.
    if (await this.find(by, post.id)) {
      return;
    }

    const { job } = state;
    const root = (await this.find(null, job.id)) ??
      (await this.team.post(this.channel, { id: job.id, text: `${this.channel === "practice" ? "Practice, all made up: " : ""}${plain(job.title)}` })).id;
    const labels = { by: post.by, about: post.about.slice(0, 200), ...(post.stamp ? { stamp: post.stamp } : {}) };
    await this.team.as(by).reply(root, { id: post.id, text: plain(textOf(post, await this.words(state, post))), labels });
  }

  /** The caller's own account of the call, if the writer sticks to what was said. */
  private async words(state: State, post: Post): Promise<string | undefined> {
    const record = state.records.find((candidate) => candidate.planId === post.id);

    if (!record?.reached || record.slips.length) {
      return undefined;
    }

    try {
      return checked(await write(transcript(record)), record);
    } catch (error) {
      console.error("Could not sum up a call:", error);

      return undefined;
    }
  }

  private async find(by: string | null, id: string): Promise<string | undefined> {
    try {
      return (await (by ? this.team.as(by) : this.team).posted(id)).id;
    } catch (error) {
      if (error instanceof BoardError && error.status === 404) {
        return undefined;
      }

      throw error;
    }
  }
}

/** Shops' words go up as words: no links, tags or formatting of theirs. */
const plain = (text: string) => text.replace(/[<>`*_#[\]@|\\]/g, "").replace(/https?:\/\//gi, "");
