import { sections } from "../../src/brief.ts";
import { checkNotes, clarify, incompletePrice } from "../../src/check-notes.ts";
import { scopeFor } from "../../src/intake.ts";
import { dollars } from "../../src/money.ts";
import { CALLERS } from "../../src/posts.ts";
import type { View } from "../../src/view.ts";
import {
  approval,
  Do,
  Elf,
  Icon,
  Source,
  tidy,
  type Plan,
  type Props,
} from "./controls.tsx";

export const assigned = (view: View, id: string) =>
  CALLERS[Object.keys(view.names).indexOf(id)] ?? "Pip";

export function Scope({
  view,
  short = false,
}: {
  view: View;
  short?: boolean;
}) {
  const draft = view.work?.draft;
  const summary = draft && !view.jobId ? scopeFor(draft) : undefined;
  const title = view.title || summary?.title;
  const extras = view.extras ?? summary?.extras?.map((s) => s.label);
  const items = view.scope ?? summary?.scope.map((s) => s.label);
  return (
    <div className="scope">
      <h3>
        {title}
        {draft?.kind === "pads" && (
          <> · {draft.service === "parts" ? "Parts only" : "Installed"}</>
        )}
        {draft && <> · {draft.area}</>}
      </h3>
      {!short && (
        <p>
          Include {items?.join(", ")}.{" "}
          {extras?.length ? (
            <strong>Price separately — {extras.join(", ")}.</strong>
          ) : null}
        </p>
      )}
    </div>
  );
}

export function Script({ plan }: { plan: Plan }) {
  return (
    <details className="script">
      <summary>
        Full script and permissions <Icon name="down" />
      </summary>
      <p>“{plan.opening}”</p>
      {sections(plan).map((section) => (
        <p key={section}>{section}</p>
      ))}
      <p>{plan.task}</p>
    </details>
  );
}

export function GroundRules({ view }: Pick<Props, "view">) {
  return (
    <p className="guard">
      <Icon name="safe" />
      <span>
        {view.simulated ? (
          view.offline ? (
            "Fictional shops and calls. No real dialing."
          ) : (
            "Real listings. Calls and prices are simulated. No one is contacted."
          )
        ) : (
          <>
            The AI gives your first name and {tidy(view.callback!)}. It
            announces the transcript. No bookings or commitments.
          </>
        )}
      </span>
    </p>
  );
}

function Skipped({ view }: Pick<Props, "view">) {
  const result = view.work?.result;
  if (!result?.skipped.length) return null;
  return (
    <details className="skipped">
      <summary>
        Why Holly skipped {result.skipped.length}{" "}
        {result.skipped.length === 1 ? "listing" : "listings"}
        <Icon name="down" />
      </summary>
      <ul>
        {result.skipped.map((entry, i) => (
          <li key={i}>
            <strong>{entry.site}</strong> · {entry.reason}
          </li>
        ))}
      </ul>
    </details>
  );
}

export function Researching({ view }: Pick<Props, "view">) {
  const { draft } = view.work!;
  return (
    <div role="status" className="intro">
      <div className="portrait">
        <Elf name="Holly" />
        <span>Holly</span>
      </div>
      <div>
        <h2>Checking {view.offline ? "practice listings" : "shop pages"}…</h2>
        <p>
          {draft.terms} · {draft.area}
        </p>
        <p>
          I’m checking the service, location and published phone number. No
          calls yet.
        </p>
      </div>
    </div>
  );
}

