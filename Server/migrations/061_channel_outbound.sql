-- Outbound replies in the social inbox.
ALTER TABLE channel_messages ADD COLUMN IF NOT EXISTS direction varchar(8) NOT NULL DEFAULT 'in';
CREATE INDEX IF NOT EXISTS channel_messages_direction_idx ON channel_messages (channel, direction, createdat DESC);
