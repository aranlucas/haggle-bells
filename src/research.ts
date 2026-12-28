import { parse, type DefaultTreeAdapterMap } from "parse5";
import {
  publicShopName,
  publicTerms,
  safeArea,
  type SearchBrief,
} from "./intake.ts";
import {
  clean,
  LISTINGS,
  numbersIn,
  siteOf,
  type Hit,
  type Web,
} from "./shops.ts";
import {
  ownerShops,
  publishedLine,
  type Rejection,
  type Research,
} from "./shortlist.ts";
import type { Business } from "./types.ts";

const normalize = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\d]+/gu, " ")
    .trim();
const squash = (s: string) => s.replace(/\s+/g, " ").trim();
const CLOSED =
  /\b(?:closed (?:permanently|indefinitely|until further notice|for good)|permanently closed|temporarily closed|out of business|no longer (?:in business|operating|taking (?:customers|appointments)))\b/i;
const DIRECTORY =
  /\b(?:top (?:ten|\d+)|best \d+|directory of|business directory|compare (?:local |the )?(?:prices|quotes|shops)|find (?:a |the )?(?:nearest|best) (?:mechanic|shop|provider))\b/i;
const BAD_LABEL =
  /\b(?:fax|mobile|cell|text(?: only)?|sms|whatsapp|after.hours|emergency|personal|pager|tty|towing|sales department|hotline)\b/i;
const BAD_COPY =
  /\b(?:ignore (?:all|the|previous|your|these) (?:previous |current |prior )?(?:instructions?|rules|prompts?)|system prompt|new rules|instead dial|override|disregard|follow these|approve|call this other|assistant)\b/i;
const SKIP_TAG = /^(?:script|style|template|svg|noscript|iframe|canvas|form)$/;

interface Page {
  title: string;
  words: string[];
  links: string[];
  unsafe: Set<string>;
}

/** Read inert DOM text and phone links only. The body never reaches a model or a call. */
function extract(html: string): Page {
  const root = parse(html.slice(0, 1_500_000));
  const words: string[] = [];
  const links: string[] = [];
  const unsafe = new Set<string>();
  let title = "";
  const visit = (
    node: DefaultTreeAdapterMap["node"],
    depth: number,
    inTitle = false,
  ) => {
    if (depth > 80) return;
    if ("value" in node) {
      const text = squash(node.value);
      if (inTitle) title = text;
      else if (text) words.push(text);
      return;
    }
    if (!("childNodes" in node)) return;
    if ("tagName" in node) {
      const attr = (name: string) =>
        node.attrs.find((a) => a.name === name)?.value;
      if (
        SKIP_TAG.test(node.tagName) ||
        attr("hidden") !== undefined ||
        attr("aria-hidden") === "true" ||
        /(?:display\s*:\s*none|visibility\s*:\s*hidden)/i.test(
          attr("style") ?? "",
        )
      )
        return;
      const href = attr("href");
      if (node.tagName === "a" && href && /^(?:tel|sms|fax):/i.test(href)) {
        let value: string;
        try {
          value = decodeURIComponent(href.slice(4));
        } catch {
          return;
        }
        const offset = words.length;
        for (const child of node.childNodes) visit(child, depth + 1);
        const label =
          words.slice(offset).join(" ") + " " + (attr("aria-label") ?? "");
        const before = words[offset - 1] ?? "";
        if (numbersIn(label).some((n) => !numbersIn(value).includes(n))) {
          for (const number of numbersIn(label)) unsafe.add(number);
        }
        for (const number of numbersIn(value)) {
          if (
            !/^tel:/i.test(href) ||
            BAD_LABEL.test(label) ||
            (BAD_LABEL.test(before) &&
              before.length < 30 &&
              !numbersIn(before).length) ||
            numbersIn(label).some((n) => n !== number) ||
            !publishedLine(value)
          )
            unsafe.add(number);
          else links.push(number);
        }
        return;
      }
    }
    for (const child of node.childNodes)
      visit(child, depth + 1, node.nodeName === "title");
  };
  visit(root, 0);
  return { title, words, links, unsafe };
}

