-- Run this once on an EXISTING quiz database after ensuring
-- the quizzes table has category and video_url columns.
-- If either column is missing, run the matching ALTER TABLE statement first:
-- ALTER TABLE quizzes ADD COLUMN category TEXT NOT NULL DEFAULT 'Python';
-- ALTER TABLE quizzes ADD COLUMN video_url TEXT NOT NULL DEFAULT '';
--
-- This migration preserves existing quiz records and assigns each one a new id.

PRAGMA foreign_keys = OFF;

CREATE TABLE quizzes_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  day INTEGER NOT NULL CHECK (day BETWEEN 1 AND 365),
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 100),
  category TEXT NOT NULL DEFAULT 'Python',
  video_url TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO quizzes_new (day, title, category, video_url, created_at, updated_at)
SELECT day, title, category, video_url, created_at, updated_at
FROM quizzes;

DROP TABLE quizzes;
ALTER TABLE quizzes_new RENAME TO quizzes;
CREATE INDEX IF NOT EXISTS idx_quizzes_day_id ON quizzes(day, id);

PRAGMA foreign_keys = ON;
