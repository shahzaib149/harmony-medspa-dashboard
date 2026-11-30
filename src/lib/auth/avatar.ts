import type { User } from "@supabase/supabase-js";
import { createServiceClient } from "@/lib/supabase/server";

/**
 * Staff profile photos live in the public Supabase Storage bucket `staff-photos`.
 * The photo URL is kept on the sign-in account (auth user_metadata.avatar_url),
 * so no profiles-table column is needed.
 */
export const STAFF_PHOTO_BUCKET = "staff-photos";

export function avatarFromUser(user: Pick<User, "user_metadata"> | null | undefined): string | null {
  const value = user?.user_metadata?.avatar_url;
  return typeof value === "string" && value.startsWith("https://") ? value : null;
}

/** Photo URL for every sign-in account, keyed by user id. */
export async function listStaffAvatars(): Promise<Map<string, string>> {
  const service = createServiceClient();
  const avatars = new Map<string, string>();
  for (let page = 1; page <= 5; page += 1) {
    const { data, error } = await service.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw new Error(error.message);
    for (const user of data.users) {
      const url = avatarFromUser(user);
      if (url) avatars.set(user.id, url);
    }
    if (data.users.length < 200) break;
  }
  return avatars;
}
