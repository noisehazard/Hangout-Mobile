-- 0035: event photos live under the uploader's folder; both buckets get limits.
--
-- Before this, any signed-in session (anonymous guests included) could upload
-- a file of any type and any size anywhere in `event-photos`, and `avatars`
-- had no size or type limit either.
--
-- After this:
--   * new event photos must be uploaded to `event-photos/<your user id>/...`,
--     only by a verified, non-banned account (the same people who can post a
--     hangout). Existing photos at the bucket root keep working: reads are
--     unchanged and nothing is moved.
--   * nobody can overwrite or delete an event photo through the API (there
--     were no update/delete policies before either; this keeps it that way).
--   * both buckets take JPEGs only, at most 5 MB. Both apps and the website
--     already re-encode to JPEG well under that.
--
-- Phone builds from before this change upload to the bucket root and will be
-- refused with a row-level-security error; install the new build.
--
-- Requires 0034 (and so everything before it).

do $$
begin
  if to_regprocedure('public.is_profile_banned(uuid)') is null then
    raise exception '0035 needs 0034 applied first';
  end if;
end $$;

update storage.buckets
   set file_size_limit = 5242880,
       allowed_mime_types = array['image/jpeg']
 where id in ('event-photos', 'avatars');

drop policy if exists "event-photos authenticated upload" on storage.objects;
drop policy if exists "event-photos owner upload" on storage.objects;
create policy "event-photos owner upload"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'event-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.is_verified()
    and not public.is_banned()
  );

-- Check: must return true.
--   select
--     (select file_size_limit = 5242880 and allowed_mime_types = array['image/jpeg'] from storage.buckets where id = 'event-photos')
--     and (select file_size_limit = 5242880 and allowed_mime_types = array['image/jpeg'] from storage.buckets where id = 'avatars')
--     and not exists (select 1 from pg_policies where schemaname = 'storage' and policyname = 'event-photos authenticated upload')
--     and (select with_check from pg_policies where schemaname = 'storage' and policyname = 'event-photos owner upload') like '%foldername%is_verified%'
--     as migration_0035_ok;
