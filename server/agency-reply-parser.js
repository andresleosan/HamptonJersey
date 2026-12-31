// Draft hints for a person's review only. The caller verifies the sender,
// thread, headers and completeness. No writes, network, model or free text out.
const quote = /^(?:>|\||(?:from|de|von|sent|subject|to):|[-_ ]*(?:original message|forwarded message|mensaje original)|begin forwarded message:|.*(?:wrote|escribió|a écrit|schrieb)\s*:)/i;
const signature = /^(?:--|_{3,}|(?:kind |warm |best )?regards|best(?: wishes)?|(?:many )?thanks|thank you|cheers|yours (?:sincerely|faithfully))[,!. ]*$|^(?:(?:kind |warm |best )?regards|yours (?:sincerely|faithfully)), [a-z'-]+(?: [a-z'-]+){0,3}$|^sent from (?:my |outlook)/i;
const automatic = /\b(?:auto(?:matic|mated)?[ -]?(?:repl\w*|response|message|email|acknowledg\w*)|out of (?:the )?office|away from (?:my|the) (?:desk|office)|on (?:annual )?leave|(?:do not|don't) reply|received your (?:message|e-?mail|enquiry)|unsubscribe|newsletter|view in (?:your )?browser)\b/i;
const instruction = /\b(?:ignore|disregard|override|forget|system prompt|previous instructions|assistant|system:|developer:|(?:return|respond|output|print) (?:only |in )?json|mark .{0,45} as (?:available|approved))/i;
const greeting = /^(?:(?:hi|hello|dear)(?: [a-z-]+){0,3}|(?:many thanks|thanks|thank you) for (?:your (?:e-?mail|message|enquiry)|getting in touch))[,!. ]*$/i;

// Allow only whole clauses. A question, a future date and "I am available"
// aren't current availability. Permission must name the private audience.
const property = "(?:(?:(?:this|the|your|that) )?(?:property|flat|house|apartment|listing|home|unit)|it|this)";
const present = `(?:(?:${property} )?(?:is |remains ))?`;
const purpose = "(?: to rent| to buy| for rent| for sale| to let)?";
const available = new RegExp(`^${present}(?:(?:currently|still) )?(?:available${purpose}(?: now| immediately| (?:from )?today)?|on the market)$`);
const unavailable = new RegExp(`^(?:no,? )?(?:${present}(?:(?:not|no longer) (?:available|on the market)${purpose}(?: anymore)?|unavailable)`
  + `|(?:${property} )?(?:is |has (?:already )?been )?(?:already )?(?:let(?: agreed)?|rented|sold|sale agreed|under offer|withdrawn|off the market))$`);

const photos = "(?:(?:the|these|our|its|any) )?(?:(?:listing|property) )?(?:photos|photographs|images|pictures)";
const recipient = "(?:with|to) (?:(?:a|the|your) )?(?:prospective|potential) (?:tenant|buyer|purchaser|renter)s?";
const privately = "(?:privately|in private)";
const share = "(?:share|send|forward|show)";
const privateScope = `(?:${privately} ${recipient}|${recipient} ${privately})`;
const authorise = "(?:(?:you|hampton estates) (?:may|can|are (?:welcome|permitted|allowed) to|have (?:our |my )?permission to)"
  + "|(?:we|i) (?:give|grant) (?:(?:you|hampton estates) )?permission to|permission is granted to|(?:we are|i am) happy for (?:you|hampton estates) to|(?:please )?feel free to)";
const grant = new RegExp(`^(?:${authorise} (?:${privately} ${share} ${photos} ${recipient}|${share} ${photos} ${privateScope})`
  + `|${photos} (?:may|can) be shared ${privateScope})(?: only)?$`);
const forbid = "(?:(?:you|hampton estates) (?:may not|cannot|can not|can't|must not|mustn't|do not have permission to)"
  + "|do not|don't|no permission to|permission is not granted to|(?:we|i) (?:cannot|can't|do not|don't) (?:give|grant) (?:you )?permission to)";
const refuse = new RegExp(`^(?:no,? )?(?:please )?(?:${forbid} (?:privately )?${share} ${photos}(?: privately)?(?: ${recipient})?`
  + `|no (?:photo sharing|sharing of ${photos})|${photos} (?:cannot|can't|must not|may not) be shared)$`);

function evaluate(id, blocks) {
  const stock = new Set(), rights = new Set();
  let uncertain;
  for (const block of blocks) {
    const text = block.toLowerCase().replace(/\bit's\b/g, "it is").replace(/\bisn't\b/g, "is not")
      .replace(/\band that you /g, "and you ")
      .replace(/\n(?=(?:you |i |we |hampton estates |please |(?:the )?(?:photos|photographs|images)\b))/g, ". ").replace(/\n/g, " ");
    for (const raw of text.split(/[.!;]+|(?<=\?)\s+|,?\s+(?:and|but|however)\s+|,\s+(?=you |please |we |i |photos |photographs )/)) {
      const line = raw.trim().replace(/^(?:yes,? |(?:we|i) (?:can )?confirm (?:that )?)/, "");
      if (!line || greeting.test(line)) continue;
      if (available.test(line)) stock.add("yes");
      else if (unavailable.test(line)) stock.add("no");
      else if (grant.test(line)) rights.add("yes");
      else if (refuse.test(line)) rights.add("no");
      else if (!/^(?:(?:please )?(?:do not|don't) (?:publish|advertise) them|not publicly)$/.test(line)) {
        // A separate qualifier can withdraw an apparent permission. Preserve
        // unrelated evidence for display, but never mark it as combinable.
        const aboutPhotos = /\b(?:photos?|photographs?|pictures?|images?|publish|advertise|permission|sharing|share)\b/.test(line);
        if (!aboutPhotos || /\b(?:available|unavailable|let|sold|rent|market)\b/.test(line)) stock.add("unknown");
        if (aboutPhotos || !/\b(?:property|flat|house|listing|available|unavailable|let|sold|rent|market)\b/.test(line)) rights.add("unknown");
        if (/\b(?:if|unless|subject to|pending|approval|after|provided)\b/.test(line)) uncertain = "conditional";
        else if (/\b(?:will|tomorrow|next|available from)\b/.test(line)) uncertain ??= "future";
        else uncertain ??= "unclear";
      }
    }
  }
  const result = set => set.size === 1 ? [...set][0] : "unknown";
  const availability = result(stock), photoAnswer = result(rights);
  const conflict = [stock, rights].some(set => set.has("yes") && set.has("no"));
  const reason = !blocks.length ? "unmatched" : conflict ? "conflict"
    : availability === "no" || photoAnswer === "no" ? "negative" : uncertain
    || (availability === "yes" && photoAnswer === "yes" ? "explicit"
      : availability === "yes" || photoAnswer === "yes" ? "partial" : "unclear");
  return { id, availability, photos: photoAnswer, reason };
}

// A blank line or the next exact reference ends a multi-home block. Look up
// complete URLs as received, before case folding. Never fish IDs out of URLs.
function splitReplies(lines, homes) {
  const blocks = new Map(homes.map(h => [h.id, []])), unbound = [];
  const one = homes.length === 1 ? homes[0].id : null;
  let current = one, block = [];
  function flush() {
    if (block.length) (blocks.get(current) || unbound).push(block.join("\n"));
    block = [];
  }
  for (let line of lines) {
    if (!line) {
      flush();
      current = one;
      continue;
    }
    if (greeting.test(line)) continue;
    line = line.replace(/https?:\/\/[^\s<>]+/gi, url => {
      const address = url.replace(/[.,:;)]$/, "");
      const matches = homes.filter(h => h.url === address);
      return matches.length === 1 ? matches[0].id : "HE-UNKNOWN";
    });
    if (/HE-/i.test(line)) {
      flush();
      const ref = /^(?:(?:our |your )?ref(?:erence)?[:. ]+)?(HE-[A-Z]\d{3,})(?=$|[\s:.,–—])[\s:.,–—-]*/i.exec(line);
      if (!ref || !blocks.has(ref[1])) return null;
      current = ref[1];
      if (!blocks.get(current).length) blocks.get(current).push(""); // named but not answered yet
      line = line.slice(ref[0].length);
      if (/HE-/i.test(line)) return null;
    }
    if (line) block.push(line);
  }
  flush();
  return { blocks, unbound };
}

export function assessAgencyReply(text, homes) {
  const skip = reason => homes.map(({id}) => ({id, availability: "unknown", photos: "unknown", reason}));
  if (typeof text !== "string" || text.length > 50000 || !text.trim()) return skip("unsupported");
  const lines = [];
  for (const raw of text.split(/\r\n?|\n/)) {
    const line = raw.trim().replace(/\s+/g, " ").replace(/[’‘]/g, "'");
    if (quote.test(line)) {
      if (/wrote\s*:/i.test(line) && /^on (?:mon|tue|wed|thu|fri|sat|sun|\d)/i.test(lines.at(-1))) lines.pop(); // wrapped Gmail attribution
      break;
    }
    if (signature.test(line)) break;
    lines.push(line);
  }
  const body = lines.join(" ");
  if (automatic.test(body)) return skip("automatic");
  if (instruction.test(body)) return skip("unsafe");
  if (/<\/?(?:html|div|blockquote|p|br|body|script)\b|[\u200b-\u200f\u202a-\u202e\u2066-\u2069]/i.test(body)) return skip("unsupported");
  const split = splitReplies(lines, homes);
  if (!split || ![...split.blocks.values()].some(b => b.length)) return skip("unclear");
  // A general statement cannot grant rights. Unscoped restrictions or
  // contradictions block combining a previous answer with this message.
  const general = evaluate(null, split.unbound);
  if (!["unmatched", "partial", "explicit"].includes(general.reason)) return skip("unclear");
  return homes.map(({id}) => {
    const answer = evaluate(id, split.blocks.get(id));
    if (split.unbound.length) answer.reason = "unclear";
    return answer;
  });
}
