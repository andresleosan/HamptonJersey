// Enquiries to agencies only. This is a separate, explicitly authorised template.
// It never grants a match approval or an AGE-05 staff approval.
export const AGENCY_CHECK = "agency_check";
export const AGENCY_ACTOR = "hermes:agency";
export const agencyChecksOn = env => env?.HERMES_AGENCY_CHECKS_READY === "1"
  && env.HERMES_MAIL_READY === "1" && env.AGE05_SEND_READY === "1"
  && env.EST15_UNAVAILABILITY_READY === "1" && env.EST16_AVAILABILITY_READY === "1"
  && env.BUS28_ARCHIVE_REFRESH_READY === "1" && env.AGE17_CLIENT_LINK_EMAIL_READY !== "1"
  && Number.isFinite(Date.parse(env.HERMES_AGENCY_CHECKS_FROM));

// AGE-04's own directory association. Never use an address found in an advert.
export const ofProperty = (a, listing) => `(EXISTS (SELECT 1 FROM json_each(${a}.details, '$.listing_ids') j WHERE j.value = ${listing}) OR EXISTS
  (SELECT 1 FROM json_each(${a}.details, '$.source_ids') j JOIN research_sources s ON s.source_id = j.value WHERE s.property_id = ${listing}))`;

const now = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";
const oneDayAgo = "strftime('%Y-%m-%dT%H:%M:%fZ','now','-1 day')";
const fortnight = "strftime('%Y-%m-%dT%H:%M:%fZ','now','-14 days')";
const field = name => `json_extract(audit.data,'$.${name}')`;
const active = `(l.archived_at IS NULL AND l.matchable=1 AND l.use='residential'
  AND ((l.operation='rent' AND l.availability IN ('to_let','lease') AND a.operation='rent')
    OR (l.operation='sale' AND l.availability='for_sale' AND a.operation='buy'))
  AND b.state='listed' AND b.checked_at>=${oneDayAgo}
  ) AND (m.status='found' AND m.requirements_rank=0 AND m.client_email_ref IS NULL
  AND m.agency_email_ref IS NULL AND m.client_emailed_hash IS NULL
  AND NOT EXISTS(SELECT 1 FROM presentation_options opt JOIN presentation_grants g ON g.id=opt.grant_id
    WHERE opt.match_id=m.id AND g.revoked_at IS NULL)
  ) AND (a.search_state='active' AND a.archived_at IS NULL AND a.stage IN ('new','searching','viewing')
  AND (a.move_in_date IS NULL OR a.move_in_date>=date('now'))
  AND NOT EXISTS(SELECT 1 FROM privacy_requests WHERE contact_id=a.contact_id AND state='open')
  AND NOT EXISTS(SELECT 1 FROM marketing_preferences WHERE contact_id=a.contact_id AND value='objected' AND purpose='property_alerts')
  ) AND (n.category='matched' AND n.action_required=1 AND n.resolved_at IS NULL AND n.target_deleted=0
  AND NOT(n.snoozed_until IS NOT NULL AND n.snoozed_revision IS n.revision AND n.snoozed_until>${now})
  AND NOT EXISTS(SELECT 1 FROM availability_confirmations ac WHERE ac.listing_id=l.id
    AND (ac.operation IS NULL OR ac.operation=l.operation) AND (ac.status='unavailable' OR ac.confirmed_at>=${fortnight})))`;

