import { Suspense } from "react";
import DashboardLayout from "@/components/layout/DashboardLayout";
import NourishCampaign from "@/components/campaigns/NourishCampaign";
import { requirePageAuth } from "@/lib/auth/require-page-auth";
import { cachedNourishWorkspace, type NourishWorkspace } from "@/lib/nourish/server";

export default async function Page() {
  await requirePageAuth({ next: "/campaigns/nourish-move-glow" });
  let data: NourishWorkspace | null = null;
  let error = "";
  try {
    data = await cachedNourishWorkspace();
  } catch (caught) {
    console.error("[campaigns] nourish page load failed", caught);
    error = "Event data didn't load. Try again in a moment.";
  }
  return (
    <DashboardLayout title="Campaigns" titleInPage>
      <Suspense><NourishCampaign initial={data} initialError={error} /></Suspense>
    </DashboardLayout>
  );
}
