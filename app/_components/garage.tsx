import { useRef, useState } from "react";
import {
  CAR,
  count,
  KEEPER,
  requestTurn,
  sampleReceipts,
  SCHEDULE_SOURCE,
  shortDate,
  today,
  wanted,
  type ItemId,
} from "../../src/garage.ts";
import { Do, failure, Icon, type Props } from "./controls.tsx";

/** Dash wears driving goggles. He is drawn in code because the felt portraits come as a set of six. */
export function Dash() {
  return (
    <svg className="dash" viewBox="0 0 120 120" aria-hidden="true">
      <path
        d="M20 62 3 47q2 24 20 27zM100 62l17-15q-2 24-20 27z"
        fill="#c98a5e"
      />
      <path d="M22 116q4-27 38-27t38 27z" fill="#ad1023" />
      <path d="M53 90h14v26H53z" fill="#fff0c9" />
      <path d="M57 90h6v26h-6z" fill="#094730" />
      <ellipse cx="60" cy="66" rx="37" ry="33" fill="#dca377" />
      <path d="M22 52Q24 14 66 11q30 0 44 25-18-6-20 16z" fill="#0b6b3c" />
      <path d="M58 11q9 18 6 40h12q1-24-7-40z" fill="#fff4dc" />
      <circle cx="109" cy="38" r="9" fill="#fff4dc" />
      <path d="M20 47h80v9H20z" fill="#4a2a12" />
      <g fill="#bfe3ea" stroke="#d19a24" strokeWidth="5">
        <circle cx="43" cy="50" r="13" />
        <circle cx="77" cy="50" r="13" />
      </g>
      <path
        d="m37 49 7-7M71 49l7-7"
        stroke="#fff"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <g fill="#2a1609">
        <circle cx="47" cy="71" r="3.6" />
        <circle cx="73" cy="71" r="3.6" />
      </g>
      <circle cx="60" cy="77" r="5.4" fill="#c2784e" />
      <path d="M46 83q14 13 28 0-3 11-14 11T46 83z" fill="#7a1c1c" />
    </svg>
  );
}

const STAMP = { due: "Price it", proof: "Check first", done: "Skip it" };

