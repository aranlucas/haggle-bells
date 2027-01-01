/** Dash's notebook. Receipts are evidence. Dates and mileage come from arithmetic, never a model. */
export const KEEPER = "Dash";
export const CAR = "2020 Subaru Forester";
export const SCHEDULE_SOURCE =
  "https://cdn.subarunet.com/stis/doc/warrantyBooklet/2020_war_and_maint__020720.pdf";

/** Replacement and rotation rows from Subaru's 2020 US maintenance chart, normal use. */
export const ITEMS = {
  oil: {
    name: "oil and filter",
    miles: 6000,
    months: 6,
    words: /\boil\b|\blof\b/i,
  },
  tires: {
    name: "tire rotation",
    miles: 6000,
    months: 6,
    words: /rotat\w*.*(?:tire|wheel)|(?:tire|wheel).*rotat/i,
  },
  cabinFilter: {
    name: "cabin air filter",
    miles: 12000,
    months: 12,
    words: /cabin|hvac filter|pollen/i,
  },
  airFilter: {
    name: "engine air filter",
    miles: 30000,
    months: 30,
    words: /(?:engine|eng\.?|intake) air|air (?:cleaner|element)/i,
  },
  brakeFluid: {
    name: "brake fluid",
    miles: 30000,
    months: 30,
    words: /\b(?:brake|brk)\b.*(?:fluid|fl\b|flush|bleed)/i,
  },
  plugs: {
    name: "spark plugs",
    miles: 60000,
    months: 60,
    words: /\bplugs?\b/i,
  },
  fuelFilter: {
    name: "fuel filter",
    miles: 72000,
    months: 72,
    words: /fuel filter/i,
    repeat: 120000,
  },
  coolant: {
    name: "engine coolant",
    miles: 75000,
    months: 72,
    words: /coolant|antifreeze/i,
    first: 137500,
  },
} satisfies Record<
  string,
  {
    name: string;
    miles: number;
    months: number;
    words: RegExp;
    first?: number;
    repeat?: number;
  }
>;
export type ItemId = keyof typeof ITEMS;
type Rule = { miles: number; months: number; first?: number; repeat?: number };
export const ITEM_IDS = Object.keys(ITEMS) as ItemId[];

export interface Receipt {
  id: string;
  date: string;
  miles?: number;
  shop?: string;
  /** The exact words that show the work was done. */
  work: { item: ItemId; quote: string }[];
  /** Work this shop recommended or the owner declined. It never counts as done. */
  offered?: ItemId[];
}
/** What a reader proposes. Every field has to appear in the pasted text. */
export interface Reading {
  dateText: string;
  milesText: string;
  shop: string;
  work: { item: string; quote: string }[];
}
export type Reader = (text: string) => Promise<Reading[]>;

export class GarageError extends Error {}

const DAY = 86_400_000;
const iso = (date: Date) => date.toISOString().slice(0, 10);
export const addDays = (date: string, days: number) =>
  iso(new Date(Date.parse(date) + days * DAY));
export function addMonths(date: string, months: number) {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const last = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
  return iso(new Date(Date.UTC(y, m - 1 + months, Math.min(d, last))));
}
const between = (from: string, to: string) =>
  Math.round((Date.parse(to) - Date.parse(from)) / DAY);
export const shortDate = (date: string) =>
  new Date(date + "T12:00:00Z").toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
export const count = (n: number) => n.toLocaleString("en-US");
/** The owner's calendar day, so an evening check does not land on tomorrow. */
export const today = (now = new Date()) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
  }).format(now);

const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
const DATE =
  /\b(\d{4})-(\d{2})-(\d{2})\b|\b(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})\b|\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? (\d{1,2}),? (\d{4})\b/i;
export function dateIn(text: string): string | undefined {
  const m = DATE.exec(text);
  if (!m) return;
  const [y, mo, d] = m[1]
    ? [+m[1], +m[2]!, +m[3]!]
    : m[4]
      ? [+m[6]! + (m[6]!.length === 2 ? 2000 : 0), +m[4], +m[5]!]
      : [+m[9]!, MONTHS.indexOf(m[7]!.toLowerCase()) + 1, +m[8]!];
  const date = new Date(Date.UTC(y!, mo! - 1, d));
  return date.getUTCMonth() === mo! - 1 && date.getUTCDate() === d
    ? iso(date)
    : undefined;
}
export function milesIn(text: string): number | undefined {
  const m =
    /(?:odometer|odo|mileage|miles in|mi in)\D{0,12}(\d{1,3},?\d{3})\b/i.exec(
      text,
    ) ?? /\b(\d{1,3},\d{3}|\d{4,6})\s*(?:mi\b|miles\b)/i.exec(text);
  const miles = m && Number(m[1]!.replace(",", ""));
  return miles && miles < 400_000 ? miles : undefined;
}

