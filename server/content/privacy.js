// The privacy notice, at /privacy (until 24 December 2026 the browser drew it at /#/privacy; that address still leads here).
// Its wording and its date change together, and only with a new version of the notice: the forms send the version they
// showed (app_settings owner_enquiries.privacy_version).
// Controller details come from Hampton's current site (Luis, 2026-10-25): it publishes no legal entity or JOIC number,
// so the notice names the business and its office. Add them here if Hampton gives them.
import { PHONE, TEL, contents, crumbsNav, grid } from "./layout.js";

const entry = {
  path: "/privacy", type: "WebPage", updated: "2026-12-11",
  title: "Privacy Notice | Hampton Estates Jersey",
  description: "How Hampton Estates in St Helier, Jersey uses the personal details you give us, who else handles them, how long we keep them and the rights you have.",
  h1: "Privacy notice",
  summary: "How Hampton Estates uses personal details, how long it keeps them and how to ask about them.",
  crumbs: [["Home", "/"], ["Privacy", "/privacy"]],
};
const notice = `<p>This notice explains how Hampton Estates uses the personal details you give us, for example when you register
      your search or ask for a viewing, and the rights you have under the Data Protection (Jersey) Law 2018.</p>

    <p>Property tours and videos load only when you choose to open them. The player's provider (Matterport, YouTube or Vimeo) then receives your IP address and may use its own storage.</p>

    <h2>Who we are</h2>
    <p>Hampton Estates, 42 Bath Street, St Helier, Jersey JE2 4ST. We decide how your details are used, so we are the
      controller of your data.</p>

    <h2>What we collect</h2>
    <ul>
      <li>Your name, email address and mobile number, and how, when and in which language you prefer us to contact you.</li>
      <li>What you are looking for: renting, buying or a business transfer, areas, the kind and size of home or commercial
        property, intended use, budgets, timing, pets and anything else you tell us.</li>
      <li>Your housing status in Jersey, how many adults and children would live in the home, and the children’s ages you choose to tell us.</li>
      <li>Whether you accepted this notice and whether you asked for our news, with the date.</li>
      <li>For a viewing request: the property, the day and the time you chose.</li>
      <li>If you use the chat on our website: your name, the email or mobile number you give, your messages and our
        replies, the property you were looking at and when you last had the chat open.</li>
      <li>If you write to our Facebook page: your messages and our replies, the times, and the identifier Facebook
        gives us for your account.</li>
      <li>If you ask us to sell, let or value your property: your name, telephone number and email address, the
        property's address, whether you want to sell or let it and whether you asked for a valuation.</li>
      <li>If you ask us to email you new homes: your email address, the search you save (to rent or to buy, the highest
        price, the fewest bedrooms, parishes and types of home) and when you confirmed it.</li>
    </ul>

    <h2>Why we use it</h2>
    <ul>
      <li>To look for properties or businesses that match your search and tell you about them.</li>
      <li>To arrange viewings and keep a record of what we have discussed with you.</li>
      <li>To answer the messages you send us through the chat on our website or our Facebook page.</li>
      <li>To contact you about selling or letting your property and, if you ask for one, to arrange a valuation.</li>
      <li>To show on a property's page how many people are interested in it: a number only, from 2 people, never your
        name or details.</li>
      <li>To send you news about homes and the Jersey market, only if you ticked the box for it.</li>
      <li>To email you new homes that match a search you saved, only once you have confirmed it and until you stop it.</li>
    </ul>

    <h2>Our legal basis</h2>
    <p>We use your details to take the steps you ask us to take before you rent or buy a property or acquire a business, and because we have a
      legitimate interest in keeping an accurate record of our dealings with you and in showing, without naming anyone,
      how much interest a property has. We send you news and property alerts only with your
      consent, which you can withdraw at any time.</p>

    <h2>Who else handles it</h2>
    <p>We do not sell your details. Our website and records are hosted by Cloudflare, which also runs the anti-spam
      check on our forms. The emails our app sends and the replies to them go through Hampton Estates' Gmail account,
      provided by Google. Our systems are built and maintained for us by Optimyze. They all act
      only on our instructions. When a provider handles data outside Jersey, the law requires suitable safeguards, and
      we only use providers that give them. We pass your details to a landlord, a seller or their agent only when you
      ask us to arrange a viewing or make an offer.</p>
    <p>Matterport, YouTube and Vimeo, which play our property tours and videos, receive your IP address only when you
      open one. Each uses what it receives under its own privacy policy.</p>

    <h2>Search statistics</h2>
    <p>When anyone uses the search filters on our website, we add one to a daily total for each choice, for example
      “to rent” or “2 bedrooms”. These totals are not linked to you, your device or your other choices, and we delete
      them after 90 days.</p>

    <h2>How long we keep it</h2>
    <p>While any of your searches is active or awaiting our team's review, we keep your contact details and search record
      so we can continue helping you. After 11 months without activity on your record, our team reviews whether you still
      need the search. A viewing, offer or period without contact does not close it automatically.</p>
    <p>Once our team has marked all your searches as resolved, we keep your details for 12 months from the last activity
      on your record, including the closure, a registration, a recorded change, a viewing request, an offer or a conversation
      with us. An open offer also protects your record while it is being negotiated. Resolving a search does not delete it.</p>
    <p>Viewing requests have their own retention period: they are deleted 12 months after the day of the viewing.
      If you make an offer that leads to an agreed sale, we keep the sale
      record and your details for 5 years after it completes or falls through, as anti-money-laundering record-keeping
      rules require.</p>
    <p>A request to sell, let or value your property is deleted 12 months after its last activity: when you sent it or
      when our team last updated it.</p>

    <h2>Property alerts</h2>
    <p>If you ask us to email you new homes, we first send you an email with a link to confirm it. Until you confirm, we
      send you nothing else, and after 7 days we delete the request; the confirmation email itself is kept like our app's
      other emails (see “Email sent to the app”). Once you confirm, your email
      address is kept with your record with us, as when you register your search, and we send you at most one email a day
      for each saved search, with the new or changed homes that match it. Every alert has a link to stop them: when you use
      it, we stop straight away, delete your saved searches and keep a note that you do not want alerts. Your saved
      searches are deleted with your record, which we keep as explained in “How long we keep it”; if you only asked for
      alerts, we delete it after 12 months without activity on it. Confirming a search counts as activity; the alerts we
      send do not.</p>

    <h2>Web chat</h2>
    <p>A person from Hampton Estates reads and answers every message; the chat does not reply automatically. We use what
      you write only to answer you, in the chat or by contacting you. We delete a conversation 30 days after its last
      message. If you ask us to register your search or arrange a viewing, those details are kept as explained above.
      While the conversation is still open on your device, you can delete it yourself with “Delete chat”; at any time,
      you can ask us to delete it.</p>

    <h2>Messages on Facebook</h2>
    <p>If you write to our Facebook page, your message reaches us through Facebook (Meta). In our own systems we keep
      the text of your messages, our replies, the times and the identifier Facebook gives us for your account; we do
      not save attachments. A person from Hampton Estates reads and answers every message; our app sends no automatic
      replies. We use what you write only to answer you, on Facebook or by contacting you. If you ask us to register
      your search or arrange a viewing, those details are kept as explained above. We delete a conversation from our
      systems 30 days after its last message, and you can ask us to delete it sooner at any time. Deleting it from our
      systems does not delete it from Facebook: it stays in your Messenger and in our page's inbox there.</p>

    <h2>Email sent to the app</h2>
    <p>When you reply to an email from our app, Hampton Estates can read your reply in its staff panel. These emails
      are sent and received through Hampton Estates' Gmail account (Google), on our instructions, and a copy stays in
      that account as with any email we exchange with you. A few, such as sign-in codes and replies to our app's own
      reply address, go through Cloudflare. In our app, email content is removed after 30 days; delivery and receipt
      records are removed after 90 days. Attachments are not saved. A minimal fingerprint of a received message is kept
      for up to 90 days so deleting a message does not let a duplicate delivery restore it. If you ask us to stop sending
      to your address, we keep a fingerprint of the address to respect that preference until you ask us to remove it.
      You can contact us to ask for deletion or to change your sending preferences.</p>

    <h2>Landlords and tenants of homes we manage</h2>
    <p>If we manage a home you let or rent, we keep:</p>
    <ul>
      <li>For a landlord: your name, email address and phone number, the homes we manage for you, our service and fee,
        the repair amount you approve in advance and the approvals you give, and your monthly statements.</li>
      <li>For a tenant: the lead tenant's name, email address and phone number, the names of the other occupants, the
        tenancy's dates, rent and notice, the payments we receive and any rent owed, the deposit and its protection,
        the entry and exit inventories, inspections and the repairs reported.</li>
    </ul>
    <p>We use these details to run the tenancy: to manage the agreement, its renewals and notices, collect the rent,
      protect and settle the deposit, arrange repairs, keep the home's legal checks up to date and send the landlord a
      monthly statement of the rent collected, our fees and repair costs. Our legal basis is the contract: our
      management agreement with the landlord and the tenancy agreement. Where the law requires something, such as
      protecting the deposit with mydeposits or keeping our accounts, our legal basis is that legal obligation.</p>
    <p>We keep tenancy, payment, deposit and repair records, with the details in them, while we manage the home or the
      tenancy lasts and for 6 years after it ends. The 12-month periods above for searches do not apply to them.</p>

    <h2>Your rights</h2>
    <ul>
      <li>Access: ask for a copy of the details we hold about you.</li>
      <li>Rectification: have wrong or incomplete details corrected.</li>
      <li>Erasure: have your details deleted.</li>
      <li>Objection to marketing (Article 36): tell us to stop sending you news or property alerts at any time, and we stop
        straight away.</li>
      <li>Withdrawing consent: this does not affect what we did with your consent before.</li>
    </ul>
    <p>You can also complain to the Jersey Office of the Information Commissioner at
      <a href="https://jerseyoic.org" target="_blank" rel="noopener noreferrer">jerseyoic.org</a>.</p>

    <h2>In your browser</h2>
    <p>While you fill in Register your search, your answers about the home you want are kept in that browser tab, so a
      reload does not lose them. Your name, contact details and housing status are not. They are cleared when you send
      the form or close the tab. If you start a chat, this browser keeps a random key, not your details, so you can come
      back to the conversation for 7 days. “End chat” removes it.</p>

    <h2>Contact us</h2>
    <p>To ask about your data or use any of these rights, email <a href="mailto:francopropertiesjersey@gmail.com">francopropertiesjersey@gmail.com</a>, write to us at the address
      above or call <a class="num" href="${TEL}">${PHONE}</a>.</p>`;
// Its headings, as links beside it: the notice itself is not touched.
const parts = [...notice.matchAll(/<h2>(.+?)<\/h2>/g)].map(([, name]) => [name.toLowerCase().replace(/\W+/g, "-"), name]);
export const privacy = { ...entry, html: `<div class="sea">${crumbsNav(entry.crumbs)}
<header class="page-head"><h1>${entry.h1}</h1>
<p class="byline"><span>Last updated <time datetime="2026-12-11">11 December 2026</time>.</span></p></header></div>
${grid(contents(parts), parts.reduce((html, [id, name]) => html.replace(`<h2>${name}</h2>`, `<h2 id="${id}">${name}</h2>`), notice), "copy legal-page")}` };