// Recheck every source of the automatic decision at claim time. Changes that
// invalidate the snapshot require a person. The carrier sees no applicant data.
const approvedSource = `(${active})
  AND (a.match_inputs_revision=${field("inputs")} AND a.matches_revision=${field("matches")}
  AND n.revision=${field("notice_revision")} AND l.updated_at=${field("listing_at")}
  AND COALESCE((SELECT version FROM listing_match_inputs WHERE listing_id=l.id),0)=${field("stock")}
  AND m.id=${field("match_id")} AND b.checked_at>=${field("checked")}
  AND instr(outbound.text, char(10)||b.url||char(10))>0
  ) AND (ad.kind='agency' AND ad.suppressed_at IS NULL AND ad.version=${field("agency_version")}
  AND ${ofProperty("ad","l.id")}
  AND NOT EXISTS(SELECT 1 FROM advertisers alt WHERE alt.id<>ad.id AND alt.suppressed_at IS NULL AND ${ofProperty("alt","l.id")})
  AND (SELECT count(*) FROM json_each(ad.details,'$.contacts') j WHERE length(trim(json_extract(j.value,'$.email')))>0)=1
  AND EXISTS(SELECT 1 FROM json_each(ad.details,'$.contacts') j WHERE lower(trim(json_extract(j.value,'$.email')))=outbound.recipient)
  ) AND (NOT EXISTS(SELECT 1 FROM contacts x WHERE lower(trim(x.email))=outbound.recipient)
  AND NOT EXISTS(SELECT 1 FROM viewing_requests x WHERE lower(trim(x.email))=outbound.recipient)
  AND NOT EXISTS(SELECT 1 FROM admins x WHERE lower(trim(x.email))=outbound.recipient)
  AND NOT EXISTS(SELECT 1 FROM availability_confirmations ac WHERE ac.listing_id=l.id AND ac.recorded_at>outbound.created_at)
  ) AND (${field("related")} IS NULL OR EXISTS(
    SELECT 1 FROM consultations previous JOIN outbound mailed ON mailed.ref=previous.email_ref
      JOIN bus28_checks other ON other.listing_id=previous.listing_id
      JOIN listings active_home ON active_home.id=previous.listing_id
    WHERE (previous.id=${field("related")} AND previous.status='sent' AND previous.advertiser_id=ad.id
      AND mailed.recipient=outbound.recipient AND mailed.status='accepted'
      ) AND (other.state='listed' AND other.checked_at>=${oneDayAgo} AND active_home.archived_at IS NULL
      AND active_home.matchable=1 AND active_home.use='residential'
      AND ${ofProperty("ad","active_home.id")} AND active_home.operation=previous.operation AND active_home.availability IN ('to_let','lease','for_sale')
      ) AND instr(outbound.text,char(10)||other.url||char(10))>0
      AND NOT EXISTS(SELECT 1 FROM email_inbound i WHERE i.outbound_id=mailed.id)
      AND NOT EXISTS(SELECT 1 FROM availability_confirmations x WHERE x.listing_id=previous.listing_id AND x.recorded_at>=previous.sent_at)))`;

export function agencyClaim(env) {
  if(!agencyChecksOn(env))return "0";
  return `outbound.template='${AGENCY_CHECK}' AND outbound.approved_by='${AGENCY_ACTOR}'
    AND outbound.version=1 AND outbound.created_at>${oneDayAgo}
    AND (SELECT (${approvedSource}) FROM consultations c JOIN listings l ON l.id=c.listing_id
      JOIN bus28_checks b ON b.listing_id=l.id JOIN advertisers ad ON ad.id=c.advertiser_id
      JOIN events audit ON audit.entity_type='listing' AND audit.entity_id=l.id
        AND audit.type='consultation.agency_check_queued' AND audit.actor='${AGENCY_ACTOR}'
        AND ${field("consultation_id")}=c.id AND ${field("email_ref")}=outbound.ref
      JOIN consultation_matches cm ON cm.consultation_id=c.id
      JOIN matches m ON m.id=cm.match_id AND m.listing_id=l.id AND m.id=${field("match_id")}
      JOIN applicants a ON a.id=m.applicant_id
      JOIN notifications n ON n.id=${field("notice")}
      JOIN events source ON source.id=n.event_id AND source.entity_type='applicant' AND source.entity_id=CAST(a.id AS TEXT)
    WHERE c.id=CAST(outbound.entity_id AS INTEGER) AND c.email_ref=outbound.ref AND c.kind='general'
      AND c.prepared_by='${AGENCY_ACTOR}' AND c.status='queued' AND c.revision=outbound.version AND c.body=outbound.text
      AND c.operation=l.operation AND c.occupants IS NULL AND c.occupants_match_id IS NULL AND c.approved_by IS NULL
      LIMIT 1)`;
}
