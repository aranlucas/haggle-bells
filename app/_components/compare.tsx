import { useEffect, useRef, useState } from "react";
import { dollars } from "../../src/money.ts";
import type { ViewQuote } from "../../src/view.ts";
import type { Scenario } from "../../src/workshop.ts";
import {
  assigned,
  GroundRules,
  History,
  Scope,
  Script,
  Transcript,
} from "./calls.tsx";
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

type Review = (p: Plan) => void;

function Callback({
  view,
  act,
  plan,
  back,
}: Props & { plan: Plan; back: () => void }) {
  const source = view.quotes.find(
    (q) => q.businessId === plan.leverage?.fromBusinessId,
  );
  const offer = view.quotes.find((q) => q.businessId === plan.businessId)!;
  const shop = view.phones[plan.businessId]!;
  const header = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    header.current?.focus();
  }, []);
  return (
    <>
      <button className="link" onClick={back}>
        ← Back to comparison
      </button>
      <div className="intro">
        <div className="portrait">
          <Elf name={assigned(view, plan.businessId)} />
          <span>{assigned(view, plan.businessId)}</span>
        </div>
        <div>
          <h2 ref={header} tabIndex={-1}>
            {source ? "Review price match" : "Review one callback"}
          </h2>
          <h3>
            {offer.name} · {tidy(plan.phone)}
          </h3>
          <p>
            <Source shop={shop} />
          </p>
        </div>
      </div>
      <Scope view={view} />
      <aside className="reasoning">
        {source && plan.leverage ? (
          <>
            <b>
              {view.simulated ? "Fictional practice offer" : "Same-work offer"}{" "}
              · {source.name}
            </b>
            <blockquote>“{source.proof}”</blockquote>
            <p>
              The elf may say “{plan.leverage.claim}” and ask once to match or
              beat it. The other shop’s name stays private.
            </p>
          </>
        ) : (
          <p>
            {offer.asks.join(" ")} The elf may ask once for a discount. No rival
            price will be shared.
          </p>
        )}
      </aside>
      <p>
        <b>Opening</b> “{plan.opening}”
      </p>
      <Script plan={plan} />
      <GroundRules view={view} />
      <div className="row actions">
        <Do variant="link" run={() => act("skip", { id: plan.id })}>
          Drop this callback
        </Do>
        {view.linked ? (
          <Do
            variant="primary"
            disabled={!!view.boardError || !!view.reviewing}
            run={() => act("approve", approval(plan))}
          >
            {view.simulated ? "Run practice callback" : "Approve one callback"}{" "}
            <Icon name="next" />
          </Do>
        ) : (
          <Do run={() => act("signin", {})}>Sign in to DIGITS</Do>
        )}
      </div>
    </>
  );
}

