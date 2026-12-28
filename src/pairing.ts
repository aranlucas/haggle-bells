import { createHmac, randomInt } from "node:crypto";
import path from "node:path";
import { PrivateFile, same } from "./signin.ts";

type Pass = { proof: string; expires: number; tries: number };
const proof = (key: string, code: string) =>
  createHmac("sha256", key)
    .update("browser/" + code)
    .digest("base64url");

/** The CLI and an authenticated owner can each issue a code. The one desk
 * process serializes redemptions. No reusable secret travels in a URL. */
export class Pairing {
  private readonly file: PrivateFile<Pass>;
  private readonly key: string;
  private checking = false;

  constructor(folder: string, key: string) {
    this.file = new PrivateFile<Pass>(path.join(folder, "browser-code.json"));
    this.key = key;
  }

  async issue() {
    const code = randomInt(100_000_000).toString().padStart(8, "0");
    const expires = Date.now() + 5 * 60_000;
    await this.file.write({ proof: proof(this.key, code), expires, tries: 5 });
    return { code, expires };
  }

  async redeem(code: string) {
    if (this.checking || !/^\d{8}$/.test(code)) return false;
    this.checking = true;
    try {
      const pass = await this.file.read();
      if (!pass || pass.tries <= 0 || pass.expires <= Date.now()) return false;
      const accepted = same(proof(this.key, code), pass.proof);
      await this.file.write({ ...pass, tries: accepted ? 0 : pass.tries - 1 });
      return accepted;
    } finally {
      this.checking = false;
    }
  }
}
