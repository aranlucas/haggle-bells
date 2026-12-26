"use client";

import { useEveAgent } from "eve/react";
import { useState } from "react";

const STEPS: Record<string, string> = {
  find_shops: "Looking for shops near you",
  plan_haggle: "Putting the job on the board",
  read_board: "Reading the board",
  "web-search__web_search": "Searching the web",
  eve__search: "Looking up a tool",
};

export function Chat({ onChange }: { readonly onChange: () => void }) {
  const agent = useEveAgent({ onFinish: onChange });
  const [text, setText] = useState("");
  const busy = agent.status !== "idle";

  return (
    <section className="wide">
      <h2>{agent.messages.length ? "Workshop radio" : "What should the elves price?"}</h2>
      {!agent.messages.length && <p>Tell us the job and city. We’ll find local shops, show you who we’ll call, then ask for prices including fees and tax.</p>}
      <ol className="talk" id="chat" aria-live="polite">
        {agent.messages.map((message) => (
          <li key={message.id} className={message.role === "user" ? undefined : "ours"}>
            <b>{message.role === "user" ? "You" : "Haggle Bells"}</b>
            {message.parts.map((part, index) =>
              part.type === "text" ? <span key={index}>{part.text}</span>
                : part.type === "tool" ? <em key={index}>{STEPS[part.name] ?? "Working"}. </em>
                  : null,
            )}
          </li>
        ))}
      </ol>
      {agent.error ? <p className="trouble" role="alert">{agent.error.message}</p> : null}
      <form
        className="row"
        onSubmit={(event) => {
          event.preventDefault();
          const message = text.trim();

          if (message && !busy) {
            setText("");
            void agent.send(message);
          }
        }}
      >
        <label htmlFor="say" className="hidden">Message</label>
        <input id="say" value={text} onChange={(event) => setText(event.target.value)} placeholder="Rear pads and rotors for a 2020 Forester in Seattle" autoComplete="off" />
        <button type="submit" disabled={busy}>{busy ? "Working…" : agent.messages.length ? "Send" : "Find shops"}</button>
      </form>
    </section>
  );
}