/** One shop per row. Website copy is only ever rendered as a text node. */
function Shop({
  view,
  act,
  id,
  index,
  plan,
}: Props & { id: string; index: number; plan?: Plan | undefined }) {
  const found = view.work?.result?.shops.find((s) => s.id === id);
  const info = view.phones[id] ?? found;
  if (!info) return null;
  const name = view.names[id] ?? found?.name;
  const proof = info.evidence;
  const by = CALLERS[index] ?? "Holly";
  return (
    <details className="shop">
      <summary>
        <Elf name={plan ? by : "Holly"} />
        <span className="about">
          <strong>{name}</strong>
          <span className="main-line">
            <Icon name="phone" /> {tidy(info.phone)}
          </span>
          <span className="reason">{proof?.reason ?? info.source}</span>
        </span>
        <span className="toggle">
          <Icon name="down" />
        </span>
      </summary>
      <div className="inside">
        <p>
          <b>{plan ? by + "’s call" : "Holly’s source"}</b> ·{" "}
          <Source shop={info} />
        </p>
        {proof?.excerpt && <blockquote>{proof.excerpt}</blockquote>}
        {plan && (
          <>
            <Script plan={plan} />
            <div className="row">
              <Do
                run={() => act("skip", { id: plan.id })}
                variant="link"
                label={`Drop ${name}`}
              >
                Drop from round
              </Do>
              <Do
                run={() => act("approve", approval(plan))}
                disabled={!view.linked || !!view.boardError}
                label={`${view.simulated ? "Simulate" : "Approve"} only ${name}`}
              >
                {view.simulated
                  ? "Simulate just this call"
                  : "Approve just this call"}
              </Do>
            </div>
          </>
        )}
      </div>
    </details>
  );
}

export function FirstCalls({ view, act }: Props) {
  const work = view.work;
  const result = work?.result;
  const waiting = view.plans.filter(
    (p) => p.kind === "quote" && p.state === "waiting",
  );
  const ids = view.jobId
    ? waiting.map((p) => p.businessId)
    : (result?.shops.map((s) => s.id) ?? []);
  const count = ids.length;
  const calls = `${count} ${view.simulated ? "practice " : ""}call${count === 1 ? "" : "s"}`;
  const retry = waiting.find((plan) => plan.id.endsWith("-again"));
  const original = waiting.filter(
    (plan) => plan !== retry && !plan.id.endsWith("-again"),
  );
  const title = !count ? (
    "No matching shops yet."
  ) : !view.jobId ? (
    "Holly’s shortlist"
  ) : (
    <>
      Review {count}{" "}
      {view.simulated && <span className="wide-mode">practice </span>}call
      {count === 1 ? "" : "s"}.
    </>
  );
  const canEdit = !!work && !view.records?.length;
  const simulated = result?.mode === "fixture";
  return (
    <>
      <div className="row heading">
        <h2>{title}</h2>
        {canEdit && (
          <Do variant="link" run={() => act("edit", { base: view.revision! })}>
            Edit request
          </Do>
        )}
      </div>
      <Scope view={view} />
      {work?.warning && (
        <p className="notice" role="alert">
          {work.warning}
        </p>
      )}
      {result?.issue && (
        <p className="notice" role="status">
          {result.issue}
        </p>
      )}
      {count > 0 ? (
        <>
          <p className="byline">
            {simulated
              ? "Fictional shops"
              : result?.mode === "owner"
                ? "You confirmed these main lines"
                : "Review the sources and main lines"}{" "}
            · Expand for {view.jobId ? "scripts and controls" : "evidence"}
          </p>
          <div className="shop-list">
            {ids.map((id) => (
              <Shop
                key={id}
                view={view}
                act={act}
                id={id}
                index={Object.keys(view.names).indexOf(id)}
                plan={waiting.find((p) => p.businessId === id)}
              />
            ))}
          </div>
        </>
      ) : (
        <p>
          Check the town, try a broader service or{" "}
          {view.offline
            ? "remove a named shop to use the sample list"
            : "add a business main line you’ve verified"}
          .
        </p>
      )}
      <div className="row auxiliaries">
        {view.jobId && <GroundRules view={view} />}
        <Skipped view={view} />
      </div>
      {!!count && !view.linked && (
        <p>
          Sign in to your call agent to review calls. Signing in never starts
          one.
        </p>
      )}
      {!!count && (view.live || view.simulated) && (
        <div className="authorize">
          {!view.linked ? (
            <Do variant="primary" run={() => act("signin", {})}>
              Sign in to DIGITS <Icon name="next" />
            </Do>
          ) : !view.jobId ? (
            <Do
              variant="primary"
              run={() => act("prepare", { base: view.revision! })}
            >
              Prepare for review <Icon name="next" />
            </Do>
          ) : retry ? (
            <Do
              variant="primary"
              run={() => act("approve", approval(retry))}
              disabled={!!view.boardError}
            >
              {view.simulated ? "Simulate" : "Approve"} retry for{" "}
              {view.names[retry.businessId]} <Icon name="next" />
            </Do>
          ) : (
            <Do
              variant="primary"
              run={() => act("collect", original.map(approval))}
              disabled={!!view.boardError}
            >
              {view.simulated ? "Run" : "Approve and start"} {calls}{" "}
              <Icon name="next" />
            </Do>
          )}
        </div>
      )}
      {!view.live && !view.simulated && !!count && (
        <p className="notice">
          Web research only. No phone agent is connected. Save the shop details
          or link DIGITS to request prices.
        </p>
      )}
      {!!view.quotes.length && (
        <section className="history">
          <h3>{view.simulated ? "Simulated prices" : "Prices so far"}</h3>
          {view.quotes.map((quote) => (
            <div key={quote.businessId} className="log">
              <b>{quote.name}</b> ·{" "}
              {quote.total !== undefined ? dollars(quote.total) : "No total"} ·{" "}
              {quote.usable ? "Full price" : "Set aside"}
              {quote.problems[0] && <p>{quote.problems[0]}</p>}
              {view.records
                ?.filter((r) => r.businessId === quote.businessId)
                .map((r) => (
                  <Transcript key={r.planId} view={view} id={r.planId} />
                ))}
            </div>
          ))}
        </section>
      )}
      {!!view.records?.length && <History view={view} act={act} />}
    </>
  );
}

