import { useState, type ReactNode } from "react";
import type { Approval } from "../../src/engine.ts";
import type { Turn } from "../../src/intake.ts";
import type { View } from "../../src/view.ts";

export type Act = (
  ...args:
    | ["switch", { base: string; id: string }]
    | ["request" | "search", { base: string; input: Turn }]
    | ["edit" | "reset" | "prepare" | "roadbook", { base: string }]
    | ["receipts", { base: string; input: { text: string } }]
    | ["forget", { base: string; id?: string }]
    | ["watch", { base: string; jump?: boolean; area?: string }]
    | ["collect", Approval[]]
    | ["approve", Approval]
    | ["choose", { businessId: string; jobId: string; total: number }]
    | [
        "post" | "sync" | "hangup" | "skip" | "retry" | "signin",
        Record<string, string>,
      ]
) => Promise<void>;

export type Props = { view: View; act: Act };
export type Plan = View["plans"][number];
export const tidy = (phone: string) =>
  phone.replace(/^\+1(\d{3})(\d{3})(\d{4})$/, "($1) $2-$3");
export const failure = (reason: unknown) =>
  reason instanceof Error
    ? reason.message
    : "That didn’t work. Please try again.";

export function approval({
  id,
  phone,
  opening,
  task,
  permissions,
  brief,
  seal,
}: Plan): Approval {
  return {
    id,
    phone,
    opening,
    task,
    permissions,
    brief,
    ...(seal ? { seal } : {}),
  };
}

const paths = {
  mic: "M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0ZM5 10v1a7 7 0 0 0 14 0v-1M12 18v4M9 22h6",
  sound:
    "M11 5 6 9H3v6h3l5 4V5Zm5 3a5 5 0 0 1 0 8m2.5-10.5a9 9 0 0 1 0 13",
  lock: "M7 10V7a5 5 0 0 1 10 0v3M6 10h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2ZM12 14v3",
  plus: "M12 5v14M5 12h14",
  next: "M4 12h16m-7-7 7 7-7 7",
  down: "m5 9 7 7 7-7",
  reset: "M3 11a9 9 0 1 0 3-6L3 8m0-5v5h5",
  check: "m4 12 5 5L20 6",
  safe: "M12 2C9 4 6 5 3 5v6c0 5 4 9 9 11 5-2 9-6 9-11V5c-3 0-6-1-9-3Zm-4 10 3 3 5-6",
  star: "M9 5c1.1 6.1 2.5 7.8 8 9-5.5 1.2-6.9 2.9-8 9-1.1-6.1-2.5-7.8-8-9 5.5-1.2 6.9-2.9 8-9Zm9-4c.5 3.4 1.4 4.4 5 5-3.6.6-4.5 1.6-5 5-.5-3.4-1.4-4.4-5-5 3.6-.6 4.5-1.6 5-5Z",
  external: "M13 4h7v7m0-7L9 15m0-10H4v15h15v-5",
  close: "M5 5l14 14M19 5 5 19",
  phone:
    "M7.6 3H4a2 2 0 0 0-2 2.4c1.4 8.9 7.7 15.2 16.6 16.6A2 2 0 0 0 21 20v-3.6l-5-2-2.2 2.2a15 15 0 0 1-6.4-6.4L9.6 8Z",
  alert: "M12 3 2 21h20L12 3Zm0 6v5m0 3v.1",
};

export function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg
      className={`icon ${name}`}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={name === "star" ? 1.6 : 2.3}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}

const actors = ["Tinsel", "Nutmeg", "Figgy", "Pip", "Holly", "Clove"];
export function Elf({ name }: { name: string }) {
  const i = actors.indexOf(name);
  const slot = i >= 0 ? i : name === "Jingle" ? 3 : 4;
  return (
    <span
      aria-hidden="true"
      className="elf"
      style={{
        backgroundPosition: `${(slot % 3) * 50}% ${slot < 3 ? 0 : 100}%`,
      }}
    />
  );
}

export function Do({
  run,
  children,
  variant = "",
  id,
  label,
  disabled,
  working,
}: {
  run: () => Promise<void>;
  children: ReactNode;
  variant?: string;
  id?: string;
  label?: string;
  disabled?: boolean;
  working?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState("");
  return (
    <>
      <button
        type="button"
        id={id}
        className={variant}
        aria-label={label}
        disabled={busy || disabled}
        aria-busy={busy}
        onClick={async () => {
          if (busy) return;
          setBusy(true);
          setTrouble("");
          try {
            await run();
          } catch (reason) {
            setTrouble(failure(reason));
          } finally {
            setBusy(false);
          }
        }}
      >
        {(busy && working) || children}
      </button>
      {trouble && (
        <p role="alert" className="trouble">
          {trouble}
        </p>
      )}
    </>
  );
}

export function Source({ shop }: { shop: View["phones"][string] }) {
  return shop.url && shop.url.startsWith("https://") ? (
    <a href={shop.url} target="_blank" rel="noreferrer noopener">
      {new URL(shop.url).hostname.replace(/^www\./, "")}{" "}
      <Icon name="external" />
    </a>
  ) : (
    <>{shop.source}</>
  );
}
