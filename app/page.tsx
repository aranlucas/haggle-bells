import { deepgram } from "../src/deepgram.ts";
import { ownerAuth } from "../src/workos.ts";
import { Challenge } from "./_components/challenge.tsx";
import { HostedPractice } from "./_components/hosted.tsx";
import { Live } from "./_components/live.tsx";

export const dynamic = "force-dynamic";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string; auth?: string }>;
}) {
  const singleSite = process.env.HAGGLE_SINGLE_SITE === "yes";
  const voice = !!(await deepgram());
  const params = await searchParams;
  if (params.mode === "challenge")
    return (
      <Challenge
        voice={voice}
        liveHref={singleSite ? "/?mode=live" : "/"}
        practiceHref="/"
      />
    );
  if (singleSite && params.mode !== "live")
    return <HostedPractice voice={voice} liveHref="/?mode=live" />;
  return (
    <Live
      voice={voice}
      singleSite={singleSite}
      workos={!!ownerAuth()}
      authFailed={params.auth === "failed"}
    />
  );
}
