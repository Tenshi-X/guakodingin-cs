CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS app_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  role text NOT NULL DEFAULT 'agent' CHECK (role IN ('owner', 'agent')),
  failed_logins integer NOT NULL DEFAULT 0,
  locked_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions(user_id);
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS last_seen_at timestamptz;
ALTER TABLE sessions ALTER COLUMN last_seen_at SET DEFAULT now();
CREATE INDEX IF NOT EXISTS sessions_last_seen_idx ON sessions(last_seen_at);

CREATE TABLE IF NOT EXISTS contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  platform text NOT NULL CHECK (platform IN ('whatsapp', 'instagram')),
  external_id text NOT NULL,
  name text NOT NULL,
  username text,
  phone text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (platform, external_id)
);

CREATE TABLE IF NOT EXISTS conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contact_id uuid NOT NULL UNIQUE REFERENCES contacts(id) ON DELETE CASCADE,
  assigned_to uuid REFERENCES app_users(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'pending', 'closed')),
  notes text NOT NULL DEFAULT '',
  unread_count integer NOT NULL DEFAULT 0,
  last_message_at timestamptz NOT NULL DEFAULT now(),
  last_inbound_at timestamptz,
  last_message_preview text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS conversations_last_message_idx ON conversations(last_message_at DESC);
CREATE INDEX IF NOT EXISTS conversations_assigned_idx ON conversations(assigned_to, status);

ALTER TABLE conversations ADD COLUMN IF NOT EXISTS reply_release_at timestamptz;
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS reply_send_until timestamptz;
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS last_inbound_message_id uuid;
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS pending_since timestamptz;
UPDATE conversations SET pending_since = GREATEST(last_message_at, updated_at)
  WHERE status = 'pending' AND pending_since IS NULL;
CREATE INDEX IF NOT EXISTS conversations_reply_release_idx ON conversations(reply_release_at)
  WHERE reply_release_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS conversations_pending_since_idx ON conversations(pending_since)
  WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  external_id text UNIQUE,
  direction text NOT NULL CHECK (direction IN ('inbound', 'outbound')),
  kind text NOT NULL DEFAULT 'text' CHECK (kind IN ('text', 'media', 'unsupported')),
  body text NOT NULL,
  status text NOT NULL DEFAULT 'sent' CHECK (status IN ('pending', 'sent', 'failed', 'delivered', 'read')),
  sent_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS messages_conversation_idx ON messages(conversation_id, created_at);
CREATE INDEX IF NOT EXISTS messages_created_at_idx ON messages(created_at);

CREATE TABLE IF NOT EXISTS chat_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id uuid NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  position integer NOT NULL CHECK (position >= 0),
  file_name text,
  mime_type text,
  file_data bytea CHECK (octet_length(file_data) BETWEEN 1 AND 4194304),
  expires_at timestamptz NOT NULL,
  UNIQUE (message_id, position)
);
CREATE INDEX IF NOT EXISTS chat_attachments_expiry_idx ON chat_attachments(expires_at)
  WHERE file_data IS NOT NULL;

CREATE TABLE IF NOT EXISTS team_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('template', 'note')),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  body text NOT NULL DEFAULT '' CHECK (char_length(body) <= 12000),
  file_name text,
  file_data bytea,
  revision integer NOT NULL DEFAULT 1,
  updated_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((file_name IS NULL) = (file_data IS NULL)),
  CONSTRAINT team_notes_file_data_check CHECK (octet_length(file_data) <= 10485760)
);
CREATE INDEX IF NOT EXISTS team_notes_updated_idx ON team_notes(updated_at DESC, id);
ALTER TABLE team_notes ALTER COLUMN kind SET DEFAULT 'note';
ALTER TABLE team_notes DROP CONSTRAINT IF EXISTS team_notes_file_data_check,
  ADD CONSTRAINT team_notes_file_data_check CHECK (octet_length(file_data) <= 10485760);

CREATE TABLE IF NOT EXISTS team_note_upload_parts (
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  upload_id uuid NOT NULL,
  part integer NOT NULL CHECK (part BETWEEN 0 AND 3),
  data bytea NOT NULL CHECK (octet_length(data) BETWEEN 1 AND 3145728),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, upload_id, part)
);
CREATE INDEX IF NOT EXISTS team_note_upload_parts_created_idx ON team_note_upload_parts(created_at);