function QuoteRow({
  view,
  act,
  quote,
  best,
  scenario,
  review,
}: Props & {
  quote: ViewQuote;
  best: boolean;
  scenario: Scenario | undefined;
  review: Review;
}) {
  const [open, setOpen] = useState(false);
  const { businessId: id, name, proof, detail, usable, total, first } = quote;
  const shop = view.phones[id]!;
  const plan = view.plans.find(
    (p) => p.kind === "bargain" && p.businessId === id && p.state === "waiting",
  );
  const records = view.records?.filter((r) => r.businessId === id);
  const by = assigned(view, id);
  const extra = scenario?.amounts.find((x) => x.businessId === id);
  const amount =
    total === undefined || (!usable && scenario)
      ? undefined
      : scenario
        ? extra
          ? total + extra.additional
          : undefined
        : total;
  const held = !usable || (scenario && !extra);
  const changed =
    !scenario && first !== undefined && total !== undefined && first !== total;
  const explanation = !usable
    ? quote.problems[0]?.replace(
        " of the total is not explained by the price and fees they listed.",
        " unexplained",
      ) || "Check the date and supporting words."
    : undefined;
  const words =
    scenario && extra ? extra.words : !usable && detail ? detail : proof;
  const chosen = view.choice === id;
  const canPick = !scenario && usable && total !== undefined && !view.choice;
  const label = chosen
    ? "Your pick"
    : held
      ? "Set aside"
      : best
        ? scenario
          ? "Lowest sum"
          : "Best full price"
        : "";
  const badge = held ? "held" : chosen || best ? "best" : "";
  return (
    <article className={`quote ${badge}`}>
      <div className="offer">
        {canPick ? (
          <button
            className="evidence"
            aria-expanded={open}
            aria-label={`${open ? "Hide" : "Show"} details for ${name}`}
            onClick={() => setOpen(!open)}
          >
            <Elf name={by} />
            <span>
              {name}
              <small>
                {view.simulated && "Practice · "}
                {open ? "Hide details" : "See details"} <Icon name="down" />
              </small>
            </span>
          </button>
        ) : (
          <div className="evidence">
            <Elf name={by} />
            <span>
              {name}
              <small>
                {by} · {view.simulated ? "Practice call" : "Shop call"}
              </small>
            </span>
          </div>
        )}
        <div className="cost">
          <b>{amount !== undefined ? dollars(amount) : "—"}</b>
          {changed && <span className="before">was {dollars(first)}</span>}
          {label && <span className="badge">{label}</span>}
        </div>
        <div className="words">
          {words && <q>{words}</q>}
          {explanation && (
            <small>
              {explanation}
              {quote.includes.some(
                (item) => item.answer !== "yes" && /fees|tax/i.test(item.label),
              ) && " · Fees and tax unconfirmed"}
            </small>
          )}
          {scenario && !extra && <small>No comparable add-on price.</small>}
          {scenario && extra && total !== undefined && (
            <small>
              {dollars(total)} + {dollars(extra.additional)} · Calculated
            </small>
          )}
          {!scenario &&
            usable &&
            quote.extras
              .filter(([key]) => !key.includes("inspection"))
              .slice(0, 1)
              .map(([key, value]) => (
                <small key={key}>
                  {key} · {value} separately
                </small>
              ))}
        </div>
        {canPick ? (
          <Do
            variant="pick"
            label={`Pick ${name} at ${dollars(total)}`}
            disabled={!!view.reviewing}
            run={() =>
              act("choose", { businessId: id, jobId: view.jobId!, total })
            }
          >
            Pick
          </Do>
        ) : (
          <button
            type="button"
            className="pick"
            aria-label={`${open ? "Close" : "Details"} · ${name}`}
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {open ? "Close" : "Details"}
          </button>
        )}
      </div>
      {open && (
        <div className="inside quote-details">
          <p>
            <b>
              {by} · {tidy(shop.phone)}
            </b>{" "}
            · <Source shop={shop} /> ·{" "}
            {new Date(quote.heardAt).toLocaleString()}
          </p>
          <div className="columns">
            <div>
              <h3>What the shop said</h3>
              {proof && <blockquote>“{proof}”</blockquote>}
              {detail && detail !== proof && (
                <blockquote>“{detail}”</blockquote>
              )}
              {quote.base !== undefined && (
                <p>Base price · {dollars(quote.base)}</p>
              )}
              {quote.fees.map((f, i) => (
                <p key={i}>
                  {f.label} · {dollars(f.cents)}
                </p>
              ))}
              <p>
                Availability ·{" "}
                {quote.availability ? (
                  <q>{quote.availability}</q>
                ) : (
                  "Unconfirmed"
                )}
              </p>
            </div>
            <div>
              <h3>In the common total</h3>
              {quote.includes.map((entry, i) => (
                <p key={i}>
                  {entry.answer === "yes"
                    ? "✓"
                    : entry.answer === "unknown"
                      ? "Unclear ·"
                      : "Excluded ·"}{" "}
                  {entry.label}
                </p>
              ))}
              {!!view.extras?.length && <h3>Separate questions</h3>}
              {view.extras?.map((label) => (
                <p key={label}>
                  {label} ·{" "}
                  {quote.extras.find(([key]) => key === label)?.[1] ??
                    "No answer"}
                </p>
              ))}
            </div>
          </div>
          {quote.problems.map((label, i) => (
            <p key={i}>{label}</p>
          ))}
          {quote.asks.length > 0 && (
            <p>
              <strong>Ask next</strong> · {quote.asks.join(" ")}
            </p>
          )}
          {records?.map((r) => (
            <Transcript key={r.planId} view={view} id={r.planId} />
          ))}
          {plan && !view.choice && !scenario && (
            <button
              type="button"
              disabled={!!view.reviewing}
              onClick={() => review(plan)}
            >
              Review {plan.leverage ? "price match" : "callback"} for {name}{" "}
              <Icon name="next" />
            </button>
          )}
        </div>
      )}
    </article>
  );
}

