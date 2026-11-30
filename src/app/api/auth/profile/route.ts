import { authErrorResponse, invalidateAuthSessionCache, requireRole } from "@/lib/auth/requireRole";
import { avatarFromUser } from "@/lib/auth/avatar";
import type { Profile } from "@/lib/auth/permissions";
import { createServiceClient } from "@/lib/supabase/server";
import { logAuditEvent } from "@/lib/audit/log-audit-event";
import { bustCache } from "@/lib/server-cache";

export const dynamic = "force-dynamic";

/** Any signed-in staff member can change their own display name (role and access stay admin-only). */
export async function PATCH(request: Request) {
  let actor;
  let user;
  try {
    ({ profile: actor, user } = await requireRole(request, "viewer"));
  } catch (error) {
    return authErrorResponse(error);
  }

  const body = await request.json().catch(() => null) as { full_name?: unknown } | null;
  const fullName = typeof body?.full_name === "string" ? body.full_name.trim() : "";
  if (!fullName) return Response.json({ error: "Enter your name." }, { status: 400 });
  if (fullName.length > 80) return Response.json({ error: "Keep your name under 80 characters." }, { status: 400 });

  try {
    const service = createServiceClient();
    const { data: profile, error } = await service
      .from("profiles")
      .update({ full_name: fullName, updated_at: new Date().toISOString() })
      .eq("id", actor.id)
      .select("id,email,full_name,role,is_active,last_sign_in_at,created_at,updated_at")
      .single<Profile>();
    if (error || !profile) throw new Error(error?.message || "Profile not found");

    await service.auth.admin.updateUserById(actor.id, {
      user_metadata: { ...(user.user_metadata ?? {}), full_name: fullName },
    }).catch(() => undefined);

    invalidateAuthSessionCache();
    bustCache("auth:users:all");
    bustCache("auth:team");
    await logAuditEvent({
      actor,
      action: "profile_name_changed",
      category: "users",
      resource: { type: "user", id: actor.id, label: fullName },
      summary: "Changed their display name",
      before: { full_name: actor.full_name },
      after: { full_name: fullName },
      request,
    });
    return Response.json({ profile: { ...profile, avatar_url: avatarFromUser(user) } });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Your name could not be saved." }, { status: 500 });
  }
}
