import { join } from "node:path";
import { Pairing } from "../src/pairing.ts";
import { PrivateFile } from "../src/signin.ts";

const directory = process.env.HAGGLE_DATA || ".data";
const owner = await new PrivateFile(join(directory, "owner.json")).read();
if (!owner?.key) {
  console.error(
    "Start Haggle Bells first, then use the same HAGGLE_DATA directory.",
  );
  process.exitCode = 1;
} else {
  const { code } = await new Pairing(directory, owner.key).issue();
  console.log(
    "Open My quotes and enter " +
      code +
      ". This code gives owner access once and expires in five minutes. Keep it private.",
  );
}
