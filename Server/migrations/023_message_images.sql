-- A message can carry one uploaded picture (a damaged item, a size chart, a screenshot).
ALTER TABLE conversation_messages ADD COLUMN IF NOT EXISTS image varchar(255);
