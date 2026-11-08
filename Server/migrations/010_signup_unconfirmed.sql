-- Sign-up no longer reveals whether an email or phone is already registered, so a new self-signup
-- cannot sign in until it has confirmed its email (otherwise "can I sign in with the password I just
-- chose?" would reveal the same thing). Existing accounts are unaffected.
ALTER TABLE users ADD COLUMN IF NOT EXISTS signup_unconfirmed boolean NOT NULL DEFAULT false;
