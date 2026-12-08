-- SAP-12: the 90-day check of an active search (server/ninety-days.js). Its state lives on the search's own row: the
-- email queue (outbound) has no index for it and is purged after 90 days, this check's own horizon.
--   ninety_notice_at     when this cycle's email was written to the queue;
--   ninety_confirmed_at  when the client last confirmed they are still searching, as a person recorded it: the 90 days
--                        count from here, or from created_at while it is NULL;
--   ninety_task_at       when this cycle's Inbox task to call the client was opened.
-- A confirmation sets the second and clears the other two. Additive only: three nullable columns and their indexes,
-- one for each branch of the clock's single query, so a tick with nothing due reads no row.
ALTER TABLE applicants ADD COLUMN ninety_notice_at TEXT;
ALTER TABLE applicants ADD COLUMN ninety_confirmed_at TEXT;
ALTER TABLE applicants ADD COLUMN ninety_task_at TEXT;
-- Each WHERE is the branch's own (lookingSql in server/ninety-days-check.js): written differently, it would not be used.
-- notice: the searches still waiting for this cycle's email, by the day their 90 days started.
CREATE INDEX applicants_ninety_due ON applicants (COALESCE(ninety_confirmed_at, created_at))
  WHERE archived_at IS NULL AND search_state = 'active' AND stage IN ('new', 'searching', 'viewing', 'offer')
    AND ninety_notice_at IS NULL AND ninety_task_at IS NULL;
-- task: those whose email went out and whose call task has not opened, by the email's date.
CREATE INDEX applicants_ninety_asked ON applicants (ninety_notice_at)
  WHERE archived_at IS NULL AND search_state = 'active' AND stage IN ('new', 'searching', 'viewing', 'offer')
    AND ninety_notice_at IS NOT NULL AND ninety_task_at IS NULL;
-- close: a search no longer checked whose call task is still marked open.
CREATE INDEX applicants_ninety_left_task ON applicants (ninety_task_at)
  WHERE ninety_task_at IS NOT NULL
    AND NOT (archived_at IS NULL AND search_state = 'active' AND stage IN ('new', 'searching', 'viewing', 'offer'));
-- take back: a search no longer checked whose email may still be queued, by the email's date.
CREATE INDEX applicants_ninety_left_asked ON applicants (ninety_notice_at)
  WHERE ninety_notice_at IS NOT NULL AND ninety_task_at IS NULL
    AND NOT (archived_at IS NULL AND search_state = 'active' AND stage IN ('new', 'searching', 'viewing', 'offer'));
