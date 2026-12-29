-- Short-lived Staff work. Original documents and full-size photos stay in the browser.
CREATE TABLE IF NOT EXISTS staff_work (
  id TEXT PRIMARY KEY, owner TEXT NOT NULL, kind TEXT NOT NULL,
  created INTEGER NOT NULL, state TEXT NOT NULL CHECK (state IN ('waiting','processing','ready','failed')),
  attempt TEXT, started INTEGER, result TEXT
);
CREATE INDEX IF NOT EXISTS staff_work_queue ON staff_work (state,created);
CREATE INDEX IF NOT EXISTS staff_work_owner ON staff_work (owner,created);
CREATE INDEX IF NOT EXISTS staff_work_age ON staff_work (created);
CREATE TABLE IF NOT EXISTS staff_work_health (id INTEGER PRIMARY KEY CHECK (id=1), seen INTEGER NOT NULL);