export function Compare({ view, act }: Props) {
  const [reviewing, setReviewing] = useState<Plan>();
  const [whatIf, setWhatIf] = useState("");
  const options = view.comparison?.scenarios ?? [];
  const scenario = options.find((s) => s.label === whatIf);
  const projection = (quote: ViewQuote) => {
    const add = scenario?.amounts.find(
      (a) => a.businessId === quote.businessId,
    )?.additional;
    if (
      !quote.usable ||
      quote.total === undefined ||
      (scenario && add === undefined)
    )
      return Infinity;
    return quote.total + (add ?? 0);
  };
  const sorted = [...view.quotes].sort((a, b) => projection(a) - projection(b));
  const first = sorted[0];
  const leader = scenario
    ? first && Number.isFinite(projection(first))
      ? first
      : undefined
    : sorted.find((q) => q.businessId === view.comparison?.best);
  const choice = view.choice
    ? sorted.find((q) => q.businessId === view.choice)
    : undefined;
  const best = choice ?? leader;
  const pending = view.plans.filter(
    (p) => p.kind === "bargain" && p.state === "waiting",
  );
  const match = pending.find((p) => p.leverage);
  const back = () => setReviewing(undefined);
  const current = pending.find((p) => p.id === reviewing?.id);
  if (
    current &&
    reviewing &&
    !scenario &&
    !view.choice &&
    JSON.stringify(approval(current)) === JSON.stringify(approval(reviewing))
  ) {
    return <Callback view={view} act={act} plan={reviewing} back={back} />;
  }
  const source = view.simulated
    ? "Practice · Fictional prices"
    : "Live call results";
  return (
    <>
      <h2 aria-live="polite">
        {choice
          ? `You picked ${choice.name} · ${dollars(choice.total!)}`
          : best
            ? scenario
              ? `${best.name} · ${dollars(projection(best))} calculated`
              : `${best.name} leads at ${dollars(best.total!)}`
            : sorted.length
              ? "No complete price yet."
              : "No firm quotes yet."}
      </h2>
      <Scope view={view} short />
      {choice && (
        <p className="celebrate">
          Your choice is saved. Nothing was booked or purchased.{" "}
          {choice.first && choice.total && choice.first > choice.total
            ? `This is ${dollars(choice.first - choice.total)} below their first price.`
            : ""}
        </p>
      )}
      {reviewing && current && (
        <p role="status" className="notice">
          The callback changed. Review the latest wording.
        </p>
      )}
      <div className="row lens">
        <b>
          <span className={view.simulated ? "fiction" : undefined}>
            {source}
          </span>{" "}
          · Clove’s review
        </b>
        {!!options.length && !choice && (
          <div
            className="choices"
            role="group"
            aria-label="Compare price scenarios"
          >
            <button
              type="button"
              aria-pressed={!scenario}
              onClick={() => setWhatIf("")}
            >
              Common total
            </button>
            {options.map((o) => (
              <button
                type="button"
                key={o.label}
                aria-pressed={scenario === o}
                onClick={() => setWhatIf(o.label)}
              >
                {o.prompt}
              </button>
            ))}
          </div>
        )}
      </div>
      {scenario && (
        <p className="notice" role="status">
          What if you add {scenario.label}? These sums use separate prices. They
          need confirmation and can’t be used for a match.
        </p>
      )}
      <div className="offers">
        {sorted.map((quote) => (
          <QuoteRow
            key={quote.businessId}
            view={view}
            act={act}
            quote={quote}
            best={best === quote}
            scenario={scenario}
            review={setReviewing}
          />
        ))}
      </div>
      {scenario ? (
        <button className="link" type="button" onClick={() => setWhatIf("")}>
          ← Back to the quoted totals
        </button>
      ) : view.reviewing ? (
        <p role="status" className="notice">
          Clove is checking the callers’ reports against the quotes.
        </p>
      ) : !choice && match?.leverage ? (
        <div className="row actions match">
          <p>
            {assigned(view, match.businessId)} can ask{" "}
            <b>{view.names[match.businessId]}</b> to match{" "}
            <b>{dollars(match.leverage.cents)}</b>.
          </p>
          <button
            type="button"
            className="primary"
            onClick={() => setReviewing(match)}
          >
            Review price match <Icon name="next" />
          </button>
        </div>
      ) : !choice && pending.length > 0 ? (
        <p className="byline">
          {view.sharePrices === false ? "Rival prices are private. " : ""}Open a
          shop’s details to review a callback. Each one needs your approval.
        </p>
      ) : null}
      {!choice && sorted.some((q) => q.usable) && !scenario && (
        <small className="no-booking">
          Picking saves your choice and drops pending callbacks. Nothing gets
          booked.
        </small>
      )}
      <History view={view} act={act} />
    </>
  );
}
