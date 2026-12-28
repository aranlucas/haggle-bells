"use client";

import { useState, type ReactNode } from "react";
import { Board } from "./board.tsx";
import type { Act } from "./controls.tsx";
import { Haggle } from "../../src/engine.ts";
import {
  coordinate,
  missing,
  scopeFor,
  searchBrief,
} from "../../src/intake.ts";
import { tailor, type Planner } from "../../src/questions.ts";
import {
  PRACTICE_CALLBACK,
  PracticeCaller,
  practiceResearch,
} from "../../src/practice.ts";
import { postsFor, textOf, type ViewPost } from "../../src/posts.ts";
import {
  emptyView,
  requestSummary,
  viewOf,
  type View,
} from "../../src/view.ts";
import {
  researchSummary,
  scopeSummary,
  type Work,
} from "../../src/workshop.ts";

// The hosted page can ask Pip for questions. Only a sanitized job and
// available controls go out. No Live cookie, Board, lookup or call adapter.
const hostedPlanner: Planner = async (input) => {
  const response = await fetch("/questions", {
    method: "POST",
    credentials: "omit",
    redirect: "error",
    cache: "no-store",
    headers: { "Content-Type": "application/json", "X-Haggle-Practice": "1" },
    body: JSON.stringify(input),
    signal: AbortSignal.timeout(14_000),
  });
  if (!response.ok) throw new Error("Questions unavailable.");
  return response.json();
};

function rehearsal(onChange: (view: View) => void, hostedQuestions: boolean) {
  let revision: string = crypto.randomUUID();
  let work: Work | undefined;
  let job: Haggle | undefined;
  let notes: ViewPost[] = [];
  const history = new Map<
    string,
    { work: Work; job: Haggle | undefined; notes: ViewPost[] }
  >();
  const status = { live: false, linked: true };

  function look(): View {
    const view = job ? viewOf(job, status) : emptyView(status);
    const posts = job
      ? postsFor(job.state).map((post) => ({ ...post, text: textOf(post) }))
      : [];
    const review = view.comparison;
    return structuredClone({
      ...view,
      revision,
      offline: true,
      hostedQuestions,
      ...(work ? { work } : {}),
      requests: [
        ...(work ? [requestSummary(work, job?.state)] : []),
        ...Array.from(history.values(), (item) =>
          requestSummary(item.work, item.job?.state),
        ),
      ],
      posts: [
        ...notes.filter((p) => p.by !== "You"),
        ...posts,
        ...(review &&
        view.records?.length &&
        !view.plans.some(
          (p) =>
            p.state === "calling" ||
            (p.kind === "quote" && p.state === "waiting"),
        )
          ? [
              {
                id: "review",
                by: "Clove",
                about: "Compared practice offers",
                text: review.summary,
              },
            ]
          : []),
        ...notes.filter((p) => p.by === "You"),
      ],
    });
  }

  function changed() {
    revision = crypto.randomUUID();
    onChange(look());
  }

  const act: Act = async (action, data) => {
    if ("base" in data && data.base !== revision)
      throw new Error("The desk changed. Check the current request.");
    if (action === "switch") {
      if (
        job?.state.plans.some((p) => p.state === "calling") ||
        job?.queued.length
      )
        throw new Error("Wait for the calls to finish.");
      const selected = history.get(data.id);
      if (data.id && !selected)
        throw new Error("This request is no longer available.");
      if (work) history.set(work.id, { work, job, notes });
      history.delete(data.id);
      work = selected?.work;
      job = selected?.job;
      notes = selected?.notes ?? [];
    } else if (action === "reset" || action === "edit") {
      if (job?.state.plans.some((p) => p.state === "calling"))
        throw new Error("Stop the round before starting again.");
      work =
        action === "edit" && work
          ? {
              id: crypto.randomUUID(),
              revision: crypto.randomUUID(),
              draft: work.draft,
              phase: "details",
            }
          : undefined;
      job = undefined;
      notes = [];
    } else if (action === "request" || action === "search") {
      if (job) throw new Error("Edit the request to start over.");
      const parsed = coordinate(data.input, work?.draft);
      const draft =
        !work && hostedQuestions ? await tailor(parsed, hostedPlanner) : parsed;
      if (data.base !== revision)
        throw new Error("Start again with the current request.");
      work = {
        id: work?.id ?? crypto.randomUUID(),
        revision: crypto.randomUUID(),
        draft,
        phase: "details",
      };
      notes.push({
        id: work.revision,
        by: "Pip",
        about: "Checked the request",
        text: scopeSummary(draft),
      });
      if (action === "search") {
        if (missing(draft).length) work.needsAnswer = true;
        else {
          const result = practiceResearch(searchBrief(draft));
          work.result = result;
          notes.push({
            id: crypto.randomUUID(),
            by: "Holly",
            about: "Practice listings",
            text: researchSummary(result),
          });
          if (result.shops.length) {
            const state = Haggle.create(
              {
                ...scopeFor(draft),
                id: work.id,
                caller: "Sam",
                callback: PRACTICE_CALLBACK,
              },
              result.shops,
            );
            job = new Haggle(state, new PracticeCaller(155), { changed });
            work.phase = "ready";
          } else work.phase = "shortlist";
        }
      }
    } else if (job) {
      if (action === "post") {
        if (data.strategy !== "note") {
          job.direct(String(notes.length + 1), data.strategy === "private");
          job.finishReview(data.strategy === "private" ? new Map() : undefined);
        }
        notes.push({
          id: data.id!,
          by: "You",
          about: "Local practice note",
          text: data.text ?? "",
          ...(data.replyTo ? { replyTo: data.replyTo } : {}),
        });
      } else if (action === "collect") await job.collect(data);
      else if (action === "approve") await job.approve(data.id, data);
      else if (action === "hangup") job.hangUp(data.id!);
      else if (action === "skip") job.skip(data.id!);
      else if (action === "retry") job.retry(data.id!);
      else if (action === "choose") job.choose(data.businessId);
    }
    changed();
  };

  return { look, act };
}

export function Rehearsal({
  access,
  mode,
  hostedQuestions = false,
}: {
  access?: ReactNode;
  mode?: ReactNode;
  hostedQuestions?: boolean;
}) {
  const [view, setView] = useState<View>();
  const [desk] = useState(() => rehearsal(setView, hostedQuestions));
  return (
    <Board
      view={view ?? desk.look()}
      act={desk.act}
      access={access}
      mode={mode}
    />
  );
}
