import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { PrivateFile } from "../src/signin.ts";

// The Sprite's daily automation runs this. It asks the desk to check the car.
// The desk may prepare a request and look for shops. It cannot approve a call.
const directory = process.env.HAGGLE_DATA || ".data";
const origin = new URL(process.env.HAGGLE_URL || "http://localhost:3000")
  .origin;
const desk = `http://127.0.0.1:${process.env.PORT || 8080}/eve/v1/board`;
const owner = await new PrivateFile(join(directory, "owner.json")).read();
if (!owner?.key) throw new Error("Start Haggle Bells first.");
const headers = {
  Cookie: "haggle_owner=" + owner.key,
  Origin: origin,
  "Content-Type": "application/json",
};
async function ask(path, body) {
  const response = await fetch(desk + path, {
    headers,
    redirect: "error",
    signal: AbortSignal.timeout(150_000),
    ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? "The desk refused.");
  return result;
}
// Waking the Sprite starts this script and the desk together. Give the desk time to answer.
let board;
for (let tries = 0; !board; tries++) {
  try {
    board = await ask("");
  } catch (error) {
    if (error?.cause?.code !== "ECONNREFUSED" || tries >= 60) throw error;
    await setTimeout(1000);
  }
}
const { revision } = board;
const { garage } = await ask("/do/watch", { base: revision });
console.log(garage?.note?.text ?? "Nothing to report.");
