-- A configurable seller onboarding questionnaire. Each step holds an array of field definitions in `fields`.

CREATE TABLE IF NOT EXISTS onboarding_steps (
  stepid serial PRIMARY KEY,
  title varchar(120) NOT NULL,
  fields jsonb NOT NULL DEFAULT '[]',
  required boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true,
  createdat timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS onboarding_steps_order_idx ON onboarding_steps (sort_order);

CREATE TABLE IF NOT EXISTS seller_application_answers (
  seller_id integer PRIMARY KEY REFERENCES sellers(seller_id) ON DELETE CASCADE,
  answers jsonb NOT NULL DEFAULT '{}',
  updatedat timestamptz NOT NULL DEFAULT now()
);