export function InProgress({ view, act, plan }: Props & { plan: Plan }) {
  const current = view.records?.find((r) => r.planId === plan.id);
  const by = assigned(view, plan.businessId);
  const name = view.names[plan.businessId];
  const queued = view.plans.filter((p) => view.queued?.includes(p.id));
  return (
    <>
      <div className="row heading">
        <h2>
          {view.simulated ? "Practice call" : "On the phone"} · {name}
        </h2>
        <Do variant="primary stop" run={() => act("hangup", { id: plan.id })}>
          <Icon name="phone" /> {queued.length ? "Stop round" : "Hang up"}
        </Do>
      </div>
      <Scope view={view} short />
      <div className="now" role="status">
        <Elf name={by} />
        <div>
          <h3>
            {by} · {tidy(plan.phone)}
          </h3>
          {view.callProgress && <p>{view.callProgress}</p>}
          {current?.lines.length ? (
            current.lines.slice(-2).map((l, i) => (
              <p key={i}>
                <b>{l.speaker === "agent" ? by : name}</b> “{l.text}”
              </p>
            ))
          ) : (
            <p>
              {view.simulated
                ? "Starting the simulation…"
                : "Waiting for a response…"}
            </p>
          )}
        </div>
      </div>
      {queued.length > 0 && <h3>Up next · One call at a time</h3>}
      {queued.map((next) => (
        <div className="row queued" key={next.id}>
          <span>
            <b>{view.names[next.businessId]}</b> · {tidy(next.phone)}
          </span>
          <Do
            variant="link"
            label={`Drop ${view.names[next.businessId]}`}
            run={() => act("skip", { id: next.id })}
          >
            Drop
          </Do>
        </div>
      ))}
      {view.quotes.map((quote) => (
        <p key={quote.businessId} className="queued">
          {quote.name} ·{" "}
          {quote.total !== undefined ? dollars(quote.total) : "No total"} ·{" "}
          {quote.usable ? "Full price" : "Needs review"}
        </p>
      ))}
      <small>
        {view.simulated ? "Simulated conversation" : "Live call"} · Stopping
        discards this call and cancels the queue.
      </small>
    </>
  );
}

