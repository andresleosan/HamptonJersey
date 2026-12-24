-- Visits to the public pages by where they came from, and search robots by name: one count per Jersey day, page, kind and
-- source (server/visits.js). A count only: nothing about the visitor (no IP, agent, referrer, query, cookie or identifier).
-- At most 5,000 visits and 2,000 robot reads a day are counted.
-- Additive: a new table, written only while VISIT_COUNTS_READY is on and read by scripts/visits.mjs.
CREATE TABLE visit_days (
  day TEXT NOT NULL,                        -- YYYY-MM-DD, Jersey
  kind TEXT NOT NULL CHECK (kind IN ('visit', 'robot')),
  page TEXT NOT NULL,                       -- the path of a page that exists, without its query
  source TEXT NOT NULL,                     -- a name of the fixed lists in server/visits.js
  n INTEGER NOT NULL CHECK (n > 0),
  PRIMARY KEY (day, kind, page, source)
) WITHOUT ROWID;
