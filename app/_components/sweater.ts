/** Knits the sweater: every stitch is one small V, grouped into one path per yarn. */
const MOTIFS: Record<string, string[]> = {
  phone: [
    ".RRRRRRRRR.",
    "RRRRRRRRRRR",
    "RR.RRRRR.RR",
    "...R.R.R...",
    "..RRRRRRR..",
    ".RRR.R.RRR.",
    ".RRRR.RRRR.",
    ".RRRRRRRRR.",
  ],
  bell: [
    "...G...",
    "..GGG..",
    ".GGGGG.",
    ".GGGGG.",
    ".GGGGG.",
    "GGGGGGG",
    "...C...",
  ],
  dollar: ["..G..", ".GGGG", "G.G..", ".GGG.", "..G.G", "GGGG.", "..G.."],
  cat: ["K...K", "KKKKK", "KGKGK", "KKCKK", ".KKK."],
};

const COLS = 64;
const ROWS = 52;
const W = 10;
const H = 9;

function grid(): string[][] {
  const cells = Array.from({ length: ROWS }, () =>
    Array.from({ length: COLS }, () => "N"),
  );
  const put = (
    name: string,
    x: number,
    y: number,
    swap: Record<string, string> = {},
  ) => {
    MOTIFS[name]?.forEach((row, dy) =>
      [...row].forEach((yarn, dx) => {
        const line = cells[y + dy];

        if (yarn !== "." && line && x + dx >= 0 && x + dx < COLS) {
          line[x + dx] = swap[yarn] ?? yarn;
        }
      }),
    );
  };
  const band = (y: number, height: number, yarn: string) => {
    for (let row = y; row < y + height; row += 1) {
      cells[row]?.fill(yarn);
    }
  };
  const zig = (y: number, yarn: string) => {
    for (let x = 0; x < COLS; x += 1) {
      const line = cells[y + (x % 4 === 3 ? 1 : x % 4)];

      if (line) {
        line[x] = yarn;
      }
    }
  };

  zig(6, "G");
  band(10, 10, "C");

  for (let x = -3; x < COLS; x += 14) {
    put("phone", x, 11);
  }

  band(20, 1, "R");
  zig(22, "C");

  for (let x = 1; x < COLS; x += 13) {
    put("bell", x, 27);
    put("dollar", x + 8, 27, { G: "C" });
  }

  zig(36, "R");
  band(40, 7, "G");

  for (let x = 2; x < COLS; x += 9) {
    put("cat", x, 41);
  }

  band(47, 1, "C");
  band(48, 4, "R");

  return cells;
}

const YARN: Record<string, string> = {
  N: "#0b6b3c",
  R: "#d3172f",
  C: "#fff4dc",
  G: "#f2b521",
  K: "#1d1a1a",
};

/** The sweater with its price tag. `tag` and `note` are plain text and are escaped here. */
export function sweater(tag: string, note: string): string {
  const paths: Record<string, string> = {};

  grid().forEach((row, y) =>
    row.forEach((yarn, x) => {
      const l = x * W;
      const t = y * H;
      paths[yarn] = `${paths[yarn] ?? ""}M${l} ${t}l5 5l5-5v6l-5 5l-5-5z`;
    }),
  );
  const safe = (text: string) =>
    text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  const outline =
    "M222 8Q320 62 418 8L500 34Q560 62 580 130L636 360L548 388L496 226V462H144V226L92 388L4 360L60 130Q80 62 140 34Z";

  return `<svg viewBox="0 0 640 474" role="img" aria-label="${safe(`Ugly sweater with a price tag: ${tag}, ${note}`)}">
<defs><clipPath id="cut"><path d="${outline}"/></clipPath></defs>
<g clip-path="url(#cut)"><rect width="640" height="474" fill="#07331d"/>${Object.entries(
    paths,
  )
    .map(([yarn, d]) => `<path d="${d}" fill="${YARN[yarn]}"/>`)
    .join("")}
<path d="M144 226V462M496 226V462" stroke="#04210f" stroke-width="7" opacity=".55"/><path d="M4 360l88 28l7-24L10 337zM636 360l-88 28l-7-24L630 337z" fill="#d3172f"/></g>
<path d="M214 5Q320 76 426 5" fill="none" stroke="#d3172f" stroke-width="20" stroke-linecap="round"/>
<path d="M320 58Q350 110 326 172" fill="none" stroke="#fff4dc" stroke-width="4"/>
<g transform="rotate(-4 320 262)"><path d="M190 200L222 168H440Q450 168 450 178V346Q450 356 440 356H200Q190 356 190 346Z" fill="#1d1a1a" opacity=".35" transform="translate(7 9)"/><path d="M190 200L222 168H440Q450 168 450 178V346Q450 356 440 356H200Q190 356 190 346Z" fill="#ffe14a"/><circle cx="322" cy="184" r="8" fill="#07331d"/>
<text x="320" y="282" text-anchor="middle" font-family="Chango, Impact, sans-serif" font-size="${tag.length > 5 ? 54 : 76}" fill="#b30d22">${safe(tag)}</text>
<text x="320" y="326" text-anchor="middle" font-family="Fredoka, Verdana, sans-serif" font-weight="600" font-size="24" fill="#1d1a1a">${safe(note)}</text></g></svg>`;
}
