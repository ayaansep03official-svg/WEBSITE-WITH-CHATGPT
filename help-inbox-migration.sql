ALTER TABLE help_requests ADD COLUMN ticket_code TEXT;
ALTER TABLE help_requests ADD COLUMN access_hash TEXT;
ALTER TABLE help_requests ADD COLUMN reply TEXT;
ALTER TABLE help_requests ADD COLUMN replied_at TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_help_requests_ticket_code
ON help_requests(ticket_code);
