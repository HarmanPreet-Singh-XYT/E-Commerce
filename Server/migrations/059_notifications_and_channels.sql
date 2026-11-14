-- Notification matrix, in-app notices for staff, and inbound omnichannel messages.

CREATE TABLE IF NOT EXISTS notification_settings (
  event   varchar(60) NOT NULL,
  channel varchar(20) NOT NULL CHECK (channel IN ('email','sms','in_app')),
  enabled boolean NOT NULL DEFAULT true,
  PRIMARY KEY (event, channel)
);

CREATE TABLE IF NOT EXISTS in_app_notifications (
  notificationid serial PRIMARY KEY,
  userid         integer REFERENCES users(userid) ON DELETE CASCADE,
  title          varchar(160) NOT NULL,
  body           varchar(500),
  link           varchar(255),
  read_at        timestamptz,
  createdat      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS in_app_notifications_user_idx ON in_app_notifications (userid, createdat DESC);

CREATE TABLE IF NOT EXISTS channel_messages (
  messageid   bigserial PRIMARY KEY,
  channel     varchar(20) NOT NULL CHECK (channel IN ('whatsapp','messenger','instagram','telegram')),
  external_id varchar(120),
  sender      varchar(120),
  sender_name varchar(160),
  body        text,
  handled     boolean NOT NULL DEFAULT false,
  createdat   timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS channel_messages_external_uniq ON channel_messages (channel, external_id) WHERE external_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS channel_messages_channel_idx ON channel_messages (channel, createdat DESC);
