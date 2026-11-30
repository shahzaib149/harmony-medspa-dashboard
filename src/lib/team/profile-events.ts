import type { Profile } from "@/lib/auth/permissions";

/** Fired after someone changes their own name or photo, so open views update without a reload. */
export const PROFILE_UPDATED_EVENT = "harmony:profile-updated";

export function announceProfileUpdate(patch: Partial<Profile>) {
  window.dispatchEvent(new CustomEvent<Partial<Profile>>(PROFILE_UPDATED_EVENT, { detail: patch }));
}
