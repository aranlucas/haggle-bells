// The public site forwards only practice actions to the isolated simulator.
// Never forward cookies, authorization, destination URLs or response headers.
export async function POST(request: Request) {
  if (process.env.HAGGLE_SINGLE_SITE !== "yes")
    return new Response(null, { status: 404 });
  const headers = request.headers;
  if (
    headers.get("origin") !== process.env.HAGGLE_URL?.replace(/\/$/, "") ||
    headers.get("x-haggle-practice") !== "1" ||
    headers.get("content-type") !== "application/json" ||
    (headers.has("sec-fetch-site") &&
      headers.get("sec-fetch-site") !== "same-origin")
  )
    return Response.json({ error: "Open Practice directly." }, { status: 403 });
  const reader = request.body?.getReader();
  if (!reader)
    return Response.json({ error: "Missing request." }, { status: 400 });
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 65536) {
      await reader.cancel();
      return Response.json({ error: "Request too large." }, { status: 413 });
    }
    chunks.push(value);
  }
  try {
    const upstream = await fetch("http://127.0.0.1:8090/practice", {
      method: "POST",
      redirect: "error",
      cache: "no-store",
      headers: {
        "content-type": "application/json",
        "x-haggle-practice": "1",
        "fly-client-ip": headers.get("fly-client-ip") ?? "unknown",
      },
      body: Buffer.concat(chunks),
      signal: AbortSignal.timeout(90000),
    });
    return Response.json(await upstream.json(), {
      status: upstream.status,
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return Response.json(
      { error: "Practice is unavailable. Please retry." },
      { status: 503 },
    );
  }
}
