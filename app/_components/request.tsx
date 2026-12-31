import { Dictation } from "./dictation.tsx";
import { useRef, useState, type FormEvent } from "react";
import {
  coordinate,
  FORESTER_SPECS,
  hasRearDiscs,
  missing,
  oilQuestions,
  QUICK_ANSWER,
  SAMPLE,
  type Draft,
  type Fields,
  type Lead,
} from "../../src/intake.ts";
import { Elf, failure, Icon, type Props } from "./controls.tsx";
import type { Question } from "../../src/questions.ts";

export function Request({
  voice = false,
  view,
  act,
  text,
  setText,
  autoFocus,
}: Props & {
  voice?: boolean;
  autoFocus: boolean;
  text: string;
  setText: (value: string) => void;
}) {
  const [dictating, setDictating] = useState(false);
  const [submitting, setBusy] = useState(false);
  const busy = dictating || submitting;
  const [error, setError] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  return (
    <form
      className="start"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        if (!text.trim()) {
          setError("Describe a job or try the Subaru example.");
          field.current?.focus();
          return;
        }
        setError("");
        setBusy(true);
        try {
          await act("request", { base: view.revision!, input: { text } });
        } catch (err) {
          setError(failure(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      <h2>
        <label htmlFor="need">What should the elves price?</label>
      </h2>
      <p>
        Describe the job. We’ll check the details and find shops{" "}
        {view.area ? (
          <>
            near <b>{view.area}</b>. You can change the town.
          </>
        ) : (
          "near you."
        )}
      </p>
      <textarea
        id="need"
        autoFocus={autoFocus}
        ref={field}
        placeholder="I need an oil change in Seattle…"
        value={text}
        maxLength={700}
        rows={3}
        disabled={busy}
        onChange={(e) => {
          setText(e.target.value);
          setError("");
        }}
        aria-describedby="safety"
      />
      {voice && !view.offline && (
        <Dictation
          disabled={submitting}
          lock={setDictating}
          fail={setError}
          append={(words) => {
            const next = [text.trim(), words].filter(Boolean).join(" ");
            if (next.length > 700) {
              setError(
                "That would exceed 700 characters. Try a shorter recording.",
              );
              return;
            }
            setText(next);
            requestAnimationFrame(() => field.current?.focus());
          }}
        />
      )}
      {error && (
        <p className="trouble" role="alert">
          {error}
        </p>
      )}
      <div className="row actions">
        <button
          type="button"
          className="link sample"
          disabled={busy}
          onClick={() => {
            setText(SAMPLE);
            setError("");
            field.current?.focus();
          }}
        >
          <Icon name="star" /> Try the Subaru example
        </button>
        <button className="primary" disabled={busy} aria-live="polite">
          {submitting ? "Pip is checking…" : "Check my request"}{" "}
          <Icon name="next" />
        </button>
      </div>
      <p className="assurance" id="safety">
        <Icon name="safe" />
        {view.offline
          ? "Practice uses fictional shops and calls. Nothing leaves this demo."
          : view.simulated
            ? "AI uses your job details and searches real shop pages. Calls and prices are simulated. Leave out private information."
            : view.live
              ? "You review the request and approve every call. No bookings or purchases."
              : "Web research only. You can check shop pages without making any calls."}
      </p>
    </form>
  );
}

function Options({
  title,
  name,
  value,
  options,
  change,
}: {
  title: string;
  name: string;
  value: string;
  options: string[][];
  change: (value: string) => void;
}) {
  // WebKit counts a legend twice when the fieldset itself is an end-aligned grid item.
  return (
    <div className="option-group">
      <fieldset>
        <legend>{title}</legend>
        <div className="options">
          {options.map(([key, label]) => (
            <label key={key}>
              <input
                type="radio"
                name={name}
                checked={key === value}
                value={key}
                onChange={(e) => change(e.target.value)}
              />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
    </div>
  );
}

function NamedShops({
  shops,
  change,
}: {
  shops: Lead[];
  change: (shops: Lead[]) => void;
}) {
  function patch(index: number, edit: Partial<Lead>) {
    change(
      shops.map((s, i) => (i === index ? { ...s, main: false, ...edit } : s)),
    );
  }
  return (
    <div className="named">
      <p>
        Leave this blank for a local search. Add a shop name to check its site,
        or confirm a published business number yourself.
      </p>
      {shops.map((shop, i) => (
        <fieldset key={i} className="columns">
          <legend>Shop {i + 1}</legend>
          <label>
            Business name
            <input
              value={shop.name}
              maxLength={60}
              onChange={(e) => patch(i, { name: e.target.value })}
            />
          </label>
          <label>
            Published main line (optional)
            <input
              value={shop.phone}
              maxLength={28}
              type="tel"
              onChange={(e) => patch(i, { phone: e.target.value })}
            />
          </label>
          {shop.phone && (
            <label className="checkline">
              <input
                type="checkbox"
                checked={shop.main}
                onChange={(e) => patch(i, { main: e.target.checked })}
              />
              I checked this shop’s published main line.
            </label>
          )}
          <button
            type="button"
            className="link remove"
            onClick={() => change(shops.filter((_, n) => i !== n))}
          >
            Remove shop {i + 1}
          </button>
        </fieldset>
      ))}
      {shops.length < 3 && (
        <button
          type="button"
          className="link"
          onClick={() =>
            change([...shops, { name: "", phone: "", main: false }])
          }
        >
          + Add a shop
        </button>
      )}
    </div>
  );
}

function Vehicle({ draft }: { draft: Draft }) {
  const discs = hasRearDiscs(draft);
  return (
    <p>
      {draft.vehicle && (
        <>
          {draft.corrected ? "I read “forested” as a " : "I’ve got a "}
          <b>{draft.vehicle}</b>.{" "}
        </>
      )}
      {discs ? (
        <>
          It has rear discs, so let’s ask about rotors instead of drums.{" "}
          <a href={FORESTER_SPECS} target="_blank" rel="noreferrer noopener">
            Subaru specs <Icon name="external" />
          </a>
        </>
      ) : (
        <>
          The shop should confirm the brake type and fit. We can ask for a rotor
          price if applicable.
        </>
      )}
    </p>
  );
}

function FollowUp({
  question,
  value,
  index,
  answer,
}: {
  question: Question;
  value: string;
  index: number;
  answer: (value: string) => void;
}) {
  const id = "detail-" + index;
  return (
    <div className="follow-up">
      <label htmlFor={id}>{question.prompt}</label>
      {!!question.choices.length && (
        <div className="suggestions" role="group" aria-label={question.label}>
          {question.choices.map((choice) => (
            <button
              key={choice}
              type="button"
              aria-pressed={value === choice}
              onClick={() => answer(value === choice ? "" : choice)}
            >
              {choice}
            </button>
          ))}
        </div>
      )}
      <input
        id={id}
        maxLength={56}
        autoComplete="off"
        value={value}
        placeholder={
          question.choices.length ? "Or type your own answer" : "Your answer"
        }
        onChange={(e) => answer(e.target.value)}
      />
    </div>
  );
}

const workPrompts = new Map([
  ["pet grooming", "What kind of pet, how big, and what grooming do you want?"],
  [
    "tire service",
    "Include the tire size, quantity and any fitting work you want priced.",
  ],
  [
    "house cleaning",
    "How many rooms, and is this a one-time or recurring clean?",
  ],
  ["plumbing", "Which fixture needs work, and who will supply the parts?"],
  ["appliance repair", "Include the appliance model and what’s going wrong."],
  [
    "junk removal",
    "How much needs hauling, and are there stairs or other access limits?",
  ],
]);

export function Details({ view, act }: Props) {
  const work = view.work!;
  const base = work.draft;
  const [edit, setEdit] = useState<Partial<Fields>>({});
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState(
    !!base.named.length || !!base.include || !!base.separate,
  );
  const [location, setLocation] = useState(!base.area);
  const quick = useRef<HTMLInputElement>(null);
  const pads = base.kind === "pads";
  const needsVehicle = pads && missing(base).includes("year, make and model");

  // Project a quick answer onto the actual controls. Editing any control adopts that answer.
  let draft: Draft = { ...base, ...edit };
  if (answer.trim()) {
    try {
      draft = coordinate({ text: answer, edit }, base);
    } catch {
      /* a partial answer can be unfinished */
    }
  }
  function change(patch: Partial<Fields>) {
    if (!answer) setEdit((old) => ({ ...old, ...patch }));
    else {
      const {
        kind: _,
        corrected: _corrected,
        guide: _guide,
        ...picked
      } = draft;
      setEdit({ ...picked, ...patch });
      setAnswer("");
    }
    setError("");
  }
  const axle = draft.axle === "both" ? "front and rear" : draft.axle;
  const oil = draft.kind === "oil" ? oilQuestions(draft) : undefined;
  const guided = base.guide?.source === "agent";
  const details =
    base.guide?.questions.filter((q) => q.field === "detail") ?? [];
  const ask = (field: Question["field"]) =>
    base.guide?.questions.find((q) => q.field === field)?.prompt;
  const prompt = guided ? undefined : workPrompts.get(base.terms);
  const oilHint = !base.area
    ? "Seattle"
    : oil?.type
      ? "Full synthetic"
      : "Quote tire rotation separately";
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      await act("search", {
        base: view.revision!,
        input: { text: answer, edit },
      });
    } catch (err) {
      setError(failure(err));
    } finally {
      setBusy(false);
    }
  };
  const vehicle = (
    <label>
      {ask("vehicle") ?? "Year, make and model"}
      {oil && " (if known)"}
      <input
        value={draft.vehicle}
        maxLength={64}
        placeholder={oil ? "e.g. 2020 Subaru Forester" : undefined}
        onChange={(e) => change({ vehicle: e.target.value })}
      />
    </label>
  );
  const terms = (
    <label>
      Public search terms
      <input
        value={draft.terms}
        maxLength={60}
        placeholder="e.g. pet grooming"
        onChange={(e) => change({ terms: e.target.value })}
      />
    </label>
  );
  const job = (
    <label>
      Work to price
      <textarea
        className="work-description"
        value={draft.work}
        rows={Math.max(2, Math.ceil(draft.work.length / 31))}
        maxLength={160}
        onChange={(e) =>
          change({ work: e.target.value.replace(/[\r\n]+/g, " ") })
        }
      />
    </label>
  );
  const which = (
    <label>
      {ask("axle") ?? "Which brakes?"}
      <select
        value={draft.axle}
        onChange={(e) => change({ axle: e.target.value as Fields["axle"] })}
      >
        <option value="">Choose an axle</option>
        <option value="rear">Rear</option>
        <option value="front">Front</option>
        <option value="both">Front and rear</option>
      </select>
    </label>
  );
  const service = (
    <Options
      title={ask("service") ?? "How should they price it?"}
      name="service"
      value={draft.service}
      change={(service) => change({ service: service as Fields["service"] })}
      options={[
        ["installed", "Installed"],
        ["parts", "Parts only"],
      ]}
    />
  );
  const rotors = (
    <Options
      title={
        ask("rotors") ??
        (axle && draft.axle !== "both"
          ? `What about the ${axle} rotors?`
          : "What about rotors?")
      }
      name="rotors"
      value={draft.rotors}
      options={[
        ["omit", "Pads only"],
        [
          "include",
          draft.axle === "both"
            ? "Include all four"
            : draft.axle
              ? "Include both"
              : "Include rotors",
        ],
        ["separate", "Price separately"],
        ["inspect", "I’m not sure"],
      ]}
      change={(rotors) => change({ rotors: rotors as Fields["rotors"] })}
    />
  );
  const oilType = (
    <Options
      title={ask("oil") ?? "Which oil should shops quote?"}
      name="oil"
      value={draft.oil ?? ""}
      options={[
        ["", "No preference"],
        ["synthetic", "Full synthetic"],
        ["blend", "Synthetic blend"],
        ["conventional", "Conventional"],
      ]}
      change={(value) => change({ oil: value as Fields["oil"] })}
    />
  );
  const filter = (
    <div>
      {ask("filter") && <b>{ask("filter")}</b>}
      <label className="checkline">
        <input
          type="checkbox"
          checked={!!draft.filter}
          onChange={(e) => change({ filter: e.target.checked })}
        />
        Include a new oil filter in the total
      </label>
    </div>
  );
  return (
    <form onSubmit={submit} className="intake">
      <div className="intro">
        <div className="portrait">
          <Elf name="Pip" />
          <span>Pip</span>
        </div>
        <div>
          <h2>
            {pads
              ? `Let’s check the ${axle ? axle + " " : ""}brakes.`
              : oil
                ? "Let’s price the oil change."
                : "Let’s check the details."}
          </h2>
          {pads ? (
            <Vehicle draft={draft} />
          ) : oil ? (
            <p>
              {!/^oil change$/i.test(draft.work) && (
                <>
                  <b>{draft.work}</b>
                  <br />
                </>
              )}
              We’ll ask each shop for a total with labor, fees and tax.
            </p>
          ) : (
            <p>
              {prompt ?? "Every shop gets the same request."} We’ll ask for a
              full price with fees and tax.
            </p>
          )}
        </div>
      </div>
      {work.warning && (
        <p className="notice" role="alert">
          {work.warning}
        </p>
      )}
      {base.guide?.source === "fallback" && (
        <p className="soft" role="status">
          Pip couldn’t tailor the questions. You can still check the details
          here.
        </p>
      )}
      {work.needsAnswer && missing(base).length > 0 && (
        <p className="notice" role="status">
          Still needed — {missing(base).join(", ")}.
        </p>
      )}
      <fieldset disabled={busy} className="fields">
        <div className="columns basics">
          {location ? (
            <label>
              Town or ZIP
              <input
                autoComplete="off"
                value={draft.area}
                maxLength={60}
                placeholder="City, state or ZIP"
                onChange={(e) => change({ area: e.target.value })}
              />
            </label>
          ) : (
            <div className="saved-area">
              <b>Near {draft.area}</b>{" "}
              <button
                className="link"
                type="button"
                onClick={() => setLocation(true)}
              >
                Change town
              </button>
            </div>
          )}
          {pads ? (
            !guided || !base.service ? (
              service
            ) : (
              <b>
                {draft.service === "installed" ? "Installed" : "Parts only"}
              </b>
            )
          ) : oil ? (
            oil.vehicle && (!guided || ask("vehicle")) && vehicle
          ) : (
            terms
          )}
        </div>
        {pads ? (
          <>
            {(needsVehicle || !base.axle) && (
              <div className="columns">
                {needsVehicle && vehicle}
                {!base.axle && which}
              </div>
            )}
            {guided && base.rotors ? (
              <b>
                {
                  {
                    omit: "Pads only",
                    separate: "Price rotors separately",
                    include: "Include rotors",
                    inspect: "Inspect rotors",
                    "": "",
                  }[draft.rotors]
                }
              </b>
            ) : (
              rotors
            )}
            {draft.rotors === "inspect" && (
              <p className="soft">
                Pads first. We’ll ask for{" "}
                {draft.service !== "parts" && "any inspection fee and "}a
                separate rotor price if needed.
              </p>
            )}
          </>
        ) : oil ? (
          <>
            {oil.type && (!guided || ask("oil")) && oilType}
            {oil.filter && (!guided || ask("filter")) && filter}
          </>
        ) : (
          job
        )}
        {!!details.length && (
          <section className="follow-ups" aria-label="Pip’s questions">
            <p>Pick or type your answers. Skip anything you’re unsure about.</p>
            {details.map((question, i) => (
              <FollowUp
                key={question.label}
                question={question}
                index={i}
                value={draft.answers?.[i] ?? ""}
                answer={(value) =>
                  change({
                    answers: details.map((_, n) =>
                      n === i ? value : (draft.answers?.[n] ?? ""),
                    ),
                  })
                }
              />
            ))}
          </section>
        )}
        {(!guided || pads || oil) && (
          <div className="quick">
            <label htmlFor="answer">Quick reply</label>
            {pads && !base.area && !base.service && !base.rotors && (
              <button
                type="button"
                className="link"
                onClick={() => {
                  setAnswer(QUICK_ANSWER);
                  quick.current?.focus();
                }}
              >
                <Icon name="star" /> Use example answer
              </button>
            )}
            <input
              id="answer"
              ref={quick}
              autoComplete="off"
              value={answer}
              maxLength={700}
              placeholder={
                pads
                  ? base.area
                    ? "Installed, price rotors separately."
                    : QUICK_ANSWER
                  : oil
                    ? `e.g. ${oilHint}${!base.area && oil.type ? ", full synthetic" : ""}`
                    : "e.g. Seattle, WA"
              }
              onChange={(e) => {
                setAnswer(e.target.value);
                setError("");
              }}
            />
          </div>
        )}
        <details
          className="adjust"
          open={expanded}
          onToggle={(e) => setExpanded(e.currentTarget.open)}
        >
          <summary>
            Edit request{!view.offline && " or name shops"}
            <Icon name="down" />
          </summary>
          {pads && (!needsVehicle || base.axle) && (
            <div className="columns">
              {!needsVehicle && vehicle}
              {base.axle && which}
            </div>
          )}
          {guided && pads && base.service && service}
          {guided && pads && base.rotors && rotors}
          {oil && (
            <div className="columns">
              {terms}
              {job}
            </div>
          )}
          {guided && oil && (
            <>
              {oil.vehicle && !ask("vehicle") && vehicle}
              {oil.type && !ask("oil") && oilType}
              {oil.filter && !ask("filter") && filter}
            </>
          )}
          <div className="columns">
            <label>
              Also include in the total
              <input
                placeholder="Comma-separated items"
                value={draft.include}
                maxLength={160}
                onChange={(e) => change({ include: e.target.value })}
              />
            </label>
            <label>
              Other separate prices
              <input
                placeholder="Comma-separated extras"
                value={draft.separate}
                maxLength={120}
                onChange={(e) => change({ separate: e.target.value })}
              />
            </label>
          </div>
          {(!view.offline || !!draft.named.length) && (
            <NamedShops
              shops={draft.named}
              change={(named) => change({ named })}
            />
          )}
        </details>
        {error && (
          <p role="alert" className="trouble">
            {error}
          </p>
        )}
        <div className="row actions">
          <small className={view.offline ? "guard practice-guard" : "guard"}>
            <Icon name="safe" />
            {view.offline ? (
              "Fictional shops only"
            ) : (
              <>
                Search with{" "}
                {[
                  draft.terms,
                  draft.area,
                  ...draft.named.filter((n) => !n.phone).map((n) => n.name),
                ]
                  .filter(Boolean)
                  .join(" · ") || "a service and town"}
                . No calls yet.
              </>
            )}
          </small>
          <button className="primary">
            {busy ? "Checking…" : "Find shops"} <Icon name="next" />
          </button>
        </div>
      </fieldset>
    </form>
  );
}