const flat = (text: string) => text.replace(/\s+/g, " ").trim();
/** Advice on an invoice is not work. Neither is a check. */
const NOT_DONE =
  /\b(?:recommend\w*|declin\w*|due|next|suggest\w*|estimate\w*|quoted?|advis\w*|refus\w*|deferred|future|inspect\w*|check\w*|top(?:ped)?[ -]?(?:up|off)|not (?:done|replaced|performed))\b/i;
const ADVICE =
  /^\W*(?:recommend\w*|declin\w*|suggest\w*|estimate\w*|deferred|future|next visit)\b/i;

/** A date starts a visit. A “next service” date belongs to the visit above it. */
const startsVisit = (line: string) => DATE.test(line) && !NOT_DONE.test(line);
/** Whether a visit's first line carries this date, and not 11/5 when asked about 1/5. */
function datedOn(line: string, dateText: string) {
  const at = flat(line).indexOf(flat(dateText));
  return at >= 0 && !/\d/.test(flat(line)[at - 1] ?? "");
}

/** The full line behind a quote, unless it sits under a “Recommended” heading. The visit's own
 * lines decide. Other lines count only when the visit does not have these words at all. */
function lineFor(
  text: string,
  quote: string,
  dateText: string,
): string | undefined {
  const wanted = flat(quote).toLowerCase();
  if (wanted.length < 4) return;
  let advice = false;
  let here = false;
  let advised = false;
  let elsewhere: string | undefined;
  for (const raw of text.split("\n")) {
    if (startsVisit(raw)) here = datedOn(raw, dateText);
    if (!raw.trim() || dateIn(raw)) advice = false;
    if (ADVICE.test(raw)) advice = true;
    if (!flat(raw).toLowerCase().includes(wanted)) continue;
    if (here && !advice) return flat(raw);
    if (here) advised = true;
    else if (!advice) elsewhere ??= flat(raw);
  }
  return advised ? undefined : elsewhere;
}

/** Services named in the advice on one visit, found without a model. */
function offeredOn(text: string, dateText: string): ItemId[] {
  const found = new Set<ItemId>();
  let here = false;
  let advice = false;
  for (const line of text.split("\n")) {
    if (startsVisit(line)) {
      here = datedOn(line, dateText);
      advice = false;
    }
    if (!line.trim()) advice = false;
    if (ADVICE.test(line)) advice = true;
    if (!here || !(advice || /\b(?:recommend|declin)/i.test(line))) continue;
    for (const item of ITEM_IDS)
      if (ITEMS[item].words.test(line)) found.add(item);
  }
  return [...found];
}

/** Identity never helps read a service line, so it goes before a model sees the text. */
export function redact(text: string) {
  return text
    .replace(
      /^\W*(?:customer|name|address|bill to|owner|plate|licen[cs]e|phone|e-?mail|card)\b.*$/gim,
      "",
    )
    .replace(/\b[A-HJ-NPR-Z0-9]{17}\b/gi, "[VIN]")
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[email]")
    .replace(/(?:\+?1[-. ]?)?\(?\d{3}\)?[-. ]\d{3}[-. ]\d{4}/g, "[phone]")
    .replace(/\b(?:\d[ -]?){13,16}\b/g, "[card]");
}

/** Reads ordinary invoices with no model. The offline desk uses it, and so does a failed reading. */
export function plainReading(text: string): Reading[] {
  const found: Reading[] = [];
  let current: Reading | undefined;
  for (const line of text.split("\n").map(flat)) {
    const dated = DATE.exec(line);
    if (dated && startsVisit(line)) {
      current = {
        dateText: dated[0],
        milesText: "",
        shop: flat(line.slice(0, dated.index)).replace(/[\s·|,:–—-]+$/, ""),
        work: [],
      };
      found.push(current);
    }
    if (!current) continue;
    if (!current.milesText && milesIn(line) && !NOT_DONE.test(line))
      current.milesText = line;
    if (dated) continue;
    for (const item of ITEM_IDS)
      if (ITEMS[item].words.test(line))
        current.work.push({ item, quote: line });
  }
  return found;
}