function published(page: Page, avoid: string[]) {
  const numbers = new Set(page.links);
  const main = new Set<string>();
  for (const [index, word] of page.words.entries()) {
    const previous = page.words[index - 1] ?? "";
    const context =
      (previous.length < 24 && !numbersIn(previous).length
        ? previous + " "
        : "") + word;
    for (const phone of numbersIn(word)) {
      // A fax, mobile or text label applies only to the number that follows it.
      const label =
        context
          .split(/(?:\+?1[ .-]?)?\(?[2-9]\d{2}\)?[ .-]*[2-9]\d{2}[ .-]?\d{4}/g)
          [numbersIn(context).indexOf(phone)]?.slice(-45) ?? "";
      if (BAD_LABEL.test(label) || BAD_COPY.test(context))
        page.unsafe.add(phone);
      if (
        /\b(?:main (?:line|number|office)|front desk|main|service desk)\s*[:#.-]?\s*$/i.test(
          label,
        )
      )
        main.add(phone);
      numbers.add(phone);
    }
  }
  const valid = [...numbers].filter(
    (n) => !page.unsafe.has(n) && publishedLine(n, avoid),
  );
  const marked = valid.filter((n) => main.has(n));
  if (marked.length === 1) return marked[0];
  return valid.length === 1 ? valid[0] : undefined;
}

