"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import type { View } from "../../src/view.ts";
import { Board, Hero, Modes } from "./board.tsx";
import { Do, failure, Icon, type Act } from "./controls.tsx";

const Chat = dynamic(() => import("./chat.tsx").then((mod) => mod.Chat), {
  ssr: false,
});

const Rehearsal = dynamic(
  () => import("./rehearsal.tsx").then((mod) => mod.Rehearsal),
  { ssr: false },
);

type Session = { guest: true } | { view: View; canPair: boolean };

function MyQuotes({
  connected,
  signIn = false,
  workos = false,
  authFailed = false,
}: {
  connected: () => Promise<void>;
  signIn?: boolean;
  workos?: boolean;
  authFailed?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  return (
    <details className="account" id="my-quotes" open={signIn || authFailed}>
      <summary>
        <Icon name="safe" /> {signIn ? "Owner sign-in" : "My quotes"}{" "}
        <Icon name="down" />
      </summary>
      {workos && (
        <form action="/eve/v1/board/workos" method="get">
          <button type="submit">Sign in with WorkOS</button>
          {authFailed && (
            <p role="alert" className="trouble">
              Couldn’t open Live. Use the verified owner account or a one-time
              code.
            </p>
          )}
        </form>
      )}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          const code = String(
            new FormData(e.currentTarget).get("code") ?? "",
          ).replaceAll(" ", "");
          if (!/^\d{8}$/.test(code)) {
            setMessage("Enter all eight digits.");
            return;
          }
          setBusy(true);
          setMessage("");
          try {
            await ask("/browser", { action: "redeem", code });
            await connected();
          } catch (error) {
            setMessage(failure(error));
          } finally {
            setBusy(false);
          }
        }}
      >
        <p>
          {signIn ? (
            <>
              Get a one-time code from <b>Connect another browser</b> on a
              signed-in desk or run <code>npm run code</code> on the server.
              Codes expire in five minutes.
            </>
          ) : (
            <>
              For saved quotes, choose <b>Connect another browser</b> on your
              signed-in desk or run <code>npm run code</code> on the server.
              Practice needs no sign-in.
            </>
          )}
        </p>
        <div className="row">
          <label>
            One-time code
            <input
              name="code"
              type="text"
              autoComplete="one-time-code"
              inputMode="numeric"
              placeholder="8 digits"
              maxLength={9}
              required
            />
          </label>
          <button disabled={busy}>{busy ? "Checking…" : "Open my desk"}</button>
        </div>
        {message && (
          <p className="trouble" role="alert">
            {message}
          </p>
        )}
      </form>
    </details>
  );
}

