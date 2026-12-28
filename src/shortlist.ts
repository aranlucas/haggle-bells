import { checkBusiness } from "./plan.ts";
import { numbersIn } from "./shops.ts";
import type { Business } from "./types.ts";
import type { SearchBrief } from "./intake.ts";

export interface Rejection {
  site: string;
  reason: string;
  url?: string;
}
export interface Research {
  mode: "fixture" | "web" | "owner";
  ranking?: "pinecone" | "fallback";
  shops: Business[];
  skipped: Rejection[];
  issue?: string;
  checkedAt: string;
}

export function publishedLine(
  phone: string,
  avoid: string[] = [],
): string | undefined {
  const [number, another] = numbersIn(phone);
  if (
    !number ||
    another ||
    avoid.includes(number) ||
    phone.replace(/\D/g, "").replace(/^1/, "") !== number.slice(2)
  )
    return;
  try {
    checkBusiness({
      id: "",
      name: "Shop",
      phone: number,
      line: "business_main",
    });
    return number;
  } catch {
    return;
  }
}

export function ownerShops(
  brief: SearchBrief,
  avoid: string[],
  skipped: Rejection[],
): Business[] {
  const shops: Business[] = [];
  for (const lead of brief.named) {
    if (!lead.phone) continue;
    const phone = lead.main && publishedLine(lead.phone, avoid);
    if (!phone) {
      skipped.push({
        site: lead.name,
        reason:
          "Confirm a local published business main line, different from your own.",
      });
    } else if (
      shops.some(
        (b) =>
          b.phone === phone || b.name.toLowerCase() === lead.name.toLowerCase(),
      )
    ) {
      skipped.push({
        site: lead.name,
        reason: "That shop or number was already listed.",
      });
    } else {
      shops.push({
        id: "shop" + (shops.length + 1),
        name: lead.name,
        phone,
        line: "business_main",
        source: "Main line confirmed by you",
        evidence: {
          kind: "owner",
          reason:
            "Your choice. Service and location haven’t been checked online.",
        },
      });
    }
  }
  return shops;
}
