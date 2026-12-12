CREATE TABLE owner_profile (
  id smallint PRIMARY KEY CHECK (id = 1),
  display_name text NOT NULL CHECK (display_name = 'Владелец календаря'),
  time_zone text NOT NULL CHECK (time_zone = 'Europe/Moscow')
);

CREATE TABLE event_types (
  id varchar(50) PRIMARY KEY,
  owner_id smallint NOT NULL REFERENCES owner_profile (id),
  title varchar(100) NOT NULL,
  description varchar(1000),
  duration_minutes smallint NOT NULL,
  created_at timestamptz NOT NULL,
  CHECK (char_length(id) BETWEEN 3 AND 50),
  CHECK (id ~ '^[a-z0-9][a-z0-9-]*[a-z0-9]$'),
  CHECK (id <> 'new'),
  CHECK (title = btrim(title) AND char_length(title) BETWEEN 1 AND 100),
  CHECK (
    description IS NULL
    OR (description = btrim(description) AND char_length(description) BETWEEN 1 AND 1000)
  ),
  CHECK (duration_minutes BETWEEN 15 AND 240 AND duration_minutes % 15 = 0)
);

CREATE INDEX event_types_created_at_id_idx ON event_types (created_at, id);