function Receipts({ view, act }: Props) {
  const garage = view.garage!;
  return (
    <details className="paperwork">
      <summary>
        {garage.receipts.length}{" "}
        {garage.readBy === "roadbook" ? "logged visits" : "receipts"}{" "}
        <Icon name="down" />
      </summary>
      <ul>
        {garage.receipts.map((receipt) => (
          <li key={receipt.id}>
            <b>
              {shortDate(receipt.date)}
              {receipt.miles ? " · " + count(receipt.miles) + " mi" : ""}
            </b>{" "}
            {receipt.shop}
            {receipt.work.map((w) => (
              <q key={w.item}>{w.quote}</q>
            ))}
            {garage.readBy !== "roadbook" && (
              <Do
                variant="link"
                label={"Remove receipt from " + shortDate(receipt.date)}
                run={() =>
                  act("forget", { base: view.revision!, id: receipt.id })
                }
              >
                Remove
              </Do>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}

function AddReceipts({ view, act, first }: Props & { first: boolean }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  return (
    <form
      className="add-receipts"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        if (text.trim().length < 10) {
          setError("Paste a receipt or open the sample glovebox.");
          field.current?.focus();
          return;
        }
        setBusy(true);
        setError("");
        try {
          await act("receipts", { base: view.revision!, input: { text } });
          setText("");
        } catch (err) {
          setError(failure(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      <label htmlFor="receipts">
        {first ? "Paste service receipts" : "Add another receipt"}
      </label>
      <textarea
        id="receipts"
        ref={field}
        rows={text ? 9 : first ? 4 : 3}
        maxLength={8000}
        value={text}
        disabled={busy}
        placeholder={
          "Shop name, date\nOdometer: 57,640\nSynthetic oil and filter change"
        }
        onChange={(e) => {
          setText(e.target.value);
          setError("");
        }}
      />
      {error && (
        <p className="trouble" role="alert">
          {error}
        </p>
      )}
      <div className="row actions">
        {view.simulated && first && (
          <button
            type="button"
            className="link sample"
            disabled={busy}
            onClick={() => {
              setText(sampleReceipts());
              setError("");
            }}
          >
            <Icon name="star" /> Open the sample glovebox
          </button>
        )}
        <button className={first ? "primary" : ""} disabled={busy}>
          {busy ? "Dash is reading…" : "Read receipts"} <Icon name="next" />
        </button>
      </div>
      <small>
        {view.offline
          ? "Read on this page. Nothing is sent."
          : "Names, VINs, phone numbers and cards are removed before AI reads the text."}
      </small>
    </form>
  );
}

export function Garage({ view, act }: Props) {
  const garage = view.garage;
  const plan = garage?.plan;
  const [off, setOff] = useState<ItemId[]>([]);
  const [town, setTown] = useState(
    view.area || (view.simulated ? "Seattle" : ""),
  );
  if (!garage) return null;
  if (!garage.receipts.length)
    return (
      <section className="sheet garage" aria-label="Car care">
        <div className="intro">
          <Dash />
          <div>
            <h2>Let {KEEPER} watch the car.</h2>
            <p>
              Show {KEEPER} your receipts. He works out the next service, skips
              what you’ve already paid for and gets the quotes started on time.
            </p>
          </div>
        </div>
        {garage.roadbook && (
          <Do
            variant="primary"
            run={() => act("roadbook", { base: view.revision! })}
          >
            Read my Roadbook log
          </Do>
        )}
        <AddReceipts view={view} act={act} first />
      </section>
    );
  const picks = plan ? wanted(plan).filter((item) => !off.includes(item)) : [];
  const again =
    plan?.tasks.filter((t) => t.status === "done" && t.offered) ?? [];
  return (
    <section className="sheet garage" aria-label="Car care">
      <div className="intro">
        <Dash />
        <div>
          <h2>
            {plan?.by
              ? plan.overdue
                ? `Your ${count(plan.stop)}-mile service is overdue.`
                : `${count(plan.stop)}-mile service by ${shortDate(plan.by)}`
              : plan
                ? `Next up: ${count(plan.stop)} miles`
                : "I need an odometer reading."}
          </h2>
          {plan && (
            <p>
              {CAR} · about {count(plan.estimate)} mi today
              {plan.yearly
                ? ` · you drive about ${count(plan.yearly)} mi a year`
                : ""}
            </p>
          )}
        </div>
      </div>
      {garage.note && !garage.note.requestId && (
        <p className="soft" role="status">
          <b>{shortDate(garage.note.date)}</b> · {garage.note.text}
        </p>
      )}
      {!!again.length && (
        <p className="notice" role="status">
          <b>Don’t pay twice.</b> The shop’s list includes the{" "}
          {again.map((t) => t.name).join(" and ")}. Your receipts show{" "}
          {again.length === 1 ? "it’s" : "they’re"} already done.
        </p>
      )}
      {plan && (
        <ul className="tasks">
          {plan.tasks.map((task) => (
            <li key={task.item} className={task.status}>
              <label>
                <input
                  type="checkbox"
                  checked={picks.includes(task.item)}
                  disabled={task.status === "done"}
                  onChange={(e) =>
                    setOff((old) =>
                      e.target.checked
                        ? old.filter((i) => i !== task.item)
                        : [...old, task.item],
                    )
                  }
                />
                <span>
                  <b>{task.name}</b>
                  <small>{task.detail}</small>
                  {task.quote && garage.readBy !== "roadbook" && (
                    <q>{task.quote}</q>
                  )}
                </span>
              </label>
              <span className="stamp">{STAMP[task.status]}</span>
            </li>
          ))}
        </ul>
      )}
      {!!picks.length && (
        <label className="town">
          Town or ZIP
          <input
            value={town}
            maxLength={60}
            autoComplete="off"
            onChange={(e) => setTown(e.target.value)}
          />
        </label>
      )}
      <div className="row actions">
        {view.simulated && plan?.wakeOn && !!wanted(plan).length && (
          <Do
            variant="link"
            run={() =>
              act("watch", {
                base: view.revision!,
                jump: true,
                area: town.trim(),
              })
            }
            working="Dash is waking the crew…"
          >
            <Icon name="star" /> Skip to {shortDate(plan.wakeOn)}, when Dash
            wakes up
          </Do>
        )}
        {!view.simulated && plan && (
          <Do
            variant="link"
            run={() =>
              act("watch", { base: view.revision!, area: town.trim() })
            }
            working="Dash is checking…"
          >
            Run today’s check
          </Do>
        )}
        <Do
          variant="primary"
          disabled={!picks.length}
          working="Pip is checking…"
          run={() =>
            act("request", {
              base: view.revision!,
              input: requestTurn(picks, town.trim()),
            })
          }
        >
          Price {picks.length === 1 ? "this" : `these ${picks.length || ""}`}{" "}
          now <Icon name="next" />
        </Do>
      </div>
      <p className="assurance">
        <Icon name="safe" />
        {!plan?.by
          ? "Add a second dated odometer reading to estimate when this is due."
          : view.simulated
            ? "On a Live desk, a daily Sprite automation wakes Dash. He can start a request and find shops. Only you can approve a call."
            : garage.checkedAt
              ? `Dash last checked ${shortDate(today(new Date(garage.checkedAt)))}. He can start a request and find shops. Only you can approve a call.`
              : "Dash hasn’t run a daily check yet. He can start a request and find shops. Only you can approve a call."}
      </p>
      <div className="garage-foot">
        <Receipts view={view} act={act} />
        <small>
          {garage.readBy === "agent"
            ? "AI read the receipts. Each quote was matched word for word."
            : garage.readBy === "roadbook"
              ? "From your Roadbook log."
              : view.offline
                ? "Read without AI."
                : "AI wasn’t available, so Dash used plain matching. Check the quotes."}{" "}
          <a href={SCHEDULE_SOURCE} target="_blank" rel="noreferrer noopener">
            Subaru’s schedule <Icon name="external" />
          </a>
        </small>
        {garage.roadbook ? (
          <Do
            variant="link"
            run={() => act("roadbook", { base: view.revision! })}
          >
            Refresh from Roadbook
          </Do>
        ) : (
          <Do
            variant="link"
            run={() => act("forget", { base: view.revision! })}
          >
            Clear the glovebox
          </Do>
        )}
      </div>
      {!garage.roadbook && (
        <details className="paperwork">
          <summary>
            Add a receipt <Icon name="down" />
          </summary>
          <AddReceipts view={view} act={act} first={false} />
        </details>
      )}
    </section>
  );
}

/** Says who started an unattended request, and that no phone has rung. */
export function DashNote({ view }: { view: Props["view"] }) {
  const note = view.garage?.note;
  if (!note?.requestId || note.requestId !== (view.jobId ?? view.work?.id))
    return null;
  return (
    <div className="dash-note" role="status">
      <Dash />
      <p>
        <b>
          Dash woke up on {shortDate(note.date)}
          {view.simulated ? " (Practice skipped ahead)" : ""}.
        </b>{" "}
        {note.text}
      </p>
    </div>
  );
}
