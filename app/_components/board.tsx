"use client";

import { useState, type ReactNode } from "react";
import { sections, type CallFields } from "../../src/brief.ts";
import type { Approval } from "../../src/engine.ts";
import { dollars } from "../../src/money.ts";
import type { View, ViewQuote } from "../../src/view.ts";
import { Elf, Pinboard } from "./pinboard.tsx";
import { CALLERS } from "../../src/posts.ts";
import { sweater } from "./sweater.ts";

export type Act = (...args: ["collect", Approval[]] | [
  "post" | "sync" | "hangup" | "skip" | "retry" | "choose" | "signin", Record<string, string>
 ] | ["approve", CallFields & { id: string; opening: string; task: string }]) => Promise<void>;

function cheapest(view: View) {
  return view.quotes.filter((quote) => quote.usable).sort((a, b) => (a.total ?? 0) - (b.total ?? 0))[0];
}

/** A button that waits for its action and shows a refusal beside it. */
function Do({ run, quiet, children, id }: { readonly run: () => Promise<void>; readonly quiet?: boolean; readonly children: ReactNode; readonly id?: string }) {
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState("");

  return (
    <>
      <button
        type="button"
        id={id}
        className={quiet ? "quiet" : undefined}
        disabled={busy}
        onClick={() => {
          setBusy(true);
          setTrouble("");
          run().catch((error: unknown) => setTrouble(error instanceof Error ? error.message : "That did not work.")).finally(() => setBusy(false));
        }}
      >
        {children}
      </button>
      {trouble ? <p className="trouble" role="alert">{trouble}</p> : null}
    </>
  );
}

const tidy = (phone: string) => phone.replace(/^\+1(\d{3})(\d{3})(\d{4})$/, "($1) $2-$3");

function Source({ shop }: { readonly shop: View["phones"][string] }) {
  return shop.url ? <a href={shop.url} target="_blank" rel="noreferrer noopener">{shop.source}</a> : <>{shop.source}</>;
}

const STATES = { waiting: "waits for your OK", calling: "on the phone", done: "answered", failed: "Call failed", skipped: "dropped" };

/** Every shop it means to ask, before any call. Any of them can be dropped here. */
function Shops({ view, act }: { readonly view: View; readonly act: Act }) {
  const first = view.plans.filter((plan) => plan.kind === "quote" && !plan.id.endsWith("-again"));

  const waiting = first.filter(plan => plan.state === "waiting");
  const calling = view.plans.find(plan => plan.state === "calling");
  const calls = waiting.map(({ id, opening, task, brief, permissions, businessId }) => ({ id, opening, task, brief, permissions, phone: view.phones[businessId]?.phone ?? "" }));
  if (!first.length) {
    return null;
  }

  return (
    <section className="wide workshop">
      <h2>Elf call crew</h2>
      <p>{view.quotes.filter(q => q.usable).length} complete quotes · {first.filter(p => p.state === "done" || p.state === "failed").length} of {first.filter(p => p.state !== "skipped").length} first calls finished</p>
      <ul className="shops">
        {first.map((plan, index) => {
          const shop = view.phones[plan.businessId];
          const latest = view.plans.find(p => p.id === plan.id + "-again") ?? plan;

          const elf = CALLERS[index] ?? "Elf";
          const quote = view.quotes.find(q => q.businessId === plan.businessId);
          return (
            <li key={plan.id}>
              <div className="crew"><Elf name={elf} />{elf}</div>
              <span>
                <b>{view.names[plan.businessId]}</b>
                {shop ? <> <span className="number">{tidy(shop.phone)}</span></> : null}
                {shop?.source ? <small>Number from <Source shop={shop} /></small> : null}
              </span>
              <em>{quote?.total !== undefined ? dollars(quote.total) + (quote.usable ? " all in" : " · check scope") :
                view.queued?.includes(plan.id) ? "Queued" : (latest.state === "calling" && view.callProgress) || latest.note || (latest.state === "done" ? "No quote" : STATES[latest.state])}</em>
              {view.retry.includes(plan.id) && !calling ? <Do quiet run={() => act("retry", { id: plan.id })}>Review retry</Do> : null}
              {plan.state === "waiting" ? <Do quiet run={() => act("skip", { id: plan.id })}>Drop</Do> : null}
            </li>
          );
        })}
      </ul>
      {calling ? <div className="dispatch">
        <b>{view.callProgress ?? "On the line"} · {view.names[calling.businessId]} · {view.queued?.length ?? 0} queued</b>
        <Do run={() => act("hangup", { id: calling.id })}>Hang up and stop</Do>
      </div> : waiting.length > 1 && view.linked ? <>
        <details>
          <summary>Review all {waiting.length} call scripts</summary>
          {waiting.map(p => <div key={p.id}><h3>{view.names[p.businessId]}</h3><pre>{[p.opening, ...sections(p), p.task].join("\n\n")}</pre></div>)}
        </details>
        <div className="dispatch">
          <Do id="collect" run={() => act("collect", calls)}>
            {view.live ? `Call all ${waiting.length} shops for quotes` : `Run ${waiting.length} practice calls`}
          </Do>
          <small>One at a time. No bookings. Callbacks need another OK.</small>
        </div>
      </> : null}
    </section>
  );
}