function Connect() {
  const [pass, setPass] = useState<{ code: string; expires: number }>();
  useEffect(() => {
    if (!pass) return;
    const timer = setTimeout(
      () => setPass(undefined),
      Math.max(0, pass.expires - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [pass]);
  return (
    <details
      className="account"
      onToggle={(event) => {
        if (!event.currentTarget.open) setPass(undefined);
      }}
    >
      <summary>
        <Icon name="safe" /> Connect another browser <Icon name="down" />
      </summary>
      <div>
        <p>
          Use this only on a device you control. A code grants access to your
          quotes, transcripts and call controls for 14 days.
        </p>
        <Do
          run={async () =>
            setPass(
              await ask<{ code: string; expires: number }>("/browser", {
                action: "issue",
              }),
            )
          }
        >
          {pass ? "Replace code" : "Generate one-time code"}
        </Do>
        {pass && (
          <p role="status">
            In the other browser, open <b>My quotes</b> and enter{" "}
            <strong>{pass.code}</strong>. It expires in five minutes or after
            first use.
          </p>
        )}
      </div>
    </details>
  );
}

async function ask<T>(path: string, data?: unknown): Promise<T> {
  const response = await fetch(`/eve/v1/board${path}`, {
    cache: "no-store",
    redirect: "error",
    ...(data === undefined
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        }),
  });
  const body = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new Error(body.error ?? "That did not work.");
  return body;
}

/** Refreshes never submit a plan. Ignore late reads and older responses after a newer action. */
export function Live({
  voice = false,
  singleSite = false,
  workos = false,
  authFailed = false,
}: {
  singleSite?: boolean;
  voice?: boolean;
  workos?: boolean;
  authFailed?: boolean;
}) {
  const [view, setView] = useState<View>();
  const [practice, setPractice] = useState(false);
  const [acting, setActing] = useState(0);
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
        actionId.current++;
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
      setView((old) =>
        JSON.stringify(old) === JSON.stringify(next) ? old : next,
      );
      setTrouble("");
    } catch {
      if (request === generation.current) {
        actionId.current++;
        setView(undefined);
        setCanPair(false);
        setRadio(false);
        setTrouble(
          "Couldn’t verify this session. Reconnect or sign in again to see your quotes.",
        );
      }
    }
  }, []);

  const busy =
    !!view?.reviewing ||
    view?.work?.phase === "researching" ||
    view?.plans.some((p) => p.state === "calling");
  const delay = busy ? (view?.simulated ? 230 : 850) : 3300;
  useEffect(() => {
    // Do not read the private session, even with an existing owner cookie.
    if (new URLSearchParams(location.search).get("mode") === "practice") {
      const origin = process.env.NEXT_PUBLIC_HAGGLE_PRACTICE_ORIGIN;
      if (origin) {
        location.replace(origin);
        return;
      }
      setPractice(true);
      return;
    }
    if (guest) return;
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    const loop = async () => {
      await refresh();
      if (!stopped) timer = setTimeout(loop, delay);
    };
    void loop();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [refresh, delay, guest]);

  const act: Act = async (action, data) => {
    const current = ++actionId.current;
    if (action === "signin") {
      location.assign((await ask<{ url: string }>("/do/signin", data)).url);
      return;
    }
    setActing((count) => count + 1);
    try {
      const next = await ask<View>(`/do/${action}`, data);
      if (current !== actionId.current) return;
      generation.current++;
      setView(next);
      if (action === "reset" || action === "switch") setRadio(false);
    } finally {
      setActing((count) => count - 1);
      void refresh();
    }
  };

  if (practice) return <Rehearsal mode={<Modes practice />} />;
  if (guest && (singleSite || process.env.NEXT_PUBLIC_HAGGLE_PRACTICE_ORIGIN))
    return (
      <>
        <Hero />
        <main>
          <div className="steps">
            <Modes
              practice={false}
              practiceHref={
                singleSite
                  ? "/"
                  : process.env.NEXT_PUBLIC_HAGGLE_PRACTICE_ORIGIN || "/"
              }
              {...(singleSite
                ? { challengeHref: "/?mode=challenge" }
                : {})}
            />
          </div>
          <section className="sheet">
            <h2>Open your live desk</h2>
            <MyQuotes
              workos={workos}
              authFailed={authFailed}
              signIn
              connected={async () => {
                setGuest(false);
                setTrouble("");
              }}
            />
          </section>
        </main>
      </>
    );
  if (guest)
    return (
      <Rehearsal
        mode={
          <Modes
            practice
            signIn={() => {
              const panel =
                document.querySelector<HTMLDetailsElement>("#my-quotes");
              if (panel) {
                panel.open = true;
                panel.querySelector("input")?.focus();
              }
            }}
          />
        }
        access={
          <MyQuotes
            workos={workos}
            authFailed={authFailed}
            connected={async () => {
              setGuest(false);
              setTrouble("");
              window.scrollTo(0, 0);
            }}
          />
        }
      />
    );
  if (!view)
    return (
      <>
        <Hero />
        <main>
          <p role="status" className={trouble ? "trouble" : "loading"}>
            {trouble ? (
              <>
                {trouble} <a href="/">Sign in again</a> ·{" "}
                <a href="/?mode=practice">Open Practice</a>
              </>
            ) : (
              "Opening the workshop…"
            )}
          </p>
        </main>
      </>
    );
  return (
    <Board
      voice={voice}
      view={view}
      act={act}
      trouble={trouble}
      mode={
        !view.simulated ? (
          <Modes
            practice={false}
            practiceHref={
              singleSite
                ? "/"
                : process.env.NEXT_PUBLIC_HAGGLE_PRACTICE_ORIGIN ||
                  "/?mode=practice"
            }
            {...(singleSite
              ? { challengeHref: "/?mode=challenge" }
              : {})}
            busy={!!busy || acting > 0}
            webOnly={!view.live}
          />
        ) : undefined
      }
    >
      {view.radio && (
        <details
          className="radio"
          open={radio}
          onToggle={(e) => setRadio(e.currentTarget.open)}
        >
          <summary>
            Workshop radio · Ask the agent <Icon name="down" />
          </summary>
          {radio && <Chat onChange={() => void refresh()} />}
        </details>
      )}
      {canPair && <Connect />}
      {singleSite && (
        <Do
          variant="link"
          run={async () => {
            await ask("/browser", { action: "logout" });
            location.replace("/");
          }}
        >
          Sign out of Live
        </Do>
      )}
    </Board>
  );
}
