-- Optional Cloudflare R2 object storage for binary media tables.
-- Keeps Postgres `data` nullable so newly uploaded media can live in R2 while
-- pre-migration rows stay readable from `data` until migrated.

ALTER TABLE mobile_listing_images ALTER COLUMN data DROP NOT NULL;
ALTER TABLE mobile_listing_images ADD COLUMN IF NOT EXISTS r2_key text;
ALTER TABLE mobile_listing_images ADD COLUMN IF NOT EXISTS byte_size integer;
ALTER TABLE mobile_listing_images DROP CONSTRAINT IF EXISTS mobile_listing_images_storage_check;
ALTER TABLE mobile_listing_images ADD CONSTRAINT mobile_listing_images_storage_check CHECK (data IS NOT NULL OR r2_key IS NOT NULL);

ALTER TABLE chat_images ALTER COLUMN data DROP NOT NULL;
ALTER TABLE chat_images ADD COLUMN IF NOT EXISTS r2_key text;
ALTER TABLE chat_images ADD COLUMN IF NOT EXISTS byte_size integer;
ALTER TABLE chat_images DROP CONSTRAINT IF EXISTS chat_images_storage_check;
ALTER TABLE chat_images ADD CONSTRAINT chat_images_storage_check CHECK (data IS NOT NULL OR r2_key IS NOT NULL);

ALTER TABLE user_avatars ALTER COLUMN data DROP NOT NULL;
ALTER TABLE user_avatars ADD COLUMN IF NOT EXISTS r2_key text;
ALTER TABLE user_avatars ADD COLUMN IF NOT EXISTS byte_size integer;
ALTER TABLE user_avatars DROP CONSTRAINT IF EXISTS user_avatars_storage_check;
ALTER TABLE user_avatars ADD CONSTRAINT user_avatars_storage_check CHECK (data IS NOT NULL OR r2_key IS NOT NULL);

ALTER TABLE ota_assets ALTER COLUMN data DROP NOT NULL;
ALTER TABLE ota_assets ADD COLUMN IF NOT EXISTS r2_key text;
ALTER TABLE ota_assets ADD COLUMN IF NOT EXISTS byte_size integer;
ALTER TABLE ota_assets DROP CONSTRAINT IF EXISTS ota_assets_storage_check;
ALTER TABLE ota_assets ADD CONSTRAINT ota_assets_storage_check CHECK (data IS NOT NULL OR r2_key IS NOT NULL);
