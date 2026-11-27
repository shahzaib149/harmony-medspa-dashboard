import DashboardLayout from "@/components/layout/DashboardLayout";
import { getBlog } from "@/lib/airtable/blogs";
import { hasMinimumRole } from "@/lib/auth/permissions";
import { requirePageAuth } from "@/lib/auth/require-page-auth";
import BlogPreview from "../BlogPreview";

export const dynamic = "force-dynamic";

export default async function BlogPreviewPage({ params }: { params: Promise<{ recordId: string }> }) {
  const { recordId } = await params;
  const { profile } = await requirePageAuth({ next: `/blogs/${recordId}` });
  const blog = await getBlog(recordId);
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_APP_URL;

  return (
    <DashboardLayout
      title="Blogs"
      subtitle="Read the article before editing or opening it on the website."
      titleInPage
    >
      <BlogPreview
        blog={blog}
        canEdit={hasMinimumRole(profile.role, "editor")}
        canDelete={hasMinimumRole(profile.role, "admin")}
        siteUrl={siteUrl}
      />
    </DashboardLayout>
  );
}
