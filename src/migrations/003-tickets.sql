CREATE TABLE tickets (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id),
  participant_id TEXT REFERENCES users(id),
  buyer_email TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  price_cents INTEGER NOT NULL CHECK (price_cents > 0),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'confirmed', 'declined', 'cancelled', 'refunded')),
  checked_in INTEGER NOT NULL DEFAULT 0 CHECK (checked_in IN (0, 1)),
  created_at INTEGER NOT NULL,
  gateway_due_at INTEGER,
  gateway_approved INTEGER CHECK (gateway_approved IN (0, 1))
) STRICT;

CREATE INDEX tickets_event ON tickets(event_id, status);
CREATE INDEX tickets_participant ON tickets(participant_id, created_at, id);
CREATE INDEX tickets_due ON tickets(gateway_due_at) WHERE status = 'pending';
