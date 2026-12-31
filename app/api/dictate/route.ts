import { deepgram, dictate } from "../../../src/deepgram.ts";

export async function POST(request: Request) {
  const gateway = await deepgram();
  if (!gateway) return new Response(null, { status: 404 });
  return dictate(request, gateway);
}
