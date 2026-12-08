-- AGE-16 (AGE16_ACCEPT_EMAIL_READY): a home accepted for a client and published on the website is emailed to that
-- client a few minutes later. What became of each accepted home is kept on its match, so it is found without searching
-- the email queue (which keeps no index for it and is purged after 90 days). Additive: three columns, empty for the
-- matches already there, and two indexes that hold nothing until the switch is on. Nothing is sent by this file.
-- 'new' from the Accept until the app decides; then the queued email the home waits in (outbound.ref); empty again once
-- that email has left, failed or was taken back.
ALTER TABLE matches ADD COLUMN client_email_ref TEXT;
-- When Gmail accepted an email with this home.
ALTER TABLE matches ADD COLUMN client_emailed_at TEXT;
-- The address that email went to, or may have gone to, as the email queue keeps addresses (their SHA-256): this home is
-- never emailed to it again, neither by a later Accept nor by the daily alert (REG-15).
ALTER TABLE matches ADD COLUMN client_emailed_hash TEXT;
-- The clock's one lookup, answered by the index alone: the searches with a home whose email is still to settle. Empty
-- while nothing waits.
CREATE INDEX matches_client_email ON matches (client_email_ref, applicant_id) WHERE client_email_ref IS NOT NULL;
CREATE INDEX matches_client_emailed ON matches (client_emailed_hash, listing_id) WHERE client_emailed_hash IS NOT NULL;