export function Hero({ view }: { readonly view: View }) {
  const top = cheapest(view);
  const saved = top?.total === undefined ? 0 : Math.min(...view.quotes.map((quote) => quote.first ?? Infinity)) - top.total;
  const note = !top ? "no quotes yet" : saved > 0 ? `haggled ${dollars(saved)} off` : "best so far";

  return (
    <header>
      <div className="mast"><h1>Haggle Bells</h1>
      <p>{view.live ? view.title || "You pick the job. The elves work the phones." : `Practice mode: made-up answers, no real calls.${view.title ? ` ${view.title}.` : ""}`}</p></div>
      {/* The drawing is built from our own shapes, and its two texts are escaped. */}
      <div id="sweater" dangerouslySetInnerHTML={{ __html: sweater(top?.total === undefined ? "$???" : dollars(top.total), note) }} />
    </header>
  );
}

function Next({ view, act }: { readonly view: View; readonly act: Act }) {
  const calling = view.plans.find((plan) => plan.state === "calling");
  const plan = view.plans.find((candidate) => candidate.state === "waiting");
  const troubled = view.plans.filter(candidate => candidate.note && !view.plans.some(p => p.id === candidate.id + "-again")).at(-1);
  const picked = view.quotes.find((quote) => quote.businessId === view.choice);
  const name = (id: string) => view.names[id] ?? "the shop";
  let title: string;
  let body: ReactNode;

  if (!view.linked) {
    title = "Link your call agent";
    body = (
      <>
        <p>You sign in on your call agent's own page and approve Haggle Bells there. No call starts from this.</p>
        <Do run={() => act("signin", {})}>Sign in</Do>
      </>
    );
  } else if (calling) {
    title = view.callProgress ?? `Talking to ${name(calling.businessId)}`;
    body = (
      <>
        <p>{view.live ? "Answer each request on your call agent's Calls page. Silence means no. It can’t book or pay." : "This practice call uses made-up answers."}</p>
        <Do id="hangup" key={calling.id} run={() => act("hangup", { id: calling.id })}>Hang up and stop</Do>
      </>
    );
  } else if (plan?.kind === "bargain" && view.reviewing) {
    title = "Crew huddle";
    body = <p>The elves are checking each other’s quotes and planning callbacks.</p>;
  } else if (plan) {
    const shop = view.phones[plan.businessId];
    const { id, opening, task, brief, permissions } = plan;
    title = `${plan.kind === "bargain" ? "Call back" : "Call"} ${name(plan.businessId)}?`;
    body = (
      <>
        <p>
          {plan.kind === "quote"
            ? "It asks for the full price and what's included."
            : plan.leverage
              ? `It may use one real price: ${dollars(plan.leverage.cents)} from ${name(plan.leverage.fromBusinessId)}, without naming them.`
              : "The elf will ask about discounts without sharing a rival price."}
        </p>
        <p>
          <b className="number">{shop ? tidy(shop.phone) : null}</b>
          {shop?.source ? <> from <Source shop={shop} /></> : null}
        </p>
        {view.callback ? <p>Shops get <b className="number">{tidy(view.callback)}</b> to call back, {view.live ? "the number your call agent dials from" : "a made-up number for practice"}.</p> : null}
        <blockquote>{plan.opening}</blockquote>
        {plan.permissions && <p>Quotes only. A change of scope needs your OK each time. No bookings or payments.</p>}
        <details>
          <summary>Everything it's told</summary>
          {sections(plan).map((section) => <pre key={section}>{section}</pre>)}
          <pre>{plan.task}</pre>
        </details>
        <div className="row">
          <Do id="go" key={plan.id} run={() => act("approve", { id, opening, task, brief, permissions })}>
            {view.live ? "Place this real call" : "Place practice call"}
          </Do>
          <Do quiet run={() => act("skip", { id: plan.id })}>Skip</Do>
        </div>
      </>
    );
  } else if (picked) {
    title = `${picked.name} at ${dollars(picked.total ?? 0)}`;
    body = <p>That's your pick. Nothing is booked: calling back to say yes is yours to do.</p>;
  } else if (view.plans.length === 0) {
    title = "What are we haggling for?";
    body = <p>Tell Haggle Bells what you need. It finds the shops, and each call shows up here for your OK.</p>;
  } else {
    title = cheapest(view) ? "Your turn to pick" : "No usable quotes";
    body = <p>{cheapest(view) ? "Every call is done. Choose a quote below, or walk away." : "None of the calls ended with a full price."}</p>;
  }

  return (
    <section aria-live="polite" className="ask">
      <h2 id="ask-title">{title}</h2>
      {body}
      {troubled && !calling ? (
        <>
          <p className="note">{name(troubled.businessId)}: {troubled.note}</p>
          {view.retry.includes(troubled.id) ? <Do quiet run={() => act("retry", { id: troubled.id })}>Try them once more</Do> : null}
        </>
      ) : null}
    </section>
  );
}

