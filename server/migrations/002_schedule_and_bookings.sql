CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE weekly_schedule (
  owner_id smallint NOT NULL REFERENCES owner_profile (id),
  weekday smallint NOT NULL,
  start_local time NOT NULL,
  end_local time NOT NULL,
  PRIMARY KEY (owner_id, weekday),
  CHECK (weekday BETWEEN 1 AND 5),
  CHECK (start_local < end_local)
);

INSERT INTO owner_profile (id, display_name, time_zone)
VALUES (1, 'Владелец календаря', 'Europe/Moscow')
ON CONFLICT (id) DO NOTHING;

INSERT INTO weekly_schedule (owner_id, weekday, start_local, end_local)
VALUES
  (1, 1, '10:00', '18:00'),
  (1, 2, '10:00', '18:00'),
  (1, 3, '10:00', '18:00'),
  (1, 4, '10:00', '18:00'),
  (1, 5, '10:00', '18:00');

ALTER TABLE event_types
  ADD CONSTRAINT event_types_id_owner_key UNIQUE (id, owner_id);

CREATE TABLE bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id smallint NOT NULL REFERENCES owner_profile (id),
  event_type_id varchar(50) NOT NULL,
  start_at timestamptz NOT NULL,
  end_at timestamptz NOT NULL,
  guest_name varchar(100) NOT NULL,
  guest_email varchar(254) NOT NULL,
  guest_comment varchar(1000),
  created_at timestamptz NOT NULL,
  period tstzrange GENERATED ALWAYS AS (tstzrange(start_at, end_at, '[)')) STORED,
  CHECK (start_at < end_at),
  CHECK (guest_name = btrim(guest_name) AND char_length(guest_name) BETWEEN 1 AND 100),
  CHECK (guest_email = btrim(guest_email) AND char_length(guest_email) BETWEEN 1 AND 254),
  CHECK (
    guest_comment IS NULL
    OR (guest_comment = btrim(guest_comment) AND char_length(guest_comment) BETWEEN 1 AND 1000)
  ),
  FOREIGN KEY (event_type_id, owner_id) REFERENCES event_types (id, owner_id),
  CONSTRAINT bookings_no_overlap EXCLUDE USING gist (owner_id WITH =, period WITH &&)
);

CREATE INDEX bookings_owner_start_at_idx ON bookings (owner_id, start_at);
