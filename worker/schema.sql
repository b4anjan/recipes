-- Mohanika's Kitchen: visitor recipes.
-- Only what is shown on the recipe goes in here: no emails, no IP addresses, no accounts.
CREATE TABLE IF NOT EXISTS recipes (
  id          TEXT PRIMARY KEY,                 -- short random id, used in links: recipe.html?id=...
  status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved')),
  title       TEXT NOT NULL,
  creator     TEXT NOT NULL,                    -- the "Created by" name the visitor typed
  tags        TEXT NOT NULL DEFAULT '',         -- space-separated: course, when, diet (for the home page filters)
  data        TEXT NOT NULL,                    -- the whole recipe as JSON (same shape as the form)
  photo       TEXT,                             -- key of the photo in the R2 bucket, or NULL
  created_at  INTEGER NOT NULL,                 -- milliseconds since 1970
  approved_at INTEGER
);
CREATE INDEX IF NOT EXISTS recipes_status_time ON recipes (status, approved_at DESC, created_at DESC);