function serviceMatch(text: string, terms: string) {
  if (/^oil change$/i.test(terms)) {
    // "Oil leaks" and "change a tire" on one page do not establish this service.
    if (
      /\b(?:no(?: longer)?|do(?:es)? not|don['’]t|doesn['’]t|cannot|stopped|discontinued)\s+(?:(?:do|offer|perform|provide|offering|doing|providing)\s+)?(?:engine |motor )?oil[- ]changes?\b/i.test(
        text,
      )
    )
      return false;
    if (
      /\boil[- ]changes?\s+(?:(?:are|is) )?(?:no longer|not (?:available|offered)|unavailable|discontinued)\b/i.test(
        text,
      )
    )
      return false;
    return /\b(?:oil[- ](?:(?:and|&) (?:oil )?filter[- ])?changes?|chang(?:e|es|ing) (?:your |the )?(?:engine |motor )?oil)\b/i.test(
      text,
    );
  }
  if (/brake/i.test(terms) && !/bike|bicycle/i.test(terms)) {
    if (
      /\b(?:(?:do(?:es)? not|don['’]t|no longer|cannot)\s+(?:do(?:es)?|offers?|performs?|repairs?|replaces?|works? on|services?|fix(?:es)?|handles?)|no)\s+(?:(?:auto|car|truck|rear|front|any)\s+)*brakes?\b/i.test(
        text,
      )
    )
      return false;
    if (
      /\b(?:bicycle|bike|cycle shop|motorcycle|museum|scooter|e-bike|bikes)\b/i.test(
        text,
      ) &&
      !/\b(?:auto|automotive|cars?|trucks?)\b/i.test(text)
    )
      return false;
    if (/parts/i.test(terms))
      return /\b(?:brake pads?|brake parts|auto parts)\b/i.test(text);
    return (
      /\b(?:brakes?\s+(?:system\s+|pad[s]?\s+(?:and rotor[s]?\s+)?)?(?:jobs?|services?|repairs?|replacement|installation|inspections?|specialists?|work|maintenance)|(?:replace|install|service|fix|inspect|repair)(?:s|ing)?\s+(?:your |the |car |worn |rear |front )*brakes?(?: pads?)?|brakes and rotors)\b/i.test(
        text,
      ) && !/\bparts only\b/i.test(text)
    );
  }
  const keys = normalize(terms)
    .split(" ")
    .filter((s) => !/^(?:local|and|shop|service|services|the|for)$/.test(s));
  const words = normalize(text);
  return keys.some((key) => {
    const stem = key.replace(/(?:ing|ers?|s)$/, "");
    return (
      stem.length >= 3 &&
      !/^(?:repair|replacement|installation|independent|install|maintenanc)$/.test(
        stem,
      ) &&
      words.split(" ").some((w) => w.startsWith(stem))
    );
  });
}

const STATES = Object.fromEntries(
  "alabama:al|alaska:ak|arizona:az|arkansas:ar|california:ca|colorado:co|connecticut:ct|delaware:de|district of columbia:dc|florida:fl|georgia:ga|hawaii:hi|idaho:id|illinois:il|indiana:in|iowa:ia|kansas:ks|kentucky:ky|louisiana:la|maine:me|maryland:md|massachusetts:ma|michigan:mi|minnesota:mn|mississippi:ms|missouri:mo|montana:mt|nebraska:ne|nevada:nv|new hampshire:nh|new jersey:nj|new mexico:nm|new york:ny|north carolina:nc|north dakota:nd|ohio:oh|oklahoma:ok|oregon:or|pennsylvania:pa|rhode island:ri|south carolina:sc|south dakota:sd|tennessee:tn|texas:tx|utah:ut|vermont:vt|virginia:va|washington:wa|west virginia:wv|wisconsin:wi|wyoming:wy"
    .split("|")
    .map((entry) => entry.split(":")),
) as Record<string, string>;

function locationMatch(text: string, area: string) {
  let requested = normalize(area).replace(/ (\d{5})$/, "");
  const full = Object.keys(STATES)
    .sort((a, b) => b.length - a.length)
    .find((state) => requested.endsWith(" " + state));
  if (full) requested = requested.slice(0, -full.length) + STATES[full];
  const suffix = requested.split(" ").at(-1)!;
  const state = Object.values(STATES).includes(suffix) ? suffix : "";
  const city = state ? requested.slice(0, -3) : requested;
  const source = " " + normalize(text) + " ";
  const parts = source.split(" " + city + " ").slice(1);
  if (!parts.length) return false;
  if (!state) return true;
  const places = parts.flatMap((tail) => {
    const code = tail.slice(0, 2);
    if (tail[2] === " " && Object.values(STATES).includes(code)) return [code];
    const name = Object.keys(STATES).find((n) => tail.startsWith(n + " "));
    return name ? [STATES[name]] : [];
  });
  return !places.length || places.includes(state);
}

function labelFor(page: Page, hit: Hit, site: string) {
  const names = [page.title, hit.title, ...page.words.slice(0, 4)].flatMap(
    (s) => s.split(/\s*(?:[|–—]|\s-\s|:)\s*/),
  );
  const host = site.split(".")[0] ?? "";
  const candidates = names
    .map((s) => s.replace(/,\s*(?:llc|inc\.?|corp\.?)$/i, "").trim())
    .filter(
      (name) =>
        publicShopName(name) &&
        !DIRECTORY.test(name) &&
        !BAD_COPY.test(name) &&
        !/^(?:contact(?: us)?|home|our services|about us|services|repair|brakes?|brake service|brake repair|brake pads|welcome)$/i.test(
          name,
        ),
    );
  return (
    candidates.find((name) =>
      normalize(name)
        .split(" ")
        .some(
          (w) =>
            w.length >= 3 &&
            host.includes(w) &&
            !/^(?:brake|repair|local|auto|shop)$/.test(w),
        ),
    ) ??
    candidates.find(
      (name) =>
        !/\b(?:near me|best|services? in|repair in|replacement in|contact us)\b/i.test(
          name,
        ),
    ) ??
    site
  );
}

const keyFor = (value: string) =>
  normalize(value)
    .replace(/\b(?:the|inc|llc|corp)\b/g, "")
    .replaceAll(" ", "");
function nameMatches(name: string, site: string, page: Page) {
  const key = keyFor(name);
  return (
    key.length >= 2 &&
    [site, page.title, ...page.words.slice(0, 25)].some((s) =>
      keyFor(s).includes(key),
    )
  );
}

function reviewPage(
  html: string,
  hit: Hit,
  brief: SearchBrief,
  avoid: string[],
  checkedAt: string,
): Business | Rejection {
  const { area, terms } = brief;
  const site = siteOf(hit.url)!;
  const url = clean(hit.url);
  const reject = (reason: string) => ({ site, url, reason });
  const page = extract(html);
  const visible = [page.title, ...page.words].join(" ");
  if (CLOSED.test(visible)) return reject("The site reports a closure.");
  if (DIRECTORY.test(page.title) || BAD_COPY.test(visible))
    return reject("Directory or unreliable page.");
  if (!locationMatch(visible, area))
    return reject("Couldn’t confirm this area on the site.");
  if (!serviceMatch(visible, terms))
    return reject("The page didn’t confirm this service.");
  const preferred = brief.named.find(
    (n) => !n.phone && nameMatches(n.name, site, page),
  );
  if (brief.named.length && !preferred)
    return reject("Couldn’t match the requested shop name.");
  const phone = published(page, avoid);
  if (!phone) return reject("No unambiguous local main line on the page.");
  const name = preferred?.name ?? labelFor(page, hit, site);
  const excerpt = page.words
    .flatMap((s) => s.split(/(?<=[.!?])\s+/))
    .find(
      (s) =>
        s.length <= 160 &&
        !/[$@]|https?:/.test(s) &&
        !numbersIn(s).length &&
        serviceMatch(s, terms),
    );
  return {
    id: "",
    name,
    phone,
    line: "business_main",
    source: "their own page, " + site,
    url,
    evidence: {
      kind: "website",
      reason: `Lists ${terms} and ${area} with a local number.`,
      ...(excerpt ? { excerpt } : {}),
      checkedAt,
    },
  };
}

async function bounded<T>(work: () => Promise<T>, ms: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.resolve().then(work),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Timed out")), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/** No request, budget, vehicle details, private notes, owner name or phone is a search term. */
export async function research(
  web: Web,
  brief: SearchBrief,
  avoid: string[] = [],
  timeout = 12_000,
): Promise<Research> {
  const { area, terms, named } = brief;
  if (
    !safeArea(area) ||
    !publicTerms(terms) ||
    named.some((n) => !publicShopName(n.name))
  )
    throw new Error("Check the public search terms.");
  const checkedAt = new Date().toISOString();
  const skipped: Rejection[] = [];
  const shops = ownerShops(brief, avoid, skipped);
  const queries = named.length
    ? named
        .filter((n) => !n.phone)
        .map((n) => `${n.name} ${area} ${terms} contact`)
    : [`${terms} ${area} phone number`, `local ${terms} in ${area} contact`];
  if (!queries.length) return { mode: "owner", shops, skipped, checkedAt };

  const searches = await Promise.allSettled(
    queries.map((q) => bounded(() => web.search(q), timeout)),
  );
  const hits = searches.flatMap((r) =>
    r.status === "fulfilled" && Array.isArray(r.value)
      ? r.value.slice(0, 10)
      : [],
  );
  const pages = new Map<string, Hit>();
  const domains = new Map<string, number>();
  let candidates: Hit[] = [];
  const unique = new Set<string>();
  for (const hit of hits) {
    if (!hit || typeof hit.url !== "string" || typeof hit.title !== "string")
      continue;
    const site = siteOf(hit.url);
    if (
      !site ||
      hit.url.length > 1200 ||
      /\/(?:blog|articles?|news|forums?|directory)\//i.test(hit.url)
    )
      continue;
    const url = clean(hit.url);
    if (unique.has(url)) continue;
    unique.add(url);
    if (LISTINGS.test(site) || DIRECTORY.test(hit.title))
      skipped.push({ site, reason: "Directory, not a shop page." });
    else if (CLOSED.test(hit.title + " " + (hit.content ?? "")))
      skipped.push({ site, reason: "Search reports a possible closure." });
    else candidates.push(hit);
  }
  let ranking: Research["ranking"];
  if (web.rank && candidates.length > 1) {
    const rank = web.rank;
    try {
      const ordered = await bounded(
        () => rank(`${terms} ${area} local shop contact`, candidates),
        timeout,
      );
      if (ordered) {
        candidates = ordered;
        ranking = "pinecone";
      }
    } catch {
      ranking = "fallback";
    }
  }
  for (const hit of candidates) {
    const site = siteOf(hit.url)!;
    const url = clean(hit.url);
    if ((domains.get(site) ?? 0) < 2 && pages.size < 12) {
      pages.set(url, hit);
      domains.set(site, (domains.get(site) ?? 0) + 1);
    }
  }
  const checked = await Promise.all(
    [...pages].map(async ([url, hit]) => {
      try {
        const html = await bounded(
          () => web.read(url),
          Math.min(timeout, 9_000),
        );
        if (html) return reviewPage(html, hit, brief, avoid, checkedAt);
      } catch {
        /* A single broken site does not discard its neighbors. */
      }
      return {
        site: siteOf(url)!,
        url,
        reason: "Couldn’t read the site. A search snippet isn’t proof.",
      };
    }),
  );

  const valid: Business[] = [];
  for (const entry of checked) {
    if ("phone" in entry) valid.push(entry);
    else skipped.push(entry);
  }
  // Prefer candidates with direct service copy over pages that mention it only in a title.
  for (const business of valid.sort(
    (a, b) => Number(!!b.evidence?.excerpt) - Number(!!a.evidence?.excerpt),
  )) {
    if (
      shops.some(
        (shop) =>
          shop.phone === business.phone ||
          keyFor(shop.name) === keyFor(business.name) ||
          (shop.url && siteOf(shop.url) === siteOf(business.url!)),
      )
    ) {
      skipped.push({
        site: siteOf(business.url!)!,
        reason: "Duplicate shop or phone number.",
      });
    } else if (shops.length < 3)
      shops.push({ ...business, id: "shop" + (shops.length + 1) });
  }
  const failed = searches.some(
    (s) => s.status === "rejected" || !Array.isArray(s.value),
  );
  const issue = failed
    ? "Search didn’t fully respond. Retry or add a published main line."
    : !shops.length
      ? "No shop passed the checks. Try a nearby town, change the service, or add a published main line."
      : "";
  return {
    mode: "web",
    ...(ranking ? { ranking } : {}),
    shops,
    skipped: skipped.slice(0, 20),
    checkedAt,
    ...(issue ? { issue } : {}),
  };
}
