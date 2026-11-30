import { authErrorResponse, invalidateAuthSessionCache, requireRole } from "@/lib/auth/requireRole";
import { STAFF_PHOTO_BUCKET, avatarFromUser } from "@/lib/auth/avatar";
import { createServiceClient } from "@/lib/supabase/server";
import { logAuditEvent } from "@/lib/audit/log-audit-event";
import { bustCache } from "@/lib/server-cache";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The browser crops and shrinks the photo to a 320px square before upload; this is a safety limit.
const MAX_BYTES = 2 * 1024 * 1024;
const ALLOWED = new Set(["image/jpeg", "image/png", "image/webp"]);

/** Removes every stored photo for this user except `keep`. */
async function removeOldPhotos(userId: string, keep?: string) {
  const service = createServiceClient();
  const { data } = await service.storage.from(STAFF_PHOTO_BUCKET).list(userId, { limit: 100 });
  const stale = (data ?? []).map((file) => `${userId}/${file.name}`).filter((path) => path !== keep);
  if (stale.length) await service.storage.from(STAFF_PHOTO_BUCKET).remove(stale);
}

/** Upload or replace the signed-in user's own profile photo. */
export async function POST(request: Request) {
  let actor;
  try {
    ({ profile: actor } = await requireRole(request, "viewer"));
  } catch (error) {
    return authErrorResponse(error);
  }

  const form = await request.formData().catch(() => null);
  const file = form?.get("photo");
  if (!(file instanceof File)) return Response.json({ error: "Choose a photo to upload." }, { status: 400 });
  if (!ALLOWED.has(file.type)) return Response.json({ error: "Use a JPG, PNG or WebP photo." }, { status: 400 });
  if (file.size > MAX_BYTES) return Response.json({ error: "That photo is too large. Choose a smaller one." }, { status: 400 });

  try {
    const image = Buffer.from(await file.arrayBuffer());
    const extension = file.type === "image/png" ? "png" : file.type === "image/jpeg" ? "jpg" : "webp";

    const service = createServiceClient();
    const path = `${actor.id}/${Date.now()}.${extension}`;
    const { error: uploadError } = await service.storage
      .from(STAFF_PHOTO_BUCKET)
      .upload(path, image, { contentType: file.type, cacheControl: "31536000", upsert: false });
    if (uploadError) throw new Error(uploadError.message);

    const url = service.storage.from(STAFF_PHOTO_BUCKET).getPublicUrl(path).data.publicUrl;
    const { data: existing } = await service.auth.admin.getUserById(actor.id);
    const before = avatarFromUser(existing.user);
    const { error: metaError } = await service.auth.admin.updateUserById(actor.id, {
      user_metadata: { ...(existing.user?.user_metadata ?? {}), avatar_url: url },
    });
    if (metaError) throw new Error(metaError.message);

    await removeOldPhotos(actor.id, path).catch(() => undefined);
    invalidateAuthSessionCache();
    bustCache("auth:users:all");
    bustCache("auth:team");
    await logAuditEvent({
      actor,
      action: before ? "profile_photo_changed" : "profile_photo_added",
      category: "users",
      resource: { type: "user", id: actor.id, label: actor.full_name || actor.email },
      summary: before ? "Changed their profile photo" : "Added a profile photo",
      request,
    });
    return Response.json({ avatar_url: url });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? `The photo could not be saved: ${error.message}` : "The photo could not be saved." },
      { status: 500 },
    );
  }
}

/** Remove the signed-in user's photo; initials show instead. */
export async function DELETE(request: Request) {
  let actor;
  try {
    ({ profile: actor } = await requireRole(request, "viewer"));
  } catch (error) {
    return authErrorResponse(error);
  }
  try {
    const service = createServiceClient();
    const { data: existing } = await service.auth.admin.getUserById(actor.id);
    const metadata = { ...(existing.user?.user_metadata ?? {}) };
    delete metadata.avatar_url;
    const { error } = await service.auth.admin.updateUserById(actor.id, { user_metadata: { ...metadata, avatar_url: null } });
    if (error) throw new Error(error.message);
    await removeOldPhotos(actor.id).catch(() => undefined);
    invalidateAuthSessionCache();
    bustCache("auth:users:all");
    bustCache("auth:team");
    await logAuditEvent({
      actor,
      action: "profile_photo_removed",
      category: "users",
      resource: { type: "user", id: actor.id, label: actor.full_name || actor.email },
      summary: "Removed their profile photo",
      request,
    });
    return Response.json({ avatar_url: null });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "The photo could not be removed." }, { status: 500 });
  }
}
