"use client";

import { useEffect, useRef, useState } from "react";
import { Board, Modes } from "./board.tsx";
import { failure, type Act } from "./controls.tsx";
import { emptyGarage } from "../../src/garage.ts";
import { emptyView, type View } from "../../src/view.ts";

function freshPractice(): View {
  return {
    ...emptyView({ live: false, linked: true }),
    simulated: true,
    garage: emptyGarage(),
    revision: "",
  };
}

export function HostedPractice({
  liveHref = "/live",
  challengeHref = "/?mode=challenge",
  voice = false,
}: {
  liveHref?: string;
  challengeHref?: string;
  voice?: boolean;
}) {
  const token = useRef<string | undefined>(undefined);
  const generation = useRef(0);
  const pending = useRef(0);
  const [view, setView] = useState(freshPractice);
  const [error, setError] = useState("");
  async function send(action: string, data?: unknown) {
    const current = ++generation.current;
    const response = await fetch("/practice", {
      method: "POST",
      credentials: "omit",
      redirect: "error",
      cache: "no-store",
      headers: { "Content-Type": "application/json", "X-Haggle-Practice": "1" },
      body: JSON.stringify({ action, data, token: token.current }),
    });
    const result = await response.json();
    if (current !== generation.current) return;
    if (response.status === 410) {
      // Keep Board mounted for tab-local drafts. Only a new request starts a session.
      token.current = undefined;
      setView(freshPractice());
      setError("Practice expired. Start a new request or check a draft again.");
      return;
    }
    if (!response.ok)
      throw new Error(result.error || "Practice unavailable. Retry.");
    token.current = result.token;
    setError("");
    setView(result.view);
  }
  const busy =
    !!view.reviewing ||
    !!view.queued?.length ||
    view.plans.some((p) => p.state === "calling");
  useEffect(() => {
    if (!token.current || !view.jobId) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      if (pending.current) {
        timer = setTimeout(poll, 450);
        return;
      }
      try {
        await send("view");
      } catch (e) {
        if (!stopped) setError(failure(e));
      }
      if (!stopped && busy) timer = setTimeout(poll, 450);
    };
    timer = setTimeout(poll, busy ? 350 : 1800);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [busy, view.jobId, view.revision]);
  const act: Act = async (action, data) => {
    pending.current++;
    try {
      await send(action, data);
    } finally {
      pending.current--;
    }
  };
  return (
    <Board
      voice={voice}
      view={view}
      act={act}
      trouble={error}
      mode={
        <Modes practice liveHref={liveHref} challengeHref={challengeHref} />
      }
    />
  );
}
