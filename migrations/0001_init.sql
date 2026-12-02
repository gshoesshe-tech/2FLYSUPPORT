CREATE TABLE staff (email TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('owner','staff')), department TEXT NOT NULL, key_hash TEXT NOT NULL UNIQUE, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, email TEXT NOT NULL REFERENCES staff(email), expires INTEGER NOT NULL);
CREATE TABLE tickets (id TEXT PRIMARY KEY, track_hash TEXT NOT NULL UNIQUE, fingerprint TEXT NOT NULL, customer_key TEXT NOT NULL, concern TEXT NOT NULL, department TEXT NOT NULL, order_text TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'New', priority TEXT NOT NULL DEFAULT 'Normal', assigned TEXT NOT NULL DEFAULT '', internal TEXT NOT NULL DEFAULT '', public_update TEXT NOT NULL DEFAULT 'Your concern has been received. Our team will review your order.', created INTEGER NOT NULL, updated INTEGER NOT NULL, public_updated INTEGER NOT NULL, closed INTEGER, version INTEGER NOT NULL DEFAULT 1, updated_by TEXT NOT NULL DEFAULT 'Customer', flagged INTEGER NOT NULL DEFAULT 0);
CREATE UNIQUE INDEX active_duplicate ON tickets(fingerprint,concern) WHERE status NOT IN ('Resolved','Spam');
CREATE INDEX customer_recent ON tickets(customer_key,created);
CREATE INDEX queue ON tickets(department,status,updated);
CREATE TABLE history (id INTEGER PRIMARY KEY AUTOINCREMENT, ticket_id TEXT NOT NULL REFERENCES tickets(id), version INTEGER NOT NULL, at INTEGER NOT NULL, actor TEXT NOT NULL, event TEXT NOT NULL, details TEXT NOT NULL, UNIQUE(ticket_id,version));
CREATE TABLE rate_limits (key TEXT NOT NULL, bucket INTEGER NOT NULL, hits INTEGER NOT NULL, PRIMARY KEY(key,bucket));
CREATE INDEX rates_expiry ON rate_limits(bucket);
