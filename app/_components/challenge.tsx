"use client";

import { useEffect, useRef, useState } from "react";
import {
  BEAT_REASONS,
  MAX_OFFERS,
  type BeatLine,
  type BeatView,
} from "../../src/beat.ts";
import { dollars } from "../../src/money.ts";
import { Hero, Modes } from "./board.tsx";
import { Icon } from "./controls.tsx";

async function pcm(parts: Blob[]) {
  const context = new OfflineAudioContext(1, 1, 16000);
  const decoded = await context.decodeAudioData(
    await new Blob(parts).arrayBuffer(),
  );
  return Int16Array.from(
    decoded.getChannelData(0).subarray(0, 240000),
    (sample) => Math.round(Math.max(-1, Math.min(1, sample)) * 32767),
  );
}

function Scorecard({ view }: { view: BeatView }) {
  const result = view.result!;
  return (
    <section
      className={`beat-result ${result.winner === "you" ? "win" : ""}`}
      aria-live="polite"
      aria-label="Scorecard"
    >
      <h3>
        {result.winner === "you" ? "You beat the elf! 🎄" : "Holly wins this one."}
      </h3>
      <p>{result.verdict}</p>
      <dl className="beat-score">
        <div>
          <dt>Your opening ask</dt>
          <dd>{dollars(view.scenario.ask)}</dd>
        </div>
        <div>
          <dt>Final all-in price</dt>
          <dd>{result.final === null ? "No deal" : dollars(result.final)}</dd>
        </div>
        <div>
          <dt>Off your ask</dt>
          <dd>{result.savings === null ? "—" : dollars(result.savings)}</dd>
        </div>
        <div>
          <dt>Holly&rsquo;s competing quote</dt>
          <dd>{dollars(view.scenario.target)}</dd>
        </div>
        <div>
          <dt>Holly&rsquo;s best offer</dt>
          <dd>{dollars(result.hollyOffer)}</dd>
        </div>
        <div>
          <dt>Reasons that landed</dt>
          <dd>
            {result.reasons.length
              ? result.reasons.map((reason) => reason.label).join(", ")
              : "None"}
          </dd>
        </div>
        <div>
          <dt>Fees Holly caught</dt>
          <dd>{result.feesCaught}</dd>
        </div>
        <div>
          <dt>Rounds</dt>
          <dd>
            {result.rounds} of {view.maxOffers}
          </dd>
        </div>
      </dl>
      {result.belowFloor && (
        <p className="trouble">
          That closed below your {dollars(view.scenario.floor)} floor.
        </p>
      )}
    </section>
  );
}

