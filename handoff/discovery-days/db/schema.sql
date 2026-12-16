-- ZMMC Discovery Day booking schema (Neon Postgres)
-- Adapt to the app's migration tooling. Requires pgcrypto for gen_random_uuid().

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- One row per Discovery Day. Locked with SELECT ... FOR UPDATE for every write that changes places.
CREATE TABLE discovery_days (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  day_date      date NOT NULL UNIQUE,
  start_time    time NOT NULL DEFAULT '10:00',
  end_time      time NOT NULL DEFAULT '15:00',
  venue         text NOT NULL DEFAULT 'Hampton Estate, Surrey',
  what3words    text NOT NULL DEFAULT '///tasteful.measures.asterisk',
  directions    text NOT NULL DEFAULT '',
  capacity      integer NOT NULL DEFAULT 15 CHECK (capacity >= 0),
  is_open       boolean NOT NULL DEFAULT true,       -- admin can close a date
  booking_cutoff_at timestamptz,                     -- optional, phase 2
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TYPE booking_status AS ENUM ('confirmed', 'waitlist', 'offered', 'cancelled');

CREATE TABLE bookings (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ref             text NOT NULL UNIQUE,                -- short human reference shown in emails, never used in links
  manage_token    text NOT NULL UNIQUE,                -- 32+ random bytes, URL safe (or store a hash)
  status          booking_status NOT NULL,
  day_id          uuid NOT NULL REFERENCES discovery_days(id), -- confirmed/offered day, or first waiting day
  offer_expires_at timestamptz,                        -- set only while status = 'offered'

  -- Step 1
  full_name       text NOT NULL,
  email           text NOT NULL,                       -- stored lower case
  phone           text NOT NULL,
  farm_name       text NOT NULL DEFAULT '',
  location        text NOT NULL,
  postcode        text NOT NULL,                       -- stored upper case
  attending       smallint NOT NULL CHECK (attending BETWEEN 1 AND 4),

  -- Step 2
  land            text NOT NULL,                       -- Under 10 acres | 10 to 50 | 50 to 200 | Over 200
  enterprise      text[] NOT NULL,                     -- Arable, Beef, Sheep, Dairy, Pigs, Poultry, Mixed, Not farming yet
  sales_routes    text[] NOT NULL,                     -- Farm shop, Butcher, Box scheme, Restaurants, Markets, Online, None yet
  site            text[] NOT NULL,                     -- Hardstanding, Mains water, Mains power, Not sure

  -- Step 3
  funding         text NOT NULL,                       -- Equipment finance | Own capital | A mix of finance and capital | Not sure yet
  heard_via       text NOT NULL,
  read_prospectus boolean NOT NULL,
  watched_webinar boolean NOT NULL,
  nda_willing     boolean NOT NULL,
  nda_sent_at     timestamptz,                         -- set when Harry marks the NDA as sent from the CSV export
  needs           text NOT NULL DEFAULT '',
  consent         boolean NOT NULL CHECK (consent),
  marketing_opt_in boolean NOT NULL DEFAULT false,

  last_waitlist_email_at timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT offer_expiry_only_when_offered
    CHECK ((status = 'offered') = (offer_expires_at IS NOT NULL))
);

-- One active booking per email: a farmer can never hold two places or two waiting entries.
CREATE UNIQUE INDEX bookings_one_active_per_email
  ON bookings (email) WHERE status <> 'cancelled';

-- Fast capacity counts: places taken = confirmed + offered on a day.
CREATE INDEX bookings_day_status ON bookings (day_id, status);
CREATE INDEX bookings_offer_expiry ON bookings (offer_expires_at) WHERE status = 'offered';

-- The days each waiting farmer is waiting for. Order on a day = joined_at (first come, first served).
-- Rows are kept (inactive) while the farmer holds an offer, so they can return to their other days
-- in their original position if they decline or the offer expires. Delete rows on accept, move or cancel.
CREATE TABLE booking_waitlist_dates (
  booking_id  uuid NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  day_id      uuid NOT NULL REFERENCES discovery_days(id),
  joined_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (booking_id, day_id)
);
CREATE INDEX waitlist_day_order ON booking_waitlist_dates (day_id, joined_at);

-- Audit trail: every status change, admin action and email sent.
CREATE TABLE booking_events (
  id          bigserial PRIMARY KEY,
  booking_id  uuid NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  actor       text NOT NULL,          -- 'farmer' | 'admin:<user id>' | 'system'
  kind        text NOT NULL,          -- booked, waitlisted, offered, accepted, declined, expired, moved, cancelled, email_sent
  detail      jsonb NOT NULL DEFAULT '{}',
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX booking_events_booking ON booking_events (booking_id, created_at);

-- Seed the 2027 dates (every other Saturday, last week of April to end of June).
INSERT INTO discovery_days (day_date) VALUES
  ('2027-04-24'), ('2027-05-08'), ('2027-05-22'), ('2027-06-05'), ('2027-06-19');

-- Next waiting farmer for a day (use inside the day-locked transaction, then lock the booking row):
--   SELECT b.id FROM booking_waitlist_dates w
--   JOIN bookings b ON b.id = w.booking_id
--   WHERE w.day_id = $1 AND b.status = 'waitlist'
--   ORDER BY w.joined_at
--   LIMIT 1
--   FOR UPDATE OF b SKIP LOCKED;
--
-- Places taken on a day:
--   SELECT count(*) FROM bookings WHERE day_id = $1 AND status IN ('confirmed','offered');
