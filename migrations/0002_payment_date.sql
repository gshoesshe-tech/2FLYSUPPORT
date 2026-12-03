ALTER TABLE tickets ADD COLUMN payment_date TEXT;
CREATE INDEX tickets_payment_date ON tickets(payment_date);
