"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { View } from "../../src/view.ts";
import { Board, Hero, type Act } from "./board.tsx";
import { Chat } from "./chat.tsx";

const EMPTY: View = { title: "", live: true, linked: true, names: {}, phones: {}, plans: [], retry: [], quotes: [] };

async function ask<T>(path: string, data?: unknown): Promise<T> {
  const response = await fetch(`/eve/v1/board${path}`, data === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
  const body = (await response.json()) as T & { error?: string };

  if (!response.ok) {
    throw new Error(body.error ?? "That did not work.");
  }

  return body;
}

/** The board and chat, fed by the agent that runs beside this page. */
export function Live() {
  const [view, setView] = useState<View>();
  const [trouble, setTrouble] = useState("");
  const calling = useRef(false);

  const version = useRef(0);
  const refresh = useCallback(async () => {
    const request = ++version.current;
    try {
      const next = await ask<View>("");
      if (request !== version.current) return;
      calling.current = !!next.reviewing || next.plans.some((plan) => plan.state === "calling");
      setView((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next));
      setTrouble("");
    } catch (error) {
      if (request !== version.current) return;
      setTrouble(error instanceof Error ? error.message : "Lost touch with Haggle Bells.");
    }
  }, []);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    const loop = async () => {
      await refresh();

      if (!stopped) {
        timer = setTimeout(loop, calling.current ? 1000 : 4000);
      }
    };
    void loop();

    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [refresh]);

  const act: Act = async (action, data) => {
    if (action === "signin") {
      location.assign((await ask<{ url: string }>("/do/signin", data)).url);

      return;
    }

    const next = await ask<View>(`/do/${action}`, data);
    version.current++;
    setView(next);
    void refresh();
  };

  return (
    <>
      <Hero view={view ?? EMPTY} />
      <main>
        {trouble ? <p className="wide trouble" role="alert">{trouble}</p> : null}
        {view ? (
          <>
            <Chat onChange={() => void refresh()} />
            <Board view={view} act={act} />
          </>
        ) : null}
      </main>
    </>
  );
}
