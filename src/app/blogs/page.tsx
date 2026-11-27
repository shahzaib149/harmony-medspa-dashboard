import DashboardLayout from "@/components/layout/DashboardLayout";
import { hasMinimumRole } from "@/lib/auth/permissions";
import { requirePageAuth } from "@/lib/auth/require-page-auth";
import BlogsClient from "./BlogsClient";

export default async function BlogsPage() {
  const { profile } = await requirePageAuth({ next: "/blogs" });
  const canManage = hasMinimumRole(profile.role, "editor");
  const canDelete = hasMinimumRole(profile.role, "admin");
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_APP_URL;
  return (
    <DashboardLayout
      title="Blogs"
      subtitle="Write, review and publish every Harmony article."
      titleInPage
    >
      <BlogsClient canManage={canManage} canDelete={canDelete} siteUrl={siteUrl} />
    </DashboardLayout>
  );
}
