import { useEffect, useRef, useState } from "react";
import { Icon } from "./controls.tsx";

// Decode browser-specific WebM/MP4 locally. Only bounded, mono 16 kHz PCM leaves the tab.
async function pcm(parts: Blob[]) {
  const context = new OfflineAudioContext(1, 1, 16000);
  const decoded = await context.decodeAudioData(
    await new Blob(parts).arrayBuffer(),
  );
  return Int16Array.from(
    decoded.getChannelData(0).subarray(0, 320000),
    (sample) => Math.round(Math.max(-1, Math.min(1, sample)) * 32767),
  );
}

export function Dictation({
  disabled,
  lock,
  append,
  fail,
}: {
  disabled: boolean;
  lock: (value: boolean) => void;
  append: (text: string) => void;
  fail: (message: string) => void;
}) {
  const [phase, setPhase] = useState<
    "idle" | "asking" | "recording" | "sending"
  >("idle");
  const cancel = useRef<() => void>(() => {});
  const recorder = useRef<MediaRecorder | null>(null);
  useEffect(() => () => cancel.current(), []);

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
      lock(false);
      setPhase("idle");
    };
    cancel.current = () => {
      controller.abort();
      release();
    };
    lock(true);
    fail("");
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
          fail("Recording failed. Try typing your request.");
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
          if (response.status === 422)
            fail("No speech detected. Try again closer to the microphone.");
          else if (response.status === 429)
            fail("Voice limit reached. Type or try again in a minute.");
          else if (!response.ok) throw new Error();
          else {
            const { text } = await response.json();
            if (!controller.signal.aborted) append(text);
          }
        } catch {
          if (!controller.signal.aborted)
            fail(
              "Couldn’t transcribe that recording. Try again or type your request.",
            );
        } finally {
          finish();
        }
      };
      mic.start();
      setPhase("recording");
      timer = window.setTimeout(() => {
        if (mic.state === "recording") mic.stop();
      }, 20000);
    } catch {
      if (!controller.signal.aborted)
        fail(
          "Microphone unavailable. Check browser permissions or type your request.",
        );
      finish();
    }
  }

  return (
    <div className="row">
      <button
        type="button"
        className="link"
        onClick={record}
        disabled={disabled || phase === "asking" || phase === "sending"}
      >
        <Icon name="mic" />
        {phase === "recording"
          ? "Stop and transcribe"
          : phase === "asking"
            ? "Waiting for microphone…"
            : phase === "sending"
              ? "Transcribing…"
              : "Speak your request"}
      </button>
      {(phase === "asking" || phase === "recording") && (
        <button
          type="button"
          className="link"
          onClick={() => {
            cancel.current();
            lock(false);
            setPhase("idle");
          }}
        >
          Cancel
        </button>
      )}
      <small aria-live="polite">
        {phase === "recording"
          ? "Recording… stops automatically after 20 seconds."
          : "Deepgram transcribes up to 20 seconds. Review before submitting."}
      </small>
    </div>
  );
}
