/** Finds shops on the web and works out which phone number each one publishes about itself. */

export interface Hit {
  title: string;
  url: string;
  content?: string;
}

export interface Shop {
  /** The page's own title: a stranger's words, not a checked name. */
  title: string;
  site: string;
  url: string;
  phone: string;
  /** Only businesses with their own published main line are returned. */
  onOwnPage: true;
  about: string;
}

export interface Web {
  rank?: (query: string, hits: Hit[]) => Promise<Hit[] | undefined>;
  search: (query: string) => Promise<Hit[]>;
  /** The page's HTML, or nothing when it cannot be read. */
  read: (url: string) => Promise<string | undefined>;
}

/** Sites that list other people's businesses. A number there may belong to anyone. */
export const LISTINGS =
  /(^|\.)(yelp|reddit|facebook|instagram|tiktok|youtube|linkedin|nextdoor|quora|x|twitter|kbb|yourmechanic|repairpal|carfax|cars|edmunds|angi|thumbtack|homeadvisor|bbb|yellowpages|mapquest|tripadvisor|groupon|google|bing|wikipedia|craigslist|openbay|autoblog|consumerreports|superpages|birdeye|chamberofcommerce|yellowbook|trustpilot|reviews|mechanicadvisor|findglocal|waze|manta|foursquare|wikihow)\.(com|org|net)$|\.(gov|edu|mil)$/;

const PHONE =
  /(?<![\d.-])(?:\+?1[-. ]?)?\(?([2-9]\d{2})\)?[-. ]{0,2}([2-9]\d{2})[-. ]?(\d{4})(?![\d-])/g;

/** Every US number written in some text, in full form, in the order they appear. */
export function numbersIn(text: string): string[] {
  return [
    ...new Set(
      [...text.matchAll(PHONE)].map(
        ([, area, exchange, line]) => `+1${area}${exchange}${line}`,
      ),
    ),
  ];
}

export function siteOf(url: string): string | undefined {
  try {
    const { protocol, hostname, username, password, port } = new URL(url);

    return protocol === "https:" &&
      !username &&
      !password &&
      !port &&
      /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i.test(hostname) &&
      !/\.(?:test|local|localhost|internal|home|lan|onion|arpa)$/i.test(
        hostname,
      )
      ? hostname.replace(/^www\./, "")
      : undefined;
  } catch {
    return undefined;
  }
}

/** Drops tracking from an address before the owner sees it. */
export function clean(url: string): string {
  const { origin, pathname } = new URL(url);

  return origin + pathname;
}
