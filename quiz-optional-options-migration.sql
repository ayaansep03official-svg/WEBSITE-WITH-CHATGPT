-- Run this migration ONCE after the original quiz-questions migration.
-- Makes each answer option optional while preserving existing questions and choices.
CREATE TABLE quiz_questions_optional (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  quiz_id INTEGER NOT NULL,
  question_text TEXT NOT NULL CHECK (length(question_text) BETWEEN 1 AND 1000),
  option_a TEXT CHECK (option_a IS NULL OR length(option_a) <= 300),
  option_b TEXT CHECK (option_b IS NULL OR length(option_b) <= 300),
  option_c TEXT CHECK (option_c IS NULL OR length(option_c) <= 300),
  option_d TEXT CHECK (option_d IS NULL OR length(option_d) <= 300),
  sort_order INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE CASCADE
);
INSERT INTO quiz_questions_optional
  (id, quiz_id, question_text, option_a, option_b, option_c, option_d, sort_order, created_at)
SELECT id, quiz_id, question_text,
  NULLIF(option_a, ''), NULLIF(option_b, ''), NULLIF(option_c, ''), NULLIF(option_d, ''),
  sort_order, created_at
FROM quiz_questions;
DROP TABLE quiz_questions;
ALTER TABLE quiz_questions_optional RENAME TO quiz_questions;
CREATE INDEX idx_quiz_questions_quiz_order
ON quiz_questions(quiz_id, sort_order, id);
