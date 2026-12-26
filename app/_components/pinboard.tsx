import { useRef, useState } from "react";
import type { ViewPost } from "../../src/posts.ts";

const STAMPS = { nice: "Nice list", check: "Check it twice", none: "Lump of coal" };
const BULBS = ["#f2b521", "#c3142d", "#fff4dc", "#1f9d5c", "#f2b521", "#c3142d", "#fff4dc", "#1f9d5c", "#f2b521", "#c3142d", "#fff4dc", "#1f9d5c"];
const HATS: Record<string, string> = { Tinsel: "#c3142d", Nutmeg: "#8a4b1f", Figgy: "#5a2a6e", Jingle: "#1456d8", Pudding: "#0b6b3c", "Haggle Bells": "#c3142d" };

/** A caller: elf hat, headset, ready to haggle. */
export function Elf({ name }: { readonly name: string }) {
  return (
    <svg className="elf" viewBox="0 0 60 60" aria-hidden="true">
      <path d="M8 38l-6-7 8 1zM52 38l6-7-8 1z" fill="#f3c9a5" />
      <circle cx="30" cy="37" r="19" fill="#f8d9bb" />
      <path d="M10 31C14 12 28 5 50 7c-6 4-6 12 0 24-12-6-28-6-40 0z" fill={HATS[name] ?? "#c3142d"} />
      <circle cx="51" cy="8" r="5" fill="#fff" />
      <rect x="8" y="27" width="44" height="7" rx="3.5" fill="#fff" />
      <path d="M12 38v6c0 6 6 9 13 9" fill="none" stroke="#1d1a1a" strokeWidth="2.5" />
      <rect x="8" y="35" width="7" height="11" rx="3" fill="#1d1a1a" />
      <circle cx="25" cy="53" r="2.8" fill="#1d1a1a" />
      <circle cx="24" cy="40" r="2.2" fill="#1d1a1a" />
      <circle cx="37" cy="40" r="2.2" fill="#1d1a1a" />
      <path d="M25 46q6 5 12 0" fill="none" stroke="#1d1a1a" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export function Pinboard({ posts, live, boardUrl, send }: {
  posts: readonly ViewPost[];
  live: boolean;
  boardUrl: string | undefined;
  send: (data: Record<string, string>) => Promise<void>;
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
      <div className="lights" aria-hidden="true">{BULBS.map((color, index) => <i key={index} style={{ background: color }} />)}</div>
      <h2>The break room board</h2>
      <p>
        {live ? null : <span className="fake">Practice</span>}{" "}
        {boardUrl ? <a href={boardUrl}>Open Vercel Board ↗</a> : "Local demo · notes disappear on reload"}
      </p>
      <form className="pin" onSubmit={async event => {
        event.preventDefault();
        if (busy || !text.trim()) return;
        const key = JSON.stringify([text, reply?.id, strategy]);
        if (request.current?.key !== key) request.current = { key, id: crypto.randomUUID() };
        setBusy(true);
        setError("");
        try {
          await send({ id: request.current.id, text: text.trim(), strategy, ...(reply ? { replyTo: reply.id } : {}) });
          setText("");
          setReply(undefined);
          setStrategy("note");
          request.current = null;
        } catch (reason) {
          setError(reason instanceof Error ? reason.message : "Couldn’t pin your message.");
        } finally {
          setBusy(false);
        }
      }}>
        {reply && <div>Replying to <b>{reply.by}</b> · {reply.text.slice(0, 70)} <button type="button" className="link" disabled={busy} onClick={() => setReply(undefined)}>Cancel</button></div>}
        <textarea aria-label="Message to the elves" placeholder={boardUrl ? "Ask the crew or start with @Tinsel to reach one elf…" : "Leave a local practice note…"} ref={field} required maxLength={1000} rows={2}
          disabled={busy} value={text} onChange={e => setText(e.target.value)} />
        <div className="row">
          <select aria-label="Callback strategy" value={strategy} disabled={busy} onChange={e => setStrategy(e.target.value)}>
            <option value="note">Note only</option>
            <option value="private">Keep rival prices private</option>
            <option value="match">Ask to match verified prices</option>
          </select>
          <button disabled={!text.trim() || busy}>{busy ? "Pinning…" : reply ? "Post reply" : "Pin to board"}</button>
        </div>
        <small>{strategy === "note" ? "Notes stay off the phone." : "Applies to all pending and future callbacks for this job."} Posting never starts a call.</small>
        {error && <p role="alert" className="trouble">{error}</p>}
      </form>
      <ol>
        {visible.map(post => {
          const { id, by, about, stamp, text, readers, replyTo } = post;
          const parent = replyTo && posts.find(p => p.id === replyTo);
          const [headline, ...rest] = text.split("\n");
          return (
            <li key={id} className={by === "You" ? "owner" : stamp ? undefined : "host"}>
              <div className="who"><Elf name={by} /><span><b>{by}</b>{about}</span></div>
              {parent && <small>↳ {parent.by} · {parent.text.slice(0, 65)}</small>}
              {stamp ? <h3>{headline}</h3> : <p className="message">{headline}</p>}
              {rest.filter(Boolean).map((line, index) => <p key={index}>{line}</p>)}
              {stamp && <span className={`stamp ${stamp}`}>{STAMPS[stamp]}</span>}
              {!!readers?.length && <small>Read by {readers.join(", ")}</small>}
              <button type="button" className="link" disabled={busy} onClick={() => {
                setReply(post);
                field.current?.focus();
              }}>Reply</button>
            </li>
          );
        })}
      </ol>
      {posts.length > 6 && <button className="older" onClick={() => setExpanded(!expanded)}>{expanded ? "Show latest" : `Show all ${posts.length} posts`}</button>}
    </section>
  );
}
