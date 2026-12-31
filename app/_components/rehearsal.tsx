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
import {
  carPlan,
  count,
  emptyGarage,
  merge,
  morning,
  plainReading,
  redact,
  requestTurn,
  shortDate,
  today,
  verify,
} from "../../src/garage.ts";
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

function rehearsal(onChange: (view: View) => void) {
  let revision: string = crypto.randomUUID();
  let work: Work | undefined;
  let job: Haggle | undefined;
  let notes: ViewPost[] = [];
  const history = new Map<
    string,
    { work: Work; job: Haggle | undefined; notes: ViewPost[] }
  >();
  const status = { live: false, linked: true };
  let garage = emptyGarage();

  function look(): View {
    const view = job ? viewOf(job, status) : emptyView(status);
    const posts = job
      ? postsFor(job.state).map((post) => ({ ...post, text: textOf(post) }))
      : [];
    const review = view.comparison;
    const plan = carPlan(garage.receipts);
    return structuredClone({
      ...view,
      revision,
      offline: true,
      simulated: true,
      garage: { ...garage, ...(plan ? { plan } : {}) },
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
    if (action === "receipts") {
      const text = redact(data.input.text);
      const read = verify(text, plainReading(text));
      if (!read.length)
        throw new Error(
          "I couldn’t find a dated visit. Include the date, odometer and work lines.",
        );
      const { note: _old, ...rest } = garage;
      garage = {
        ...rest,
        receipts: merge(rest.receipts, read),
        readBy: "rules",
      };
    } else if (action === "forget") {
      garage = data.id
        ? {
            ...garage,
            receipts: garage.receipts.filter((r) => r.id !== data.id),
          }
        : emptyGarage();
    } else if (action === "watch") {
      const now = carPlan(garage.receipts)?.wakeOn ?? today();
      const { plan, items, quiet } = morning(garage, now);
      if (!items) garage.note = { date: now, text: quiet };
      else {
        await act("search", {
          base: revision,
          input: requestTurn(items, data.area || "Seattle"),
        });
        garage.started.push(plan.stop);
        garage.note = {
          date: now,
          requestId: work!.id,
          text: `The ${count(plan.stop)}-mile service is due by ${shortDate(plan.by!)}. Holly found ${work?.result?.shops.length ?? 0} practice shops. Nobody has been called. Check the plan and approve the calls you want.`,
        };
      }
    } else if (action === "switch") {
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
      const draft = coordinate(data.input, work?.draft);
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
}: {
  access?: ReactNode;
  mode?: ReactNode;
}) {
  const [view, setView] = useState<View>();
  const [desk] = useState(() => rehearsal(setView));
  return (
    <Board
      view={view ?? desk.look()}
      act={desk.act}
      access={access}
      mode={mode}
    />
  );
}
