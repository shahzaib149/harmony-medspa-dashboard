import { authErrorResponse, requireRole } from "@/lib/auth/requireRole";
import { listStaffAvatars } from "@/lib/auth/avatar";
import { createServiceClient } from "@/lib/supabase/server";
import { withCache } from "@/lib/server-cache";

export const dynamic = "force-dynamic";

export type TeamMember = { id: string; full_name: string | null; avatar_url: string | null };

/**
 * Names and photos of active staff, for showing a face next to "Edited by …".
 * Any signed-in role may read it; it exposes no emails, roles or access details.
 */
export async function GET(request: Request) {
  try {
    await requireRole(request, "viewer");
  } catch (error) {
    return authErrorResponse(error);
  }
  try {
    const team = await withCache("auth:team", 60, async () => {
      const service = createServiceClient();
      const [{ data, error }, avatars] = await Promise.all([
        service.from("profiles").select("id,full_name,is_active"),
        listStaffAvatars(),
      ]);
      if (error) throw new Error(error.message);
      return (data ?? [])
        .filter((row) => row.is_active)
        .map((row): TeamMember => ({ id: row.id, full_name: row.full_name, avatar_url: avatars.get(row.id) ?? null }));
    });
    return Response.json({ team }, { headers: { "Cache-Control": "private, max-age=60" } });
  } catch (error) {
    return Response.json({ team: [], error: error instanceof Error ? error.message : "Team could not be loaded." }, { status: 500 });
  }
}
