"use client";

import { useEveAgent } from "eve/react";
import { useState } from "react";

const STEPS: Record<string, string> = {
  coordinate_request: "Checking the scope and handing it to the crew",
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
      {!agent.messages.length && (
        <p>
          Ask the elves about this job. The radio can check details and find
          shops. Only your approval buttons start calls.
        </p>
      )}
      <ol className="talk" id="chat" aria-live="polite">
        {agent.messages.map((message) => (
          <li
            key={message.id}
            className={message.role === "user" ? undefined : "ours"}
          >
            <b>{message.role === "user" ? "You" : "Haggle Bells"}</b>
            {message.parts.map((part, index) =>
              part.type === "text" ? (
                <span key={index}>{part.text}</span>
              ) : part.type === "tool" ? (
                <em key={index}>{STEPS[part.name] ?? "Working"}. </em>
              ) : null,
            )}
          </li>
        ))}
      </ol>
      {agent.error ? (
        <p className="trouble" role="alert">
          {agent.error.message}
        </p>
      ) : null}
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
        <label htmlFor="say" className="hidden">
          Message
        </label>
        <input
          id="say"
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="What’s missing from the lowest offer?"
          autoComplete="off"
        />
        <button type="submit" disabled={busy}>
          {busy ? "Working…" : "Send"}
        </button>
      </form>
    </section>
  );
}