function Call({ view }: { readonly view: View }) {
  const { record } = view;
  const name = record ? (view.names[record.businessId] ?? "The shop") : "";

  return (
    <section>
      <h2>{record ? `${record.kind === "bargain" ? "Callback to" : "Call to"} ${name}` : "The call"}</h2>
      <ol className="talk" id="call">
        {record?.lines.map((line, index) => (
          <li key={index} className={line.speaker === "agent" ? "ours" : undefined}>
            <b>{line.speaker === "agent" ? "Haggle Bells" : name}</b>
            {line.text}
          </li>
        ))}
        {record?.lines.length ? null : <li>{record ? "Ringing." : "Nobody has been called yet. The conversation shows up here as it happens."}</li>}
        {record?.slips.map((slip, index) => <li key={`slip${index}`} className="trouble">Rule broken: {slip.why}</li>)}
      </ol>
    </section>
  );
}

function Quote({ quote, most, done, picked, live, act }: { readonly quote: ViewQuote; readonly most: number; readonly done: boolean; readonly picked: boolean; readonly live: boolean; readonly act: Act }) {
  const dropped = quote.first !== undefined && quote.total !== undefined && quote.first > quote.total;

  return (
    <div className={`quote${picked ? " picked" : ""}`}>
      <h3>{quote.name}</h3>
      <div className="price">
        <strong>{quote.total === undefined ? "No total" : dollars(quote.total)}</strong>
        {live ? null : <span className="fake">made up</span>}
        {dropped ? <span>was {dollars(quote.first ?? 0)}</span> : null}
      </div>
      <div className="bar"><i style={{ width: `${Math.round(((quote.total ?? 0) / most) * 100)}%` }} /></div>
      <ul>
        {(quote.problems.length ? quote.problems : ["Covers all the work, and the price adds up."]).map((text) => <li key={text}>{text}</li>)}
        {quote.extras.map(([label, said]) => <li key={label}>{label.charAt(0).toUpperCase() + label.slice(1)}: {said}</li>)}
      </ul>
      {done && quote.usable && !picked ? <Do quiet run={() => act("choose", { businessId: quote.businessId })}>Pick this one</Do> : null}
    </div>
  );
}

export function Board({ view, act }: { readonly view: View; readonly act: Act }) {
  const most = Math.max(1, ...view.quotes.map((quote) => Math.max(quote.first ?? 0, quote.total ?? 0)));
  if (!view.plans.length && view.linked) return null;
  const done = !view.plans.some((plan) => plan.state === "waiting" || plan.state === "calling");

  return (
    <>
      <Shops view={view} act={act} />
      {view.boardError ? <section className="wide"><p role="alert">{view.boardError}</p><Do run={() => act("sync", {})}>Retry sync</Do></section> : null}
      {view.jobId ? <Pinboard key={view.jobId} posts={view.posts ?? []} live={view.live} boardUrl={view.boardUrl}
        send={data => act("post", { ...data, jobId: view.jobId! })} /> : null}
      <div className={view.record ? "side" : "wide"}><Next view={view} act={act} /></div>
      {view.record ? <Call view={view} /> : null}
      {view.quotes.length ? <section className="wide">
        <h2>Quotes so far</h2>
        <div id="quotes">
          {view.quotes.map((quote) => (
            <Quote key={quote.businessId} quote={quote} most={most} done={done} picked={view.choice === quote.businessId} live={view.live} act={act} />
          ))}
        </div>
      </section> : null}
    </>
  );
}
