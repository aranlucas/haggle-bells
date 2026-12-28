import { createHmac } from "node:crypto";
import path from "node:path";
import { PrivateFile } from "../src/signin.ts";

/** Only Eve's local connection may spend the search quota. Never send the owner cookie. */
export async function searchToken() {
  const file = new PrivateFile<{ key: string }>(
    path.join(process.env["HAGGLE_DATA"] || ".data", "owner.json"),
  );
  const owner = await file.read();
  if (!owner?.key) return undefined;
  return createHmac("sha256", owner.key)
    .update("haggle-bells/local-web-search/v1")
    .digest("base64url");
}