/** Keeps only what the pasted text proves. */
export function verify(text: string, readings: Reading[], now = today()) {
  const receipts: Receipt[] = [];
  const has = (value: string) =>
    flat(text).toLowerCase().includes(flat(value).toLowerCase());
  for (const reading of readings.slice(0, 30)) {
    const date = dateIn(reading.dateText);
    if (!date || !has(reading.dateText) || date > now || date < "2018-01-01")
      continue;
    const miles =
      reading.milesText && has(reading.milesText)
        ? (milesIn(reading.milesText) ??
          milesIn(flat(reading.milesText) + " miles"))
        : undefined;
    const work: Receipt["work"] = [];
    for (const { item, quote } of reading.work) {
      const line = lineFor(text, quote, reading.dateText);
      const id = ITEM_IDS.find((known) => known === item);
      if (!line || !id || NOT_DONE.test(line) || !ITEMS[id].words.test(line))
        continue;
      if (!work.some((w) => w.item === id))
        work.push({ item: id, quote: line.slice(0, 140) });
    }
    if (!work.length && !miles) continue;
    const shop = flat(reading.shop).slice(0, 60);
    const offered = offeredOn(text, reading.dateText);
    receipts.push({
      id: date + "-" + (miles ?? "x"),
      date,
      ...(miles ? { miles } : {}),
      ...(shop && has(shop) ? { shop } : {}),
      work,
      ...(offered.length ? { offered } : {}),
    });
  }
  return receipts;
}

export function merge(old: Receipt[], added: Receipt[]) {
  const all = new Map(old.map((r) => [r.id, r]));
  for (const next of added) {
    const known = all.get(next.id);
    all.set(next.id, {
      ...known,
      ...next,
      work: [
        ...next.work,
        ...(known?.work.filter(
          (w) => !next.work.some((n) => n.item === w.item),
        ) ?? []),
      ],
    });
  }
  return [...all.values()]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 60);
}

/** Mileages the chart lists for one row. */
function stops(rule: Rule, until: number) {
  const list: number[] = [];
  for (
    let at = rule.first ?? rule.miles;
    at <= until;
    at += rule.repeat ?? rule.miles
  )
    list.push(at);
  return list;
}

export interface Task {
  item: ItemId;
  name: string;
  /** `proof` means the chart called for it earlier and no receipt shows it. */
  status: "due" | "proof" | "done";
  detail: string;
  quote?: string;
  /** The latest shop recommended it too. */
  offered?: boolean;
}
export interface CarPlan {
  reading: number;
  readOn: string;
  yearly?: number;
  estimate: number;
  stop: number;
  /** When to go. Absent without two dated odometer readings. */
  by?: string;
  overdue: boolean;
  wakeOn?: string;
  tasks: Task[];
}

export function carPlan(
  receipts: Receipt[],
  now = today(),
): CarPlan | undefined {
  const readings = receipts
    .filter(
      (r): r is Receipt & { miles: number } =>
        r.miles !== undefined && r.date <= now,
    )
    .sort((a, b) => a.date.localeCompare(b.date) || a.miles - b.miles);
  const last = readings.at(-1);
  if (!last) return;
  const first = readings.find((r) => r.date >= addMonths(last.date, -18))!;
  const span = between(first.date, last.date);
  const daily =
    span >= 30 && last.miles > first.miles
      ? (last.miles - first.miles) / span
      : undefined;
  const reading = Math.max(...readings.map((r) => r.miles));
  const estimate = Math.max(
    reading,
    Math.round(last.miles + (daily ?? 0) * between(last.date, now)),
  );
  const dateAt = (miles: number) =>
    daily
      ? addDays(last.date, Math.ceil((miles - last.miles) / daily))
      : undefined;
  const rows = ITEM_IDS.map((item) => ({
    item,
    rule: ITEMS[item] as Rule,
    done: receipts
      .filter((r) => r.date <= now && r.work.some((w) => w.item === item))
      .sort((a, b) => b.date.localeCompare(a.date))[0],
  }));
  const ahead = reading + 12_000;
  const stop = Math.min(
    ...rows.flatMap(({ rule }) =>
      stops(rule, ahead).filter((at) => at > reading),
    ),
  );
  const stopDate = dateAt(stop);
  let by = stopDate;
  const tasks: Task[] = [];
  for (const { item, rule, done } of rows) {
    const chart = stops(rule, stop);
    const limitMiles = done?.miles ? done.miles + rule.miles : undefined;
    const limitDate = done && addMonths(done.date, rule.months);
    const reached =
      !!done &&
      ((limitMiles !== undefined && limitMiles <= stop) ||
        limitDate! <= (stopDate ?? now));
    if (!chart.includes(stop) && !reached) continue;
    const base = { item, name: ITEMS[item].name };
    const quote = done?.work.find((w) => w.item === item)?.quote;
    if (!done) {
      const earlier = chart.some((at) => at < stop);
      tasks.push({
        ...base,
        status: earlier ? "proof" : "due",
        detail: earlier
          ? "No receipt shows this. Look for one before paying."
          : `First due at ${count(stop)} miles.`,
      });
      continue;
    }
    const limits = [
      limitMiles && count(limitMiles) + " mi",
      shortDate(limitDate!),
    ]
      .filter(Boolean)
      .join(" or ");
    if (reached) {
      for (const at of [
        limitDate!,
        limitMiles === undefined ? undefined : dateAt(limitMiles),
      ])
        if (at && (!by || at < by)) by = at;
      tasks.push({
        ...base,
        status: "due",
        detail: `Last done ${shortDate(done.date)}. Due by ${limits}.`,
        ...(quote ? { quote } : {}),
      });
    } else
      tasks.push({
        ...base,
        status: "done",
        detail: `Done ${shortDate(done.date)}. Good until ${limits}.`,
        ...(quote ? { quote } : {}),
      });
  }
  const latest = receipts.reduce((a, b) => (b.date > a.date ? b : a));
  for (const task of tasks)
    if (latest.offered?.includes(task.item)) task.offered = true;
  const order = { due: 0, proof: 1, done: 2 };
  tasks.sort((a, b) => order[a.status] - order[b.status]);
  const wake = by && addDays(by, -30);
  return {
    reading,
    readOn: last.date,
    ...(daily
      ? { yearly: Math.max(100, Math.round((daily * 365.25) / 100) * 100) }
      : {}),
    estimate,
    stop,
    ...(by ? { by } : {}),
    overdue: !!by && by < now,
    ...(wake ? { wakeOn: wake < now ? now : wake } : {}),
    tasks,
  };
}

