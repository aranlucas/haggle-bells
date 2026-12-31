"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { dollars } from "../../src/money.ts";
import type { View } from "../../src/view.ts";
import { FirstCalls, InProgress, Researching } from "./calls.tsx";
import { Compare } from "./compare.tsx";
import { Do, Elf, failure, Icon, type Props } from "./controls.tsx";
import { Dash, DashNote, Garage } from "./garage.tsx";
import { Pinboard } from "./pinboard.tsx";
import { Details, Request } from "./request.tsx";
import { sweater } from "./sweater.ts";

const STEPS = ["Request", "Find shops", "Review calls", "Compare"];
const CREW = [
  ["Pip", "Checks the job and separates extras."],
  ["Holly", "Checks shop pages, service and local lines."],
  ["Tinsel", "Each shop gets its own caller."],
  ["Dash", "Reads car receipts and wakes the crew on time."],
  ["Clove", "Checks the math and the shop’s words."],
] as const;

export function Hero({
  compact = false,
  children,
}: {
  compact?: boolean;
  children?: ReactNode;
}) {
  return (
    <header className={compact ? "compact" : ""}>
      <div className="masthead">
        <div className="brand">
          <span className="bells" aria-hidden="true" />
          <div>
            <h1>Haggle Bells</h1>
            <p>Local quotes, checked twice.</p>
          </div>
        </div>
        <div className="helpers" aria-hidden="true" />
        {children}
      </div>
    </header>
  );
}

// Switching desks navigates to a fresh page. No approvals, drafts, or
// action handlers travel between the live desk and the rehearsal.
export function Modes({
  practice,
  challenge = false,
  liveHref = "/",
  practiceHref,
  challengeHref,
  signIn,
  busy,
  webOnly,
}: {
  practice: boolean;
  challenge?: boolean;
  liveHref?: string;
  practiceHref?: string;
  challengeHref?: string;
  signIn?: () => void;
  busy?: boolean;
  webOnly?: boolean;
}) {
  const liveCurrent = !practice && !challenge;
  return (
    <div className="modes" role="group" aria-label="Desk mode">
      {practice ? (
        <span className="patch" aria-current="true">
          Practice
        </span>
      ) : busy ? (
        <span
          aria-disabled="true"
          title="Finish the current task before switching."
        >
          Practice
        </span>
      ) : (
        <a
          href={practiceHref || "/?mode=practice"}
          referrerPolicy="no-referrer"
        >
          Practice
        </a>
      )}
      {challenge ? (
        <span className="patch" aria-current="true">
          Challenge
        </span>
      ) : challengeHref ? (
        <a
          href={challengeHref}
          aria-label="Beat the Elf · voice challenge"
          referrerPolicy="no-referrer"
        >
          Challenge
        </a>
      ) : null}
      {liveCurrent ? (
        <span className="patch live" aria-current="true">
          {webOnly ? "Web only" : "Live"}
        </span>
      ) : signIn ? (
        <button type="button" aria-label="Sign in to Live" onClick={signIn}>
          <Icon name="lock" /> Live
        </button>
      ) : (
        <a href={liveHref} aria-label="Open Live · sign-in required">
          <Icon name="lock" /> Live
        </a>
      )}
    </div>
  );
}

function Steps({
  view,
  step,
  mode,
}: {
  view: View;
  step: number;
  mode?: ReactNode;
}) {
  return (
    <div className="steps">
      <ol aria-label="Quote progress">
        {STEPS.map((label, index) => (
          <li
            key={label}
            aria-current={step === index ? "step" : undefined}
            className={step > index ? "done" : ""}
          >
            <span>{step > index ? <Icon name="check" /> : index + 1}</span>
            {label}
          </li>
        ))}
      </ol>
      {mode ?? (
        <b className={view.live ? "patch live" : "patch"}>
          {view.simulated ? "Practice" : view.live ? "Live" : "Web only"}
        </b>
      )}
    </div>
  );
}

