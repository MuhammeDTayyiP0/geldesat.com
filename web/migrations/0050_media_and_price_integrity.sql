-- Historical prices had no unit. Retain those for export, never guess a currency.
ALTER TABLE listings ADD COLUMN IF NOT EXISTS price_series integer NOT NULL DEFAULT 0;
ALTER TABLE price_history ADD COLUMN IF NOT EXISTS currency text;
ALTER TABLE price_history ADD COLUMN IF NOT EXISTS price_series integer;

CREATE OR REPLACE FUNCTION start_price_series() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.currency IS DISTINCT FROM NEW.currency THEN
    NEW.price_series := OLD.price_series + 1;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS listing_price_series ON listings;
CREATE TRIGGER listing_price_series BEFORE UPDATE OF currency ON listings
FOR EACH ROW EXECUTE FUNCTION start_price_series();

CREATE OR REPLACE FUNCTION stamp_price_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  SELECT currency, price_series INTO NEW.currency, NEW.price_series FROM listings WHERE id = NEW.listing_id;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS price_history_series ON price_history;
CREATE TRIGGER price_history_series BEFORE INSERT ON price_history
FOR EACH ROW EXECUTE FUNCTION stamp_price_history();

CREATE OR REPLACE VIEW current_price_history AS
  SELECT h.* FROM price_history h JOIN listings l ON l.id=h.listing_id
  WHERE l.currency=h.currency AND l.price_series=h.price_series;
INSERT INTO price_history (listing_id,price)
  SELECT l.id,l.price FROM listings l
  WHERE NOT EXISTS (SELECT 1 FROM current_price_history h WHERE h.listing_id=l.id);

-- Queue inside the same transaction, including cascades. Rollbacks undo queue writes.
CREATE TABLE IF NOT EXISTS media_cleanup (
  object_key text PRIMARY KEY,
  due_at timestamptz NOT NULL DEFAULT now(),
  attempts integer NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS media_cleanup_due ON media_cleanup (due_at);
CREATE OR REPLACE FUNCTION queue_old_media() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.r2_key IS NOT NULL AND (TG_OP='DELETE' OR NEW.r2_key IS DISTINCT FROM OLD.r2_key) THEN
    INSERT INTO media_cleanup(object_key) VALUES (OLD.r2_key)
    ON CONFLICT(object_key) DO UPDATE SET due_at=now(), attempts=0;
  END IF;
  RETURN NULL;
END $$;
DO $$
DECLARE tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['ota_assets','user_avatars','mobile_listing_images','chat_images'] LOOP
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON %I(r2_key) WHERE r2_key IS NOT NULL', tbl||'_r2_idx',tbl);
    EXECUTE format('DROP TRIGGER IF EXISTS old_media ON %I',tbl);
    EXECUTE format('CREATE TRIGGER old_media AFTER DELETE OR UPDATE OF r2_key ON %I FOR EACH ROW EXECUTE FUNCTION queue_old_media()',tbl);
  END LOOP;
END $$;

-- An upload is staged before the network request. Its successful commit
-- cancels cleanup. Failed or interrupted uploads are retried by the worker.
CREATE OR REPLACE FUNCTION keep_attached_media() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM media_cleanup WHERE object_key=NEW.r2_key;
  RETURN NULL;
END $$;
DO $$
DECLARE tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['ota_assets','user_avatars','mobile_listing_images','chat_images'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS attached_media ON %I',tbl);
    EXECUTE format('CREATE TRIGGER attached_media AFTER INSERT OR UPDATE OF r2_key ON %I FOR EACH ROW WHEN (NEW.r2_key IS NOT NULL) EXECUTE FUNCTION keep_attached_media()',tbl);
  END LOOP;
END $$;

CREATE INDEX IF NOT EXISTS messages_changes_idx
  ON messages (conversation_id, (greatest(created_at,updated_at)), id);

-- Large fan-outs resume after a crash. Claiming a row and inserting the bell
-- notification commit together, so retries never duplicate completed batches.
CREATE TABLE IF NOT EXISTS pending_notifications (
  id bigserial PRIMARY KEY,
  batch_id text NOT NULL,
  user_id text NOT NULL REFERENCES profiles(user_id) ON DELETE CASCADE,
  kind text NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  link text NOT NULL
);
CREATE INDEX IF NOT EXISTS pending_notifications_batch ON pending_notifications(batch_id,id);
CREATE INDEX IF NOT EXISTS pending_notifications_owner ON pending_notifications(user_id);
CREATE INDEX IF NOT EXISTS notifications_page_idx ON notifications(user_id,created_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS listings_owner_page_idx ON listings(user_id,created_at DESC,id DESC);

-- A renewed approval may clear approved_at temporarily. Preserve prior publication
-- without rewriting legacy rows that may predate the current listing constraints.
ALTER TABLE listings ADD COLUMN IF NOT EXISTS previously_live boolean NOT NULL DEFAULT false;
CREATE OR REPLACE FUNCTION remember_publication() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.previously_live := OLD.previously_live OR OLD.approved_at IS NOT NULL OR OLD.status='ACTIVE';
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS remember_publication ON listings;
CREATE TRIGGER remember_publication BEFORE UPDATE OF status,approved_at ON listings
FOR EACH ROW EXECUTE FUNCTION remember_publication();
