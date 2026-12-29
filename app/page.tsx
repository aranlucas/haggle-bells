import { ownerAuth } from "../src/workos.ts";
import { Live } from "./_components/live.tsx";
import { HostedPractice } from "./_components/hosted.tsx";

export const dynamic = "force-dynamic";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string; auth?: string }>;
}) {
  const singleSite = process.env.HAGGLE_SINGLE_SITE === "yes";
  if (singleSite && (await searchParams).mode !== "live")
    return <HostedPractice liveHref="/?mode=live" />;
  return (
    <Live
      singleSite={singleSite}
      workos={!!ownerAuth()}
      authFailed={(await searchParams).auth === "failed"}
    />
  );
}
