// A later email in the same conversation suspends the old decision, even
// between one Work poll and the next. e is either the proposal or its signature.
import { FRESH_DAYS, FRESH_SQL } from "./accept-agency-check.js";
import { snoozedSql } from "./notification-query.js";
import { activeSql } from "./applicants.js";

export const currentReply = `EXISTS (
    SELECT 1 FROM email_inbound i JOIN outbound sent ON sent.id=i.outbound_id
    WHERE i.id=json_extract(e.data,'$.reply') AND sent.id=json_extract(e.data,'$.source')
      AND sent.status='accepted' AND i.sender=sent.recipient AND i.reply_kind='human'
      AND i.truncated=0 AND i.html_only=0
      AND i.received_at>=strftime('%Y-%m-%dT%H:%M:%fZ','now','-${FRESH_DAYS} days')
      AND i.id=(SELECT id FROM email_inbound WHERE outbound_id=sent.id ORDER BY received_at DESC,id DESC LIMIT 1))`;
const listed = `EXISTS (SELECT 1 FROM bus28_checks b WHERE b.listing_id=json_extract(e.data,'$.listing')
      AND b.state='listed' AND b.checked_at>=strftime('%Y-%m-%dT%H:%M:%fZ','now','-1 day'))`;
export const pendingEvidence = `NOT ${snoozedSql()} AND ${currentReply} AND ${listed}`;
export const unsignedNotice = `EXISTS (
  SELECT 1 FROM matches m JOIN applicants a ON a.id=m.applicant_id JOIN listings l ON l.id=m.listing_id
    WHERE m.id=json_extract(e.data,'$.match') AND m.status='found' AND m.requirements_rank=0
      AND CAST(a.id AS TEXT)=e.entity_id AND l.id=json_extract(e.data,'$.listing')
      AND a.match_inputs_revision=json_extract(e.data,'$.inputs')
      AND COALESCE((SELECT version FROM listing_match_inputs WHERE listing_id=l.id),0)=json_extract(e.data,'$.stock')
      AND l.archived_at IS NULL AND l.matchable=1 AND a.stage IN ('new','searching','viewing')
      AND (a.move_in_date IS NULL OR a.move_in_date>=date('now'))
      AND NOT EXISTS(SELECT 1 FROM privacy_requests WHERE contact_id=a.contact_id AND state='open')
      AND NOT EXISTS(SELECT 1 FROM marketing_preferences WHERE contact_id=a.contact_id AND purpose='property_alerts' AND value='objected'))
  AND NOT EXISTS (
  SELECT 1 FROM events signed JOIN presentation_grants signed_grant
    ON signed_grant.id=json_extract(signed.data,'$.grant_id')
  WHERE signed.type='hermes.agency_proposal_signed' AND signed.entity_type='applicant'
    AND signed.entity_id=e.entity_id AND json_extract(signed.data,'$.notice')=n.id
    AND signed_grant.revoked_at IS NULL)`;
const signed = `e.type='hermes.agency_proposal_signed' AND json_extract(e.data,'$.grant_id')`;
export const agencySigned = async (env,id)=>!!await env.DB.prepare(
  `SELECT 1 FROM events e WHERE ${signed}=? LIMIT 1`).bind(Number(id)).first();

// Part of the UPDATE that activates a link. A signed selection cannot be
// repurposed by re-approving a changed snapshot through generic presentations.
export const agencyActivation = ` AND EXISTS (
  SELECT 1 FROM events e JOIN applicants a ON a.id=presentation_grants.applicant_id
    JOIN matches m ON m.id=json_extract(e.data,'$.match_id') AND m.applicant_id=a.id
    JOIN listings l ON l.id=m.listing_id AND l.id=json_extract(e.data,'$.listing_id')
    JOIN bus28_checks b ON b.listing_id=l.id
    WHERE ${signed}=presentation_grants.id AND e.entity_id=CAST(a.id AS TEXT)
      AND ${currentReply} AND ${FRESH_SQL} AND ${activeSql("a")}
      AND a.stage IN ('new','searching','viewing') AND (a.move_in_date IS NULL OR a.move_in_date>=date('now'))
      AND a.match_inputs_revision=json_extract(e.data,'$.inputs')
      AND COALESCE((SELECT version FROM listing_match_inputs WHERE listing_id=l.id),0)=json_extract(e.data,'$.stock')
      AND b.state='listed' AND b.checked_at>=strftime('%Y-%m-%dT%H:%M:%fZ','now','-1 day')
      AND NOT EXISTS(SELECT 1 FROM privacy_requests WHERE contact_id=a.contact_id AND state='open')
      AND NOT EXISTS(SELECT 1 FROM marketing_preferences WHERE contact_id=a.contact_id AND purpose='property_alerts' AND value='objected'))`;
