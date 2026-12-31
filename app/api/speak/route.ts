import { deepgram, speak } from "../../../src/deepgram.ts";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const gateway = await deepgram();
  if (!gateway)
    return Response.json(
      { error: "Voice is unavailable." },
      { status: 404, headers: { "Cache-Control": "no-store" } },
    );
  return speak(request, gateway);
}
