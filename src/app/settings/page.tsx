import DashboardLayout from "@/components/layout/DashboardLayout";
import SettingsClient from "./SettingsClient";
import { requirePageAuth } from "@/lib/auth/require-page-auth";

export default async function SettingsPage() {
  await requirePageAuth({ next: "/settings" });
  return (
    <DashboardLayout
      title="Settings"
      subtitle="Your account, how the dashboard looks, and who has access."
      titleInPage
    >
      <SettingsClient />
    </DashboardLayout>
  );
}