export function Transcript({ view, id }: Pick<Props, "view"> & { id: string }) {
  const record = view.records?.find((r) => r.planId === id);
  if (!record) return null;
  return (
    <details className="transcript">
      <summary>
        {view.simulated && "Simulated "}
        {record.kind === "quote" ? "Call" : "Callback"} transcript and audit
        <Icon name="down" />
      </summary>
      {record.readbackChecked && (
        <p>
          The original audit flagged a price. A second check matched the
          readback to the shop’s words. This call remains set aside.
        </p>
      )}
      {record.slips.map((s, i) => (
        <p key={i} className="notice">
          {record.readbackChecked && "Original flag · "}
          {s.why} “{s.said}”
        </p>
      ))}
      {record.lines.map((l, i) => (
        <p key={i}>
          <b>
            {l.speaker === "agent"
              ? assigned(view, record.businessId)
              : view.names[record.businessId]}
          </b>{" "}
          “{l.text}”
        </p>
      ))}
      {!record.lines.length && <p>No transcript received.</p>}
      {!!record.lines.length && !record.slips.length && (
        <small>No problems flagged by the call audit.</small>
      )}
    </details>
  );
}

function CallToCheck({ view, act, plan }: Props & { plan: Plan }) {
  const record = view.records?.find((r) => r.planId === plan.id);
  const safe =
    record &&
    ((plan.failure === "no_price" && !record.slips.length) ||
      record.readbackChecked);
  const notes = safe ? checkNotes(record.lines) : [];
  const price = safe ? incompletePrice(record.lines) : undefined;
  const shop = view.phones[plan.businessId];
  const separateRotors =
    view.work?.draft.kind === "pads" &&
    view.work.draft.service === "installed" &&
    (view.work.draft.rotors === "separate" ||
      view.work.draft.rotors === "inspect");
  const by = assigned(view, plan.businessId);
  return (
    <article className="call-check">
      <div className="who">
        <Elf name={by} />
        <span>
          <b>
            {view.names[plan.businessId]}{" "}
            {plan.kind === "bargain" && "callback"}
          </b>
          {tidy(plan.phone)}
        </span>
      </div>
      {shop?.url && (
        <p>
          <Source shop={shop} />
        </p>
      )}
      {notes.length ? (
        <>
          {price ? (
            <div className="partial-price">
              <b>{price.amount}</b>
              <span>
                {price.label}
                {price.sum && <small>{price.sum} · Calculated</small>}
              </span>
            </div>
          ) : (
            <small className="incomplete">
              Incomplete · {view.simulated ? "Practice" : "Shop"} excerpts
            </small>
          )}
          {notes.map((note) => (
            <blockquote key={note}>“{note}”</blockquote>
          ))}
          <p>
            <b>Ask next</b> · {clarify(notes, separateRotors)}
          </p>
        </>
      ) : (
        <p>{plan.note || "Dropped from the round."}</p>
      )}
      <div className="check-tools">
        <Transcript view={view} id={plan.id} />
        {!view.choice && view.retry.includes(plan.id) && (
          <Do
            variant="link"
            label={`Prepare one retry for ${view.names[plan.businessId]}`}
            run={() => act("retry", { id: plan.id })}
          >
            Prepare one retry
          </Do>
        )}
      </div>
    </article>
  );
}

export function History({ view, act }: Props) {
  const flags = view.plans.filter(
    (p) =>
      p.note ||
      p.state === "failed" ||
      (p.kind === "quote" && p.state === "skipped"),
  );
  if (!flags.length) return null;
  return (
    <section className="history">
      <h3>Calls to check</h3>
      <p className="byline">
        These calls can’t back a price match. Any retry needs a new approval.
      </p>
      <div className="check-list">
        {flags.map((plan) => (
          <CallToCheck key={plan.id} view={view} act={act} plan={plan} />
        ))}
      </div>
    </section>
  );
}
