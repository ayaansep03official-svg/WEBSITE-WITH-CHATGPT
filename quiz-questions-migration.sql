-- Run this migration ONCE in the Cloudflare D1 database named genxultra-quizzes.
-- Adds multiple-choice questions under each existing quiz topic.
CREATE TABLE IF NOT EXISTS quiz_questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  quiz_id INTEGER NOT NULL,
  question_text TEXT NOT NULL CHECK (length(question_text) BETWEEN 1 AND 1000),
  option_a TEXT NOT NULL CHECK (length(option_a) BETWEEN 1 AND 300),
  option_b TEXT NOT NULL CHECK (length(option_b) BETWEEN 1 AND 300),
  option_c TEXT NOT NULL CHECK (length(option_c) BETWEEN 1 AND 300),
  option_d TEXT NOT NULL CHECK (length(option_d) BETWEEN 1 AND 300),
  sort_order INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_quiz_questions_quiz_order
ON quiz_questions(quiz_id, sort_order, id);
