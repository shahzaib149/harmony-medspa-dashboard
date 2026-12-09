import { Suspense } from "react";
import DashboardLayout from "@/components/layout/DashboardLayout";
import LyraCampaign from "@/components/campaigns/LyraCampaign";
import { requirePageAuth } from "@/lib/auth/require-page-auth";
import { cachedLyraWorkspace, type LyraWorkspace } from "@/lib/lyra/server";

export default async function Page() {
  await requirePageAuth({ next: "/campaigns/lyra" });
  let data: LyraWorkspace | null = null;
  let error = "";
  try {
    data = await cachedLyraWorkspace();
  } catch (caught) {
    console.error("[campaigns] lyra page load failed", caught);
    error = "Lyra campaign data didn't load. Try again in a moment.";
  }
  return (
    <DashboardLayout title="Campaigns" titleInPage>
      <Suspense><LyraCampaign initial={data} initialError={error} /></Suspense>
    </DashboardLayout>
  );
}
