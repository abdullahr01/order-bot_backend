-- The restaurant's logo (agreed 2026-12-02): shown at the top of the diner's page, and
-- in the portal and the console. The API re-makes the upload as a JPEG of at most 512 px
-- and keeps it in the `menus` bucket next to the dish photos, as
-- menus/<tenant_id>/logo-<random>.jpg, so the bucket needs no change. Null shows the
-- restaurant's initials. Only the API writes it, so no policy changes either.
alter table dinein.tenants add column logo_url text check (char_length(logo_url) <= 500);
