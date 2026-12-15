-- AGE-19 (docs/roadmap/work/AGE-19/decisiones.md): where an accepted match stands after the team calls the agency.
-- Additive: four nullable columns on matches and a trigger. Existing rows keep NULL, which an accepted match reads as
-- "Need to contact the agency". matches.status keeps its three values; closing a match (not interested, not available)
-- rejects it, so every reader of shortlisted is unchanged. Read and written only with AGE19_MATCH_STATUS_READY.
ALTER TABLE matches ADD COLUMN call_status TEXT CHECK (call_status IS NULL OR call_status IN
  ('contact_agency', 'awaiting_viewing', 'not_interested', 'not_available', 'deal_agreed'));
-- not_interested: the reject reasons; not_available: why the house is not available (EST-15's reasons).
ALTER TABLE matches ADD COLUMN call_reason TEXT CHECK (call_reason IS NULL OR call_reason IN
  ('price', 'area', 'size', 'condition', 'other', 'sold', 'let', 'under_offer', 'withdrawn'));
ALTER TABLE matches ADD COLUMN call_changed_at TEXT;
ALTER TABLE matches ADD COLUMN call_changed_by TEXT;

-- Back to found (Undo, Review again): the match starts again from "Need to contact the agency" when accepted.
CREATE TRIGGER matches_call_reset AFTER UPDATE OF status ON matches
  WHEN NEW.status = 'found' AND OLD.status <> 'found' AND NEW.call_status IS NOT NULL
BEGIN
  UPDATE matches SET call_status = NULL, call_reason = NULL, call_changed_at = NULL, call_changed_by = NULL WHERE id = NEW.id;
END;
