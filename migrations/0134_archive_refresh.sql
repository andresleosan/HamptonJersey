-- BUS-28 (BUS28_ARCHIVE_REFRESH_READY): the archived listings the dedicated Hampton Hermes reads and refreshes. Additive: three
-- tables and one index, empty until the switch is on and its clock pass runs. Nothing here changes an existing row, and
-- every row goes with its listing or its search (ON DELETE CASCADE), so no privacy purge is left holding them.
-- The listings still to read for a search: which archived listings fit which search. The door never hands out the search,
-- only the listing, and each listing once however many searches queued it. The page URL and its host (lower case, no www.)
-- are kept at queue time, so the door filters by reviewed host in SQL and reads no listing text.
CREATE TABLE bus28_queue (
  applicant_id INTEGER NOT NULL REFERENCES applicants(id) ON DELETE CASCADE,
  listing_id TEXT NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  queued_at TEXT NOT NULL,
  url TEXT NOT NULL,
  host TEXT NOT NULL,
  PRIMARY KEY (applicant_id, listing_id)
) WITHOUT ROWID;
-- The door's lookup: the oldest queued listings, and whether one was handed out.
CREATE INDEX bus28_queue_listing ON bus28_queue (listing_id);
-- The searches already crossed with the archive: each is crossed once, even when no listing fitted (listings = 0). A crossing that
-- failed is recorded with listings = -1 and tried again after 24 hours.
CREATE TABLE bus28_applicants (
  applicant_id INTEGER PRIMARY KEY REFERENCES applicants(id) ON DELETE CASCADE,
  queued_at TEXT NOT NULL,
  listings INTEGER NOT NULL
);
-- The last page check of a listing: its URL, what the page said, when, and the moment Hermes reactivated it (the listing's
-- own updated_at then, so a later edit by a person shows as a different one and Hermes never archives over it). photos_served_at
-- is when the door last handed the listing out only for its photos, so that group is served once every 20 hours.
CREATE TABLE bus28_checks (
  listing_id TEXT PRIMARY KEY REFERENCES listings(id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('listed', 'let', 'sold', 'withdrawn', 'gone', 'unreadable')),
  checked_at TEXT NOT NULL,
  reactivated_at TEXT,
  photos_served_at TEXT
);
