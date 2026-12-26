import type { ViewPost } from "../../src/posts.ts";

const STAMPS = { nice: "Nice list", check: "Check it twice", none: "Lump of coal" };
const BULBS = ["#f2b521", "#c3142d", "#fff4dc", "#1f9d5c", "#f2b521", "#c3142d", "#fff4dc", "#1f9d5c", "#f2b521", "#c3142d", "#fff4dc", "#1f9d5c"];
const HATS: Record<string, string> = { Tinsel: "#c3142d", Nutmeg: "#8a4b1f", Figgy: "#5a2a6e", Jingle: "#1456d8", Pudding: "#0b6b3c", "Haggle Bells": "#c3142d" };

/** A caller: elf hat, headset, ready to haggle. */
function Elf({ name }: { readonly name: string }) {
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

/** The callers' message board. Shops' words are only ever text here. */
export function Pinboard({ posts, live, boardUrl }: { readonly posts: readonly ViewPost[]; readonly live: boolean; readonly boardUrl?: string }) {
  return (
    <section className="wide pinboard" aria-label="The break room board">
      <div className="lights" aria-hidden="true">{BULBS.map((color, index) => <i key={index} style={{ background: color }} />)}</div>
      <h2>The break room board</h2>
      <p>
        {posts.length ? "Every caller pins up what happened on their call." : "After each call, its caller pins up what happened."}
        {live ? null : <> <span className="fake">made up</span></>}
        {boardUrl ? <> <a href={boardUrl}>Open the full board</a></> : null}
      </p>
      <ol>
        {posts.map(({ id, by, about, stamp, text }) => {
          const [headline, ...rest] = text.split("\n");

          return (
            <li key={id} className={stamp ? undefined : "host"}>
              <div className="who"><Elf name={by} /><span><b>{by}</b>{about}</span></div>
              <h3>{headline}</h3>
              {rest.filter(Boolean).map((line, index) => <p key={index}>{line}</p>)}
              {stamp ? <span className={`stamp ${stamp}`}>{STAMPS[stamp]}</span> : null}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