export function Challenge({
  voice = false,
  liveHref = "/?mode=live",
  practiceHref = "/",
}: {
  voice?: boolean;
  liveHref?: string;
  practiceHref?: string;
}) {
  const [token, setToken] = useState<string>();
  const [view, setView] = useState<BeatView>();
  const [text, setText] = useState("");
  const [starting, setStarting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState("");
  const [phase, setPhase] = useState<
    "idle" | "asking" | "recording" | "sending"
  >("idle");
  const [talking, setTalking] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [voiceDown, setVoiceDown] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const cancelRecord = useRef<() => void>(() => {});
  const player = useRef<HTMLAudioElement | null>(null);
  const playerUrl = useRef<string | undefined>(undefined);

  // A reply still loading when the next one starts must never play over it.
  const speaking = useRef(0);

  function stopAudio() {
    speaking.current++;
    player.current?.pause();
    player.current = null;
    if (playerUrl.current) URL.revokeObjectURL(playerUrl.current);
    playerUrl.current = undefined;
    setTalking(false);
  }

  useEffect(
    () => () => {
      cancelRecord.current();
      speaking.current++;
      player.current?.pause();
      if (playerUrl.current) URL.revokeObjectURL(playerUrl.current);
    },
    [],
  );

  async function play(line: string) {
    if (!voice || !line) return;
    const turn = ++speaking.current;
    player.current?.pause();
    if (playerUrl.current) URL.revokeObjectURL(playerUrl.current);
    playerUrl.current = undefined;
    setTalking(true);
    setBlocked(false);
    try {
      const response = await fetch("/api/speak", {
        method: "POST",
        credentials: "omit",
        redirect: "error",
        cache: "no-store",
        headers: {
          "Content-Type": "application/json",
          "X-Haggle-Voice": "1",
        },
        body: JSON.stringify({ text: line }),
      });
      if (!response.ok) throw new Error("Voice unavailable.");
      const audio = await response.blob();
      if (turn !== speaking.current) return;
      if (!audio.size) throw new Error("Voice unavailable.");
      const url = URL.createObjectURL(audio);
      playerUrl.current = url;
      const next = new Audio(url);
      player.current = next;
      next.onended = () => {
        if (player.current === next) stopAudio();
      };
      await next.play();
      if (turn === speaking.current) setBlocked(false);
    } catch (error) {
      if (turn !== speaking.current) return;
      player.current?.pause();
      player.current = null;
      if (playerUrl.current) URL.revokeObjectURL(playerUrl.current);
      playerUrl.current = undefined;
      setTalking(false);
      if (error instanceof DOMException && error.name === "NotAllowedError")
        setBlocked(true);
      else setVoiceDown(true);
    }
  }

  async function send(action: "start" | "offer") {
    if (action === "start") setStarting(true);
    else setBusy(true);
    setTrouble("");
    try {
      const response = await fetch("/api/beat", {
        method: "POST",
        credentials: "omit",
        redirect: "error",
        cache: "no-store",
        headers: {
          "Content-Type": "application/json",
          "X-Haggle-Beat": "1",
        },
        body: JSON.stringify(
          action === "start"
            ? { action }
            : { action, token, text: text.trim() },
        ),
      });
      const result = await response.json().catch(() => ({}));
      if (response.status === 410) {
        stopAudio();
        setToken(undefined);
        setView(undefined);
        setText("");
        setTrouble(result.error || "This call ended. Start a new one.");
        return;
      }
      if (!response.ok)
        throw new Error(result.error || "Challenge unavailable. Please retry.");
      if (action === "start") {
        stopAudio();
        setToken(result.token);
        setText("");
        setBlocked(false);
        setVoiceDown(false);
        setView(result.view);
        const greeting = result.view.transcript.at(-1);
        if (greeting) void play(greeting.text);
      } else {
        setText("");
        setView(result.view);
        const reply = result.view.transcript.at(-1);
        if (reply?.speaker === "holly") void play(reply.text);
      }
    } catch (error) {
      setTrouble(
        error instanceof Error
          ? error.message
          : "Challenge unavailable. Please retry.",
      );
    } finally {
      if (action === "start") setStarting(false);
      else setBusy(false);
    }
  }

  async function record() {
    if (phase === "recording") {
      recorder.current?.stop();
      return;
    }
    const controller = new AbortController();
    let stream: MediaStream | undefined;
    let timer: number | undefined;
    const release = () => {
      window.clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
    const finish = () => {
      release();
      if (controller.signal.aborted) return;
      controller.abort();
      setPhase("idle");
    };
    cancelRecord.current = () => {
      controller.abort();
      release();
    };
    setTrouble("");
    setPhase("asking");
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (controller.signal.aborted) return release();
      const mic = new MediaRecorder(stream);
      recorder.current = mic;
      const chunks: Blob[] = [];
      mic.ondataavailable = (event) => chunks.push(event.data);
      mic.onerror = () => {
        if (!controller.signal.aborted)
          setTrouble("Recording failed. Try typing your offer.");
        finish();
      };
      mic.onstop = async () => {
        release();
        if (controller.signal.aborted) return;
        setPhase("sending");
        try {
          const body = await pcm(chunks);
          const response = await fetch("/api/dictate", {
            method: "POST",
            body,
            credentials: "omit",
            redirect: "error",
            headers: {
              "Content-Type": "application/octet-stream",
              "X-Haggle-Voice": "1",
            },
            signal: controller.signal,
          });
          if (response.status === 404)
            setTrouble("Voice isn’t connected right now. Type your offer.");
          else if (response.status === 422)
            setTrouble("No speech detected. Try again closer to the microphone.");
          else if (response.status === 429)
            setTrouble(
              "Voice limit reached. Type your reply or try again in a minute.",
            );
          else if (!response.ok) throw new Error();
          else {
            const { text: heard } = await response.json();
            if (!controller.signal.aborted && typeof heard === "string") {
              setTrouble("");
              setText((current) =>
                current.trim() ? `${current.trim()} ${heard}` : heard,
              );
              requestAnimationFrame(() => field.current?.focus());
            }
          }
        } catch {
          if (!controller.signal.aborted)
            setTrouble(
              "Couldn’t transcribe that recording. Try again or type your offer.",
            );
        } finally {
          finish();
        }
      };
      mic.start();
      setPhase("recording");
      timer = window.setTimeout(() => {
        if (mic.state === "recording") mic.stop();
      }, 15000);
    } catch {
      if (!controller.signal.aborted)
        setTrouble(
          "Microphone unavailable. Check browser permissions or type your offer.",
        );
      finish();
    }
  }

  if (!view) {
    return (
      <>
        <Hero />
        <main>
          <div className="steps">
            <Modes
              practice={false}
              challenge
              practiceHref={practiceHref}
              liveHref={liveHref}
            />
          </div>
          <section className="sheet beat-intro">
            <h2>Think you can outsmart an elf?</h2>
            <p className="lead">
              You run the shop. Holly calls for a price. Hold your nerve,
              justify your work, and don&rsquo;t let her catch a hidden fee.
            </p>
            <ol className="beat-rules">
              <li>
                <b>Holly opens with a competing quote.</b> Beat it and you win
                the job on your terms. Match it or go lower and she wins.
              </li>
              <li>
                <b>Defend your price.</b> Mention a warranty, same-day service,
                genuine parts, or a free extra. Each new reason moves Holly up.
              </li>
              <li>
                <b>Give one all-in number.</b> Fees you add on top still count
                in the total — and Holly points them out.
              </li>
              <li>
                <b>You get {MAX_OFFERS} offers.</b> Push too far for too long
                and she walks, taking the job to the other shop.
              </li>
            </ol>
            <p className="assurance">
              <Icon name="safe" />
              {voice
                ? "Holly speaks and listens through Deepgram. Nothing is dialed or booked."
                : "Voice isn’t connected right now — type your replies. Nothing is dialed or booked."}
            </p>
            {trouble && (
              <p role="alert" className="trouble">
                {trouble}
              </p>
            )}
            <div className="row actions">
              <button
                type="button"
                className="primary beat-answer"
                disabled={starting}
                onClick={() => void send("start")}
              >
                <Icon name="phone" />
                {starting ? "Ringing…" : "Answer the phone"}
              </button>
            </div>
          </section>
        </main>
      </>
    );
  }

  const lastHolly = [...view.transcript]
    .reverse()
    .find((line) => line.speaker === "holly");
  const unplayed = BEAT_REASONS.filter(
    (reason) => !view.reasons.some((used) => used.id === reason.id),
  ).slice(0, Math.max(0, view.maxReasons - view.reasons.length));
  const addPhrase = (phrase: string) => {
    setText((current) => {
      const trimmed = current.trim().replace(/[\s,.;]+$/, "");
      return trimmed ? `${trimmed}, ${phrase}` : phrase;
    });
    setTrouble("");
    field.current?.focus();
  };

  return (
    <>
      <Hero compact />
      <main className="active">
        <div className="steps">
          <Modes
            practice={false}
            challenge
            practiceHref={practiceHref}
            liveHref={liveHref}
          />
        </div>
        <section className="sheet beat" aria-label="Beat the Elf">
          <div className="beat-head">
            <div>
              <h2>Beat the Elf</h2>
              <p>
                You&rsquo;re quoting on {view.scenario.service}. Holly has a{" "}
                {dollars(view.scenario.target)} quote in her pocket.
              </p>
            </div>
            <span className="patch">You&rsquo;re the shop</span>
          </div>
          <dl className="beat-facts">
            <div>
              <dt>Your ask</dt>
              <dd>{dollars(view.scenario.ask)}</dd>
            </div>
            <div>
              <dt>Your floor</dt>
              <dd>{dollars(view.scenario.floor)}</dd>
            </div>
            <div>
              <dt>Holly&rsquo;s offer</dt>
              <dd aria-live="polite">{dollars(view.hollyOffer)}</dd>
            </div>
            <div>
              <dt>Each new reason adds</dt>
              <dd>+{dollars(view.scenario.bonus)}</dd>
            </div>
            <div>
              <dt>Offer</dt>
              <dd>
                {Math.min(view.offers + 1, view.maxOffers)} of {view.maxOffers}
              </dd>
            </div>
          </dl>
          <div className="beat-grid">
            <div
              className="beat-call"
              role="log"
              aria-live="polite"
              aria-label="Call with Holly"
            >
              {view.transcript.map((line: BeatLine, index: number) => (
                <div
                  key={index}
                  className={`beat-line ${line.speaker}`}
                  data-speaker={line.speaker}
                >
                  <b>{line.speaker === "holly" ? "Holly" : "You"}</b>
                  <p>{line.text}</p>
                </div>
              ))}
            </div>
            <div className="beat-side">
              {!view.done && (
                <form
                  className="beat-reply"
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (busy || phase !== "idle") return;
                    if (!text.trim()) {
                      setTrouble(
                        "Give Holly an all-in price, or say “deal” to take her offer.",
                      );
                      field.current?.focus();
                      return;
                    }
                    void send("offer");
                  }}
                >
                  <label htmlFor="offer">
                    Your reply {voice && <span>(speak or type)</span>}
                  </label>
                  <textarea
                    id="offer"
                    ref={field}
                    rows={3}
                    maxLength={500}
                    value={text}
                    disabled={busy}
                    placeholder="e.g. $310 out the door with a two-year warranty and same-day service"
                    onChange={(event) => {
                      setText(event.target.value);
                      setTrouble("");
                    }}
                  />
                  {errorOrTrouble(trouble)}
                  {voice && (
                    <div className="row beat-voice">
                      <button
                        type="button"
                        className="link"
                        onClick={() => void record()}
                        disabled={
                          busy ||
                          phase === "asking" ||
                          phase === "sending"
                        }
                      >
                        <Icon name="mic" />
                        {phase === "recording"
                          ? "Stop and transcribe"
                          : phase === "asking"
                            ? "Waiting for microphone…"
                            : phase === "sending"
                              ? "Transcribing…"
                              : "Speak your reply"}
                      </button>
                      {(phase === "asking" || phase === "recording") && (
                        <button
                          type="button"
                          className="link"
                          onClick={() => {
                            cancelRecord.current();
                            setPhase("idle");
                          }}
                        >
                          Cancel
                        </button>
                      )}
                      {lastHolly && !voiceDown && (
                        <button
                          type="button"
                          className="link beat-replay"
                          onClick={() => void play(lastHolly.text)}
                          disabled={talking}
                        >
                          <Icon name="sound" />
                          {talking
                            ? "Holly is talking…"
                            : blocked
                              ? "Play Holly’s reply"
                              : "Replay Holly"}
                        </button>
                      )}
                    </div>
                  )}
                  {voice && phase === "recording" && (
                    <small aria-live="polite">
                      Recording… stops automatically after 15 seconds. Review
                      the transcript before sending.
                    </small>
                  )}
                  {voice && voiceDown && (
                    <small>
                      Voice playback is unavailable right now — read Holly&rsquo;s
                      reply above.
                    </small>
                  )}
                  {!!unplayed.length && (
                    <div className="beat-hints" id="beat-hint">
                      <small>
                        Reasons that still move Holly (up to {view.maxReasons}):
                      </small>
                      <div className="row">
                        {unplayed.map((reason) => (
                          <button
                            key={reason.id}
                            type="button"
                            className="link"
                            disabled={busy || phase !== "idle"}
                            onClick={() => addPhrase(reason.phrase)}
                          >
                            + {reason.hint}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  <button
                    type="submit"
                    className="primary"
                    disabled={busy || !text.trim() || phase !== "idle"}
                  >
                    {busy ? "Talking to Holly…" : "Send offer"}
                  </button>
                </form>
              )}
              {view.done && view.result && (
                <>
                  <Scorecard view={view} />
                  <button
                    type="button"
                    className="primary"
                    disabled={starting}
                    onClick={() => void send("start")}
                  >
                    {starting ? "Ringing…" : "Play again"}
                  </button>
                  {trouble && (
                    <p className="trouble" role="alert">
                      {trouble}
                    </p>
                  )}
                  <p>
                    <a href={practiceHref}>
                      Open Practice to price your own job
                    </a>
                    .
                  </p>
                </>
              )}
            </div>
          </div>
        </section>
      </main>
    </>
  );
}

function errorOrTrouble(trouble: string) {
  return trouble ? (
    <p className="trouble" role="alert">
      {trouble}
    </p>
  ) : null;
}
