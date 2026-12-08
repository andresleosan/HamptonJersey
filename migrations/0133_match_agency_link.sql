-- AGE-17 (AGE17_CLIENT_LINK_EMAIL_READY): the email that takes a client the private link of a home confirmed available is
-- tracked on its match, so the clock finds it without searching the email queue (which keeps no index for it and is purged
-- after 90 days). Additive: one column, empty for the matches already there, and one index that holds nothing until the
-- switch is on. Nothing is sent by this file.
-- The queued email (outbound.ref) the home waits in; empty again once that email has left, failed or was taken back.
ALTER TABLE matches ADD COLUMN agency_email_ref TEXT;
-- The clock's one lookup, answered by the index alone: the homes whose link email is still to settle.
CREATE INDEX matches_agency_email ON matches (agency_email_ref, applicant_id) WHERE agency_email_ref IS NOT NULL;
