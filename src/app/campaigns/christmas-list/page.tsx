import { Suspense } from "react";
import DashboardLayout from "@/components/layout/DashboardLayout";
import XmasListCampaign from "@/components/campaigns/XmasListCampaign";
import { requirePageAuth } from "@/lib/auth/require-page-auth";
import { cachedXmasListWorkspace, type XmasListWorkspace } from "@/lib/xmas/server";

export default async function Page() {
  await requirePageAuth({ next: "/campaigns/christmas-list" });
  let data: XmasListWorkspace | null = null;
  let error = "";
  try {
    data = await cachedXmasListWorkspace();
  } catch (caught) {
    console.error("[campaigns] christmas-list page load failed", caught);
    error = "Christmas list data didn't load. Try again in a moment.";
  }
  return (
    <DashboardLayout title="Campaigns" titleInPage>
      <Suspense><XmasListCampaign initial={data} initialError={error} /></Suspense>
    </DashboardLayout>
  );
}
