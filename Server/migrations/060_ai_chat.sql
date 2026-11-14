-- Short-lived storefront AI chat context.

CREATE TABLE IF NOT EXISTS ai_chat_messages (
  chatid     bigserial PRIMARY KEY,
  session_id varchar(64) NOT NULL,
  role       varchar(12) NOT NULL CHECK (role IN ('user','assistant')),
  body       text NOT NULL,
  createdat  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_chat_messages_session_idx ON ai_chat_messages (session_id, chatid DESC);
