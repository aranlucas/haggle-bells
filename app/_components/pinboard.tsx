import { useRef, useState } from "react";
import { Elf } from "./controls.tsx";
import type { ViewPost } from "../../src/posts.ts";

const STAMPS = {
  nice: "Nice list",
  check: "Check it twice",
  none: "Lump of coal",
};
export function Pinboard({
  posts,
  boardUrl,
  send,
}: {
  posts: readonly ViewPost[];
  boardUrl: string | undefined;
  send?: ((data: Record<string, string>) => Promise<void>) | undefined;
}) {
  const [text, setText] = useState("");
  const [reply, setReply] = useState<ViewPost>();
  const [strategy, setStrategy] = useState("note");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  const request = useRef<{ key: string; id: string } | null>(null);
  const [expanded, setExpanded] = useState(false);
  const visible = posts.slice(expanded ? 0 : -6).reverse();

  return (
    <section className="wide pinboard" aria-label="The break room board">
      <p>
        {boardUrl ? (
          <a href={boardUrl} target="_blank" rel="noreferrer noopener">
            Inspect the local Vercel Board ↗
          </a>
        ) : (
          "One-file demo · notes disappear on reload"
        )}
      </p>
      {send && (
        <form
          className="pin"
          onSubmit={async (event) => {
            event.preventDefault();
            if (busy || !text.trim()) return;
            const key = JSON.stringify([text, reply?.id, strategy]);
            if (request.current?.key !== key)
              request.current = { key, id: crypto.randomUUID() };
            setBusy(true);
            setError("");
            try {
              await send({
                id: request.current.id,
                text: text.trim(),
                strategy,
                ...(reply ? { replyTo: reply.id } : {}),
              });
              setText("");
              setReply(undefined);
              setStrategy("note");
              request.current = null;
            } catch (reason) {
              setError(
                reason instanceof Error
                  ? reason.message
                  : "Couldn’t pin your message.",
              );
            } finally {
              setBusy(false);
            }
          }}
        >
          {reply && (
            <div>
              Replying to <b>{reply.by}</b> · {reply.text.slice(0, 70)}{" "}
              <button
                type="button"
                className="link"
                disabled={busy}
                onClick={() => setReply(undefined)}
              >
                Cancel
              </button>
            </div>
          )}
          <textarea
            aria-label="Message to the elves"
            placeholder={
              boardUrl
                ? "Ask the crew or start with @Tinsel to reach one elf…"
                : "Leave a local practice note…"
            }
            ref={field}
            required
            maxLength={1000}
            rows={2}
            disabled={busy}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <div className="row">
            <select
              aria-label="Callback strategy"
              value={strategy}
              disabled={busy}
              onChange={(e) => setStrategy(e.target.value)}
            >
              <option value="note">Note only</option>
              <option value="private">Keep rival prices private</option>
              <option value="match">Ask to match verified prices</option>
            </select>
            <button disabled={!text.trim() || busy}>
              {busy ? "Pinning…" : reply ? "Post reply" : "Pin to board"}
            </button>
          </div>
          <small>
            {strategy === "note"
              ? "Notes stay off the phone."
              : "Applies to all pending and future callbacks for this job."}{" "}
            Posting never starts a call.
          </small>
          {error && (
            <p role="alert" className="trouble">
              {error}
            </p>
          )}
        </form>
      )}
      <ol>
        {visible.map((post) => {
          const { id, by, about, stamp, text, readers, replyTo } = post;
          const parent = replyTo && posts.find((p) => p.id === replyTo);
          const [headline, ...rest] = text.split("\n");
          return (
            <li
              key={id}
              className={by === "You" ? "owner" : stamp ? undefined : "host"}
            >
              <div className="who">
                <Elf name={by} />
                <span>
                  <b>{by}</b>
                  {about}
                </span>
              </div>
              {parent && (
                <small>
                  ↳ {parent.by} · {parent.text.slice(0, 65)}
                </small>
              )}
              {stamp ? (
                <h3>{headline}</h3>
              ) : (
                <p className="message">{headline}</p>
              )}
              {rest.filter(Boolean).map((line, index) => (
                <p key={index}>{line}</p>
              ))}
              {stamp && (
                <span className={`stamp ${stamp}`}>{STAMPS[stamp]}</span>
              )}
              {!!readers?.length && <small>Read by {readers.join(", ")}</small>}
              {send && (
                <button
                  type="button"
                  className="link"
                  disabled={busy}
                  onClick={() => {
                    setReply(post);
                    field.current?.focus();
                  }}
                >
                  Reply
                </button>
              )}
            </li>
          );
        })}
      </ol>
      {posts.length > 6 && (
        <button className="older" onClick={() => setExpanded(!expanded)}>
          {expanded ? "Show latest" : `Show all ${posts.length} posts`}
        </button>
      )}
    </section>
  );
}