/** Work a shop could price. Finished work stays off. */
export const wanted = (plan: CarPlan) =>
  plan.tasks.filter((t) => t.status !== "done").map((t) => t.item);

/** Plain words for the crew. The car's history, mileage and dates stay in the notebook. */
export function requestFor(items: ItemId[], area = "") {
  if (!items.length) throw new GarageError("Pick at least one service.");
  const replaced = items
    .filter((i) => i !== "oil" && i !== "tires")
    .map((i) => ITEMS[i].name);
  const work = [
    ...(items.includes("oil")
      ? ["full synthetic oil change with a new filter"]
      : []),
    ...(replaced.length
      ? [
          (replaced.length > 1
            ? replaced.slice(0, -1).join(", ") + " and " + replaced.at(-1)
            : replaced[0]) + " replaced",
        ]
      : []),
    ...(items.includes("tires") ? ["tires rotated"] : []),
  ].join(", ");
  return `I need ${work} for a ${CAR}${area ? " in " + area : ""}.`;
}

/** Mixed work goes to a general shop. Pip still names the trade for a single service. */
export const requestTurn = (items: ItemId[], area = "") => ({
  text: requestFor(items, area),
  ...(items.some((i) => i !== "oil") ? { edit: { terms: "auto repair" } } : {}),
});

export interface GarageNote {
  date: string;
  requestId?: string;
  text: string;
}
export interface Garage {
  receipts: Receipt[];
  readBy?: "agent" | "rules" | "roadbook";
  /** Stops Dash already started a request for. */
  started: number[];
  note?: GarageNote;
  checkedAt?: string;
}
export const emptyGarage = (): Garage => ({ receipts: [], started: [] });
export interface GarageView extends Garage {
  plan?: CarPlan;
  roadbook?: boolean;
}

/** What one morning's check should do. It can prepare a request but never call anyone. */
export function morning(garage: Garage, now: string) {
  const plan = carPlan(garage.receipts, now);
  if (!plan) return { plan, quiet: "Add a receipt with an odometer reading." };
  if (!plan.by)
    return {
      plan,
      quiet: "Add a second odometer reading so I can estimate dates.",
    };
  const items = wanted(plan);
  if (!items.length)
    return {
      plan,
      quiet: `Your receipts cover the ${count(plan.stop)}-mile service.`,
    };
  if (addDays(now, 30) < plan.by)
    return {
      plan,
      quiet: `All quiet. I’ll start asking around ${shortDate(plan.wakeOn!)}.`,
    };
  if (garage.started.includes(plan.stop))
    return {
      plan,
      quiet: `I already started the ${count(plan.stop)}-mile request.`,
    };
  return { plan, items };
}

/** Fictional paperwork, dated from today so the example never goes stale. */
export function sampleReceipts(now = today()) {
  const day = (days: number) => shortDate(addDays(now, -days));
  return `Evergreen Auto Care · ${day(790)}
Odometer: 29,640
Brake fluid exchange, DOT 3 — $129
Synthetic oil and filter change

Sleigh Service Center · ${day(273)}
Odometer: 50,900
Replaced engine air filter — $42
Replaced cabin air filter — $58
Synthetic oil and filter change
Declined: fuel system cleaning

Sleigh Service Center · ${day(30)}
Odometer: 57,640
Synthetic oil and filter change — $89
Rotated tires
RECOMMENDED NEXT VISIT: 60K package $689
  Replace spark plugs
  Replace brake fluid
  Replace engine air filter
  Replace cabin air filter`;
}
