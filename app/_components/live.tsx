"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { View } from "../../src/view.ts";
import { Board, Do, Hero, type Act } from "./board.tsx";
import { Chat } from "./chat.tsx";

const EMPTY: View = { title: "", live: true, linked: true, names: {}, phones: {}, plans: [], retry: [], quotes: [] };

class Refused extends Error {
  readonly claim: boolean;

  constructor(message: string, claim: boolean) {
    super(message);
    this.claim = claim;
  }
}

async function ask<T>(path: string, data?: unknown): Promise<T> {
  const response = await fetch(`/eve/v1/board${path}`, data === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
  const body = (await response.json()) as T & { error?: string; claim?: boolean };

  if (!response.ok) {
    throw new Refused(body.error ?? "That did not work.", body.claim === true);
  }

  return body;
}

/** The board and chat, fed by the agent that runs beside this page. */
export function Live() {
  const [view, setView] = useState<View>();
  const [trouble, setTrouble] = useState("");
  const [claim, setClaim] = useState(false);
  const calling = useRef(false);

  const refresh = useCallback(async () => {
    try {
      const next = await ask<View>("");
      calling.current = next.plans.some((plan) => plan.state === "calling");
      setView((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next));
      setTrouble("");
      setClaim(false);
    } catch (error) {
      setClaim(error instanceof Refused && error.claim);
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

    setView(await ask<View>(`/do/${action}`, data));
    void refresh();
  };

  return (
    <>
      <Hero view={view ?? EMPTY} />
      <main>
        {claim ? (
          <section className="wide">
            <h2>Is this yours?</h2>
            <p>The first browser to say so becomes the owner's. Only the owner can see quotes, chat or place calls.</p>
            <Do run={async () => {
              await ask("/do/claim", {});
              await refresh();
            }}>
              Yes, open it
            </Do>
          </section>
        ) : trouble ? <p className="wide trouble" role="alert">{trouble}</p> : null}
        {view ? (
          <>
            <Chat onChange={() => void refresh()} />
            <Board view={view} act={act} />
            <Door open={() => ask("/do/door", {})} />
          </>
        ) : null}
      </main>
    </>
  );
}

/** Lets the owner in from one more device, for ten minutes. */
function Door({ open }: { readonly open: () => Promise<unknown> }) {
  const [opened, setOpened] = useState(false);

  return (
    <section className="wide">
      <h2>Another device</h2>
      {opened ? <p>Open this same address on your other device in the next ten minutes.</p> : null}
      <Do quiet run={async () => {
        await open();
        setOpened(true);
      }}>
        Let in one more device
      </Do>
    </section>
  );
}
