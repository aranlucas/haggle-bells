/** Finds shops on the web and works out which phone number each one publishes about itself. */

export interface Hit { title: string; url: string; content?: string }

export interface Shop {
  /** The page's own title: a stranger's words, not a checked name. */
  title: string;
  site: string;
  url: string;
  phone: string;
  /** True when the shop's own page shows the number, false when only the search result did. */
  onOwnPage: boolean;
  about: string;
}

export interface Web {
  search: (query: string) => Promise<Hit[]>;
  /** The page's HTML, or nothing when it cannot be read. */
  read: (url: string) => Promise<string | undefined>;
}

/** Sites that list other people's businesses. A number there may belong to anyone. */
const LISTINGS = /(^|\.)(yelp|reddit|facebook|instagram|tiktok|youtube|linkedin|nextdoor|quora|x|twitter|kbb|yourmechanic|repairpal|carfax|cars|edmunds|angi|thumbtack|homeadvisor|bbb|yellowpages|mapquest|tripadvisor|groupon|google|bing|wikipedia|craigslist|openbay|autoblog|consumerreports|superpages|manta|foursquare|wikihow)\.(com|org|net)$|\.(gov|edu|mil)$/;

const TOLL_FREE = /^\+1(800|833|844|855|866|877|888|900)/;
const PHONE = /(?<![\d.-])(?:\+?1[-. ]?)?\(?([2-9]\d{2})\)?[-. ]{0,2}([2-9]\d{2})[-. ]?(\d{4})(?![\d-])/g;

/** Every US number written in some text, in full form, in the order they appear. */
export function numbersIn(text: string): string[] {
  return [...new Set([...text.matchAll(PHONE)].map(([, area, exchange, line]) => `+1${area}${exchange}${line}`))];
}

const local = (numbers: string[]) => numbers.filter((number) => !TOLL_FREE.test(number));

/** The number a page gives for itself: the one it links most for tapping, or else the first it shows. */
export function numberOn(html: string, hint?: string): string | undefined {
  const linked = local([...html.matchAll(/href\s*=\s*["']?tel:([^"'>\s]+)/gi)].flatMap(([, value]) => numbersIn(decode(value ?? ""))));
  const shown = local(numbersIn(html.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ").replaceAll("&nbsp;", " ")));

  if (hint && (linked.includes(hint) || shown.includes(hint))) {
    return hint;
  }

  return linked[0] ?? shown[0];
}

function decode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** Looks shops up and keeps only those with a number of their own. Best matches first. */
export async function findShops(web: Web, what: string, near: string, most = 6): Promise<Shop[]> {
  const searches = await Promise.allSettled([web.search(`${what} ${near} phone number`), web.search(`best local ${what} in ${near}`)]);
  const hits = searches.flatMap((search) => (search.status === "fulfilled" ? search.value : []));

  if (!hits.length && searches[0].status === "rejected") {
    throw searches[0].reason;
  }

  const sites = new Map<string, Hit>();

  for (const hit of hits) {
    const site = siteOf(hit.url);

    // The hit that already shows a number is the better page to start from.
    if (site && !LISTINGS.test(site) && (!sites.has(site) || (!numbersIn(sites.get(site)?.content ?? "").length && numbersIn(hit.content ?? "").length))) {
      sites.set(site, hit);
    }
  }

  const shops = await Promise.all([...sites].slice(0, most * 2).map(async ([site, hit]): Promise<Shop | undefined> => {
    const about = `${hit.title} ${hit.content ?? ""}`;
    const hint = local(numbersIn(about))[0];
    const page = await web.read(hit.url).catch(() => undefined);
    const own = page === undefined ? undefined : numberOn(page, hint);
    const phone = own ?? hint;

    return phone ? { title: hit.title, site, url: clean(hit.url), phone, onOwnPage: own !== undefined, about: (hit.content ?? "").slice(0, 300) } : undefined;
  }));

  const seen = new Set<string>();

  return shops
    .filter((shop): shop is Shop => shop !== undefined && !seen.has(shop.phone) && Boolean(seen.add(shop.phone)))
    .sort((a, b) => Number(b.onOwnPage) - Number(a.onOwnPage))
    .slice(0, most);
}

function siteOf(url: string): string | undefined {
  try {
    const { protocol, hostname } = new URL(url);

    return protocol === "https:" ? hostname.replace(/^www\./, "") : undefined;
  } catch {
    return undefined;
  }
}

/** Drops tracking from an address before the owner sees it. */
function clean(url: string): string {
  const { origin, pathname } = new URL(url);

  return origin + pathname;
}
