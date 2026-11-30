-- 005_staff_photos_bucket.sql (applied 2026-11-27 through the Storage API with the service-role key)
--
-- Staff profile photos. Photos are stored in a public bucket and the URL is kept
-- on the sign-in account (auth.users.raw_user_meta_data ->> 'avatar_url'), so the
-- profiles table is unchanged. Uploads and removals go through
-- /api/auth/profile/photo (service role); nobody writes to the bucket from the browser.
--
-- Equivalent SQL, safe to re-run:
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('staff-photos', 'staff-photos', true, 5242880, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
