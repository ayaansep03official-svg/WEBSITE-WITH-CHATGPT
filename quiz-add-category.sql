-- Run this once in the genxultra-quizzes D1 database.
ALTER TABLE quizzes ADD COLUMN category TEXT NOT NULL DEFAULT 'Python';
