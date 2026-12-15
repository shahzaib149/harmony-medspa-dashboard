import { Suspense } from "react";
import DashboardLayout from "@/components/layout/DashboardLayout";
import XmasBroadCampaign from "@/components/campaigns/XmasBroadCampaign";
import { requirePageAuth } from "@/lib/auth/require-page-auth";
import { cachedXmasBroadWorkspace, type XmasBroadWorkspace } from "@/lib/xmas/server";

export default async function Page() {
  await requirePageAuth({ next: "/campaigns/christmas-broad" });
  let data: XmasBroadWorkspace | null = null;
  let error = "";
  try {
    data = await cachedXmasBroadWorkspace();
  } catch (caught) {
    console.error("[campaigns] christmas-broad page load failed", caught);
    error = "Christmas broad send data didn't load. Try again in a moment.";
  }
  return (
    <DashboardLayout title="Campaigns" titleInPage>
      <Suspense><XmasBroadCampaign initial={data} initialError={error} /></Suspense>
    </DashboardLayout>
  );
}
