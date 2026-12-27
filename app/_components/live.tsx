"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import type { View } from "../../src/view.ts";
import { Board, Hero } from "./board.tsx";
import { Do, failure, Icon, type Act } from "./controls.tsx";

const Chat = dynamic(() => import("./chat.tsx").then(mod => mod.Chat), { ssr: false });

const Rehearsal = dynamic(() => import("./rehearsal.tsx").then(mod => mod.Rehearsal), { ssr: false });

type Session = { guest: true } | { view: View; canPair: boolean };

function MyQuotes({ connected }: { connected: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  return <details className="account">
    <summary><Icon name="safe" /> My quotes <Icon name="down" /></summary>
    <form onSubmit={async e => {
      e.preventDefault();
      if (busy) return;
      const code = String(new FormData(e.currentTarget).get("code") ?? "").replaceAll(" ", "");
      if (!/^\d{8}$/.test(code)) { setMessage("Enter all eight digits."); return; }
      setBusy(true);
      setMessage("");
      try {
        await ask("/browser", { action: "redeem", code });
        await connected();
      } catch (error) { setMessage(failure(error)); } finally { setBusy(false); }
    }}>
      <p>For saved quotes, choose <b>Connect another browser</b> on your signed-in desk or run <code>npm run code</code> on the server. Practice needs no sign-in.</p>
      <div className="row">
        <label>One-time code<input name="code" type="text" autoComplete="one-time-code" inputMode="numeric" placeholder="8 digits" maxLength={9} required /></label>
        <button disabled={busy}>{busy ? "Checking…" : "Open my desk"}</button>
      </div>
      {message && <p className="trouble" role="alert">{message}</p>}
    </form>
  </details>;
}

function Connect() {
  const [pass, setPass] = useState<{ code: string; expires: number }>();
  useEffect(() => {
    if (!pass) return;
    const timer = setTimeout(() => setPass(undefined), Math.max(0, pass.expires - Date.now()));
    return () => clearTimeout(timer);
  }, [pass]);
  return <details className="account" onToggle={event => { if (!event.currentTarget.open) setPass(undefined); }}>
    <summary><Icon name="safe" /> Connect another browser <Icon name="down" /></summary>
    <div>
      <p>Use this only on a device you control. A code grants access to your quotes, transcripts and call controls for 14 days.</p>
      <Do run={async () => setPass(await ask<{ code: string; expires: number }>("/browser", { action: "issue" }))}>
        {pass ? "Replace code" : "Generate one-time code"}
      </Do>
      {pass && <p role="status">In the other browser, open <b>My quotes</b> and enter <strong>{pass.code}</strong>. It expires in five minutes or after first use.</p>}
    </div>
  </details>;
}

async function ask<T>(path: string, data?: unknown): Promise<T> {
  const response = await fetch(`/eve/v1/board${path}`, data === undefined ? { cache: "no-store" } :
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
  const body = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new Error(body.error ?? "That did not work.");
  return body;
}

/** Refreshes never submit a plan. Ignore late reads and older responses after a newer action. */
export function Live() {
  const [view, setView] = useState<View>();
  const [trouble, setTrouble] = useState("");
  const [radio, setRadio] = useState(false);
  const [guest, setGuest] = useState(false);
  const [canPair, setCanPair] = useState(false);
  const generation = useRef(0);
  const actionId = useRef(0);
  const refresh = useCallback(async () => {
    const request = ++generation.current;
    try {
      const session = await ask<Session>("/session");
      if (request !== generation.current) return;
      if ("guest" in session) {
        setGuest(true);
        setRadio(false);
        setView(undefined);
        setCanPair(false);
        setTrouble("");
        return;
      }
      const next = session.view;
      setGuest(false);
      setCanPair(session.canPair);
      setView(old => JSON.stringify(old) === JSON.stringify(next) ? old : next);
      setTrouble("");
    } catch (error) {
      if (request === generation.current) setTrouble(failure(error));
    }
  }, []);

  const busy = !!view?.reviewing || view?.work?.phase === "researching" || view?.plans.some(p => p.state === "calling");
  const delay = busy ? view?.offline ? 230 : 850 : 3300;
  useEffect(() => {
    if (guest) return;
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    const loop = async () => {
      await refresh();
      if (!stopped) timer = setTimeout(loop, delay);
    };
    void loop();
    return () => { stopped = true; clearTimeout(timer); };
  }, [refresh, delay, guest]);

  const act: Act = async (action, data) => {
    const current = ++actionId.current;
    if (action === "signin") {
      location.assign((await ask<{ url: string }>("/do/signin", data)).url);
      return;
    }
    try {
      const next = await ask<View>(`/do/${action}`, data);
      if (current !== actionId.current) return;
      generation.current++;
      setView(next);
      if (action === "reset") setRadio(false);
    } finally {
      void refresh();
    }
  };

  if (guest) return <Rehearsal access={<MyQuotes connected={async () => {
    setGuest(false);
    setTrouble("");
    window.scrollTo(0, 0);
  }} />} />;
  if (!view) return <><Hero /><main><p role="status" className={trouble ? "trouble" : "loading"}>{trouble || "Opening the workshop…"}</p></main></>;
  return <Board view={view} act={act} trouble={trouble}>
    {view.radio && <details className="radio" open={radio} onToggle={e => setRadio(e.currentTarget.open)}>
      <summary>Workshop radio · Ask the agent <Icon name="down" /></summary>
      {radio && <Chat onChange={() => void refresh()} />}
    </details>}
    {canPair && <Connect />}
  </Board>;
}
