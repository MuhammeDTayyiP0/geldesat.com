-- Query performance indexes and drop unused heavy description trigram index.
-- Safe & idempotent on both Postgres and PGLite.

DROP INDEX IF EXISTS listings_description_trgm_idx;

CREATE INDEX IF NOT EXISTS messages_conv_unread_idx
  ON messages (conversation_id, sender_id)
  WHERE read_at IS NULL AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS notifications_user_unread_partial_idx
  ON notifications (user_id)
  WHERE read_at IS NULL;

CREATE INDEX IF NOT EXISTS reviews_seller_created_idx
  ON reviews (seller_id, created_at DESC);

CREATE INDEX IF NOT EXISTS reviews_listing_idx
  ON reviews (listing_id)
  WHERE listing_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS listings_active_lat_lng_idx
  ON listings (lat, lng)
  WHERE status = 'ACTIVE' AND lat IS NOT NULL AND lng IS NOT NULL;

CREATE INDEX IF NOT EXISTS messages_conv_image_id_idx
  ON messages (conversation_id, (meta->>'image_id'))
  WHERE kind = 'image' AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS client_errors_lower_update_idx
  ON client_errors (lower(update_id), created_at DESC)
  WHERE update_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS mobile_listing_images_created_idx
  ON mobile_listing_images (created_at);

CREATE INDEX IF NOT EXISTS ota_assets_created_idx
  ON ota_assets (created_at);

CREATE INDEX IF NOT EXISTS session_expires_at_idx
  ON "session" ("expiresAt");

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm') THEN
    EXECUTE 'CREATE INDEX IF NOT EXISTS stores_tr_fold_name_trgm_idx ON stores USING gin (tr_fold(name) gin_trgm_ops)';
  END IF;
END $$;
