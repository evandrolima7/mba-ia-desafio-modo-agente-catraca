CREATE TABLE events (
  id TEXT PRIMARY KEY,
  organizer_id TEXT NOT NULL REFERENCES users(id),
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  starts_at TEXT NOT NULL,
  location TEXT NOT NULL CHECK (length(trim(location)) > 0),
  capacity INTEGER NOT NULL CHECK (capacity >= 1),
  price_cents INTEGER NOT NULL CHECK (price_cents > 0),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'cancelled')),
  occupied_seats INTEGER NOT NULL DEFAULT 0 CHECK (occupied_seats BETWEEN 0 AND capacity)
) STRICT;

CREATE INDEX events_organizer ON events(organizer_id, starts_at, id);