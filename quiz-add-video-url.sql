-- Run this once in the Cloudflare D1 SQL Console for genxultra-quizzes.
ALTER TABLE quizzes ADD COLUMN video_url TEXT NOT NULL DEFAULT '';