function Crew({ view, act }: Props) {
  const leader = view.quotes.find(
    (q) => q.businessId === (view.choice || view.comparison?.best),
  );
  const price = leader?.total;
  const tag = useMemo(
    () =>
      sweater(
        price === undefined ? "?" : dollars(price),
        price === undefined
          ? "Taking notes"
          : view.choice
            ? "Your pick"
            : view.simulated
              ? "Practice"
              : "Best total",
      ),
    [price, view.choice, view.simulated],
  );
  const tickets = [view.work?.scopeTask, view.work?.researchTask].filter(
    (t) => !!t,
  );
  return (
    <div className="crew">
      <div className="briefing">
        <div className="jumper" dangerouslySetInnerHTML={{ __html: tag }} />
        {!view.work && !view.jobId ? (
          <ul>
            {CREW.map(([name, task]) => (
              <li key={name}>
                {name === "Dash" ? <Dash /> : <Elf name={name} />}
                <span>
                  <b>{name}</b> · {task}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <div>
            <h3>
              {view.simulated ? "Practice" : "Private"} ·{" "}
              {view.offline ? "Local rehearsal" : "Vercel Board"}
            </h3>
            {tickets.map((t) => (
              <p key={t.id}>
                <b>{t.by}</b> · {t.step === "scope" ? "Request" : "Shop check"}{" "}
                #{t.id} → report #{t.result}
              </p>
            ))}
            {!!view.records?.length && (
              <p>
                {view.records.length} {view.simulated && "simulated "}
                {view.records.length === 1 ? "call" : "calls"} ·{" "}
                {view.quotes.filter((q) => q.usable).length} comparable
              </p>
            )}
            {view.jobId && (
              <p>
                {view.sharePrices === false
                  ? "Rival prices stay private."
                  : "Only lower, complete offers can be used for a match."}
              </p>
            )}
          </div>
        )}
      </div>
      <Pinboard
        key={view.jobId ?? view.work?.id ?? "blank"}
        posts={view.posts ?? []}
        boardUrl={view.boardUrl}
        send={
          view.jobId
            ? (data) => act("post", { ...data, jobId: view.jobId! })
            : undefined
        }
      />
    </div>
  );
}

/** The agent and the disconnected rehearsal select exactly the same owner-facing controls. */
export function Board({
  voice = false,
  view,
  act,
  children,
  trouble,
  access,
  mode,
}: Props & {
  voice?: boolean;
  children?: ReactNode;
  trouble?: string;
  access?: ReactNode;
  mode?: ReactNode;
}) {
  const [text, setText] = useState("");
  const [drafts, setDrafts] = useState<{ id: string; title: string }[]>([]);
  const [checking, setChecking] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const [switching, setSwitching] = useState(false);
  const [switchError, setSwitchError] = useState("");
  const [boardOpen, setBoardOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const work = view.work;
  const active = !!(work || view.jobId);
  const calling = view.plans.find((p) => p.state === "calling");
  const step = !active
    ? 0
    : !view.jobId
      ? 1
      : calling ||
          view.plans.some((p) => p.kind === "quote" && p.state === "waiting")
        ? 2
        : 3;
  const currentId = view.jobId ?? work?.id ?? "";
  const requests = view.requests ?? [];
  const count = requests.length + drafts.length;
  const locked =
    checking ||
    switching ||
    !!calling ||
    !!view.queued?.length ||
    !!view.reviewing ||
    work?.phase === "researching";
  async function openRequest(id: string) {
    setSwitchError("");
    const draft = drafts.find((item) => item.id === id);
    setSwitching(true);
    try {
      // Unsubmitted text stays in this tab, even on a connected desk.
      if (active || (id && !draft))
        await act("switch", { base: view.revision!, id: draft ? "" : id });
      const remaining = drafts.filter((item) => item !== draft);
      if (!active && text.trim())
        remaining.unshift({ id: crypto.randomUUID(), title: text });
      setDrafts(remaining);
      setText(draft?.title ?? "");
      if (!id || draft) setFormKey((key) => key + 1);
      setBoardOpen(false);
    } catch (error) {
      setSwitchError(failure(error));
    } finally {
      setSwitching(false);
    }
  }
  const stage = [
    currentId,
    step,
    work?.revision,
    work?.phase,
    calling?.id,
    view.choice,
  ].join("-");
  const garage = (
    <Garage
      view={view}
      act={async (...args) => {
        setChecking(true);
        try {
          await act(...args);
        } finally {
          setChecking(false);
        }
      }}
    />
  );
  const panel = useRef<HTMLElement>(null);
  const last = useRef(stage);
  useEffect(() => {
    if (active) setText("");
    if (last.current === stage) return;
    last.current = stage;
    setConfirming(false);
    if (!active) {
      setBoardOpen(false);
      window.scrollTo(0, 0);
    } else if (
      document.activeElement === document.body ||
      panel.current?.contains(document.activeElement)
    ) {
      panel.current?.focus({ preventScroll: true });
      if ((panel.current?.getBoundingClientRect().top ?? 0) < 0)
        window.scrollTo(0, 0);
    }
  }, [stage, active]);

  return (
    <>
      <Hero compact={active}>
        {active && (
          <Do
            variant="reset"
            disabled={!!calling || work?.phase === "researching"}
            run={async () => {
              if (!view.simulated && !confirming) {
                setConfirming(true);
                return;
              }
              await act("reset", { base: view.revision! });
            }}
          >
            <Icon name="reset" /> {confirming ? "Confirm reset" : "Reset"}
          </Do>
        )}
      </Hero>
      <main className={active ? "active" : ""}>
        <nav className="requests" aria-label="Request management">
          <label htmlFor="requests">
            My requests <span>{count}</span>
          </label>
          <div className="request-picker">
            <select
              id="requests"
              value={currentId}
              disabled={locked || !count}
              onChange={(event) => void openRequest(event.target.value)}
            >
              {!active && (
                <option value="">
                  {count ? "Choose a request" : "No saved requests"}
                </option>
              )}
              {requests.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.title}
                </option>
              ))}
              {drafts.map((item) => (
                <option key={item.id} value={item.id}>
                  Draft · {item.title}
                </option>
              ))}
            </select>
            <Icon name="down" />
          </div>
          <button
            type="button"
            disabled={locked}
            onClick={() => void openRequest("")}
          >
            <Icon name="plus" /> New request
          </button>
        </nav>
        {switchError && (
          <p role="alert" className="trouble">
            {switchError}
          </p>
        )}
        <Steps view={view} step={step} mode={mode} />
        {trouble && (
          <p role="alert" className="trouble">
            {trouble}
          </p>
        )}
        {confirming && (
          <div className="row notice">
            Reset clears this request and drops unapproved calls.{" "}
            <button className="link" onClick={() => setConfirming(false)}>
              Keep this job
            </button>
          </div>
        )}
        {view.boardError && (
          <p role="alert" className="trouble">
            {view.boardError}{" "}
            {view.jobId && (
              <Do variant="link" run={() => act("sync", {})}>
                Retry Board sync
              </Do>
            )}
          </p>
        )}
        {step < 3 && !calling && <DashNote view={view} />}
        {step === 0 && !!view.garage?.receipts.length && garage}
        <section
          key={currentId}
          className="sheet"
          ref={panel}
          tabIndex={-1}
          aria-label={STEPS[step]}
        >
          {step === 0 && access}
          {step === 0 ? (
            <Request
              voice={voice}
              key={formKey}
              view={view}
              text={text}
              setText={setText}
              autoFocus={formKey > 0}
              act={async (...args) => {
                setChecking(true);
                try {
                  await act(...args);
                } finally {
                  setChecking(false);
                }
              }}
            />
          ) : work?.phase === "details" ? (
            <Details key={work.revision} view={view} act={act} />
          ) : work?.phase === "researching" ? (
            <Researching view={view} />
          ) : calling ? (
            <InProgress view={view} act={act} plan={calling} />
          ) : step < 3 ? (
            <FirstCalls view={view} act={act} />
          ) : (
            <Compare key={view.jobId} view={view} act={act} />
          )}
        </section>
        {step === 0 && !view.garage?.receipts.length && garage}
        <details
          className="breakroom"
          open={boardOpen}
          onToggle={(e) => setBoardOpen(e.currentTarget.open)}
        >
          <summary>
            <span aria-hidden="true" className="pinhead" /> Break room board
            {!!view.posts?.length && (
              <small>
                {view.posts.length} {view.posts.length === 1 ? "post" : "posts"}
              </small>
            )}
            <Icon name="down" />
          </summary>
          {boardOpen && <Crew view={view} act={act} />}
        </details>
        {step !== 0 && access}
        {children}
      </main>
    </>
  );
}
