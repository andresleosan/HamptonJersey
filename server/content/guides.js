// The guides. Every figure and rule was read again in its official source on the date in `updated`. When a rule changes
// on a known date, both dates are given. Before editing: the rent cap has no fixed figure here because it follows RPI.
import { page, longDate, table, steps, list, link, src, OWNERS, REGISTER, FOR_SALE, TO_RENT } from "./layout.js";

const updated = "2026-12-24";
// A guide also says when it first came out, after the date of its last check; `published` never changes.
const guide = entry => { const p = page(entry), end = "</p>\n</header>";
  return { ...p, html: p.html.replace(end, `<span>First published <time datetime="${p.published}">${longDate(p.published)}</time>.</span>${end}`) }; };
const notAdvice = "This guide is general information, not legal or tax advice. Rules change, so check the official page before you act.";
const crumbs = (name, path) => [["Home", "/"], ["Guides", "/guides"], [name, path]];

export const qualifications = guide({
  path: "/guides/jersey-housing-qualifications", type: "Article", published: "2026-12-23", updated,
  title: "Jersey Housing Qualifications Explained | Hampton Estates",
  description: "Entitled, Licensed, Entitled for Work Only or Standard? See which homes each status lets you rent or buy in Jersey, with links to the official rules.",
  h1: "Jersey housing qualifications: what can you rent or buy?",
  summary: "The six residential statuses in force since 14 September 2026 and which homes each one can rent or buy.",
  crumbs: crumbs("Jersey housing qualifications", "/guides/jersey-housing-qualifications"),
  lead: "Your residential status decides which homes you can rent or buy in Jersey, Channel Islands. The rules changed on 14 September 2026, and many older guides still describe the previous system. This one uses the current names.",
  sections: [
    { id: "statuses", h2: "What are Jersey's residential statuses?",
      answer: "There are six: Permanent Entitled, Entitled, Licensed, Licensed for Lease Only, Entitled for Work Only and Standard. The status is printed on your registration card and usually depends on your job or how long you have lived in Jersey. Each one sets which homes you can rent and whether you can buy.",
      body: `${table("t-status", "What each status can rent and buy in Jersey", ["Status", "How people usually get it", "Rent", "Buy"], [
        ["Permanent Entitled", "Born in Jersey, or arrived as a child, with 10 years' residence. Or 25 years without a break", "Any home", "Any home"],
        ["Entitled", "10 years' residence without a break", "Any home", "Any home"],
        ["Licensed", "A job for which the employer holds a licensed permission", "One home to live in, not social housing", "One home to live in, not first-time buyer housing"],
        ["Licensed for Lease Only", "A job for which the employer holds this permission", "One home to live in, not social housing. If Qualified, on a lease of under nine years", "One home to live in, and only jointly with a partner who is Permanent Entitled, Entitled or Licensed"],
        ["Entitled for Work Only", "5 years' residence without a break, or an eligible partner", "One Registered home to live in", "One home to live in, and only jointly with a partner who is Permanent Entitled, Entitled or Licensed"],
        ["Standard", "Newly resident, with no other status", "One Registered home to live in", "No"]])}
<p>Sources: ${src("statuses", "residential statuses")} and ${src("housing", "housing guidance")}, Government of Jersey. The table gives the usual routes. There are others, and an Entitled status granted on economic, social or hardship grounds can carry its own conditions.</p>
<p>Standard is the name that replaced Registered as a status on 14 September 2026. An older card that says Registered is still good and does not need replacing (${src("chwNews", "Government of Jersey, September 2026")}).</p>` },
    { id: "categories", h2: "What is the difference between Qualified and Registered housing?",
      answer: "They are the two categories of home in Jersey. Registered homes can be rented by a person with any residential status. Qualified homes can be rented by people with Permanent Entitled, Entitled, Licensed or Licensed for Lease Only status. About 90% of homes are Qualified and about 10% are Registered.",
      body: `<p>The category belongs to the home and the status belongs to you. Before you view, match one to the other. If a listing does not give the category, ask the agent.</p>
<p>Living with someone else changes things. If the person you live with has a status that lets them rent or buy the home, you can share it with them whatever your own status is (${src("housing", "housing guidance")}).</p>` },
    { id: "entitled-for-work", h2: "What can you rent with Entitled for Work Only status?",
      answer: "On your own, you can rent one Registered home and you must live in it as your main home. You can also rent a Qualified home jointly with an eligible partner who has Permanent Entitled, Entitled, Licensed or Licensed for Lease Only status. Standard status works the same way for renting alone.",
      body: `<p>An eligible partner means a spouse, a civil partner, or someone you have been in a similar relationship with for at least the last two years (${src("housing", "housing guidance")}).</p>
<p>Registered homes are a small part of the market, so ${link(REGISTER, "register your search")} early and say which status you have. You can also look at ${link(TO_RENT, "our homes to rent in Jersey")}.</p>` },
    { id: "who-can-buy", h2: "Who can buy property in Jersey?",
      answer: "People with Permanent Entitled or Entitled status can buy any number of homes. Someone with Licensed status can buy one, to live in. With Entitled for Work Only or Licensed for Lease Only, you can buy only jointly with a partner who holds one of those three. A person with Standard status cannot buy a home in Jersey.",
      body: `${list(["If you lose Licensed status, a home you bought with it has to be sold or transferred to someone whose status allows it.", "Licensed status does not let you buy a home restricted to first-time buyers.", "Anyone can buy the shares in a share transfer property, but the rules on who can live in it still apply.", "A company needs the Minister's permission to buy or rent a home."])}
<p>Source: ${src("housing", "housing guidance")}. For the steps and the tax, read ${link("/guides/buying-property-in-jersey", "how buying a home in Jersey works")}, or see ${link(FOR_SALE, "houses for sale in Jersey")}.</p>` },
    { id: "card", h2: "How do you get a registration card?",
      answer: "You get it from the Customer Hub in Union Street, St Helier, once you have given evidence of your residence in Jersey. The card is proof of your status. You need one when you move to the island, move house or start a job. Get the card before you sign any housing contract.",
      body: `<p>Your first card is free if you are Permanent Entitled, Entitled or Entitled for Work Only. There is a charge for a first card with Licensed, Licensed for Lease Only or Standard status. An expired card does not mean you have lost your status, but you will have to confirm it before you get a new one.</p>
<p>Sources: ${src("individuals", "guidance for individuals")} and ${src("arrange", "arranging accommodation")}, Government of Jersey.</p>` },
    { id: "change", h2: "How can your status change?",
      answer: "Time is the usual reason. Five years of unbroken residence can lead to Entitled for Work Only, ten years to Entitled and 25 years to Permanent Entitled. A new job or a new partner can change it as well. Long absences count against you, so keep a record of when you leave and return.",
      body: `<p>Up to 10 weeks away in any 12 months does not interrupt your residence. Entitled status is lost after more than five years of broken residence in total, and Entitled for Work Only after more than 12 months (${src("individuals", "guidance for individuals")}).</p>
<p>The 25-year route used to take 30 years. It changed in September 2026 (${src("chwNews", "Government of Jersey")}).</p>` },
  ],
  sources: ["statuses", "housing", "chwNews", "individuals", "arrange"], note: notAdvice,
  aside: [TO_RENT, "See homes to rent"],
  band: { h2: "Tell us your status and what you need", text: "Register your search and our team will be in touch.",
    links: [[REGISTER, "Register your search"], ["/contact", "Contact the office"]] },
});

export const buying = guide({
  path: "/guides/buying-property-in-jersey", type: "Article", published: "2026-12-23", updated,
  title: "Buying Property in Jersey: Steps and Costs | Hampton Estates",
  description: "How buying a home in Jersey works: who can buy, freehold and share transfer, stamp duty, lawyers and the Royal Court on a Friday. A plain guide.",
  h1: "Buying property in Jersey: the steps and the costs",
  summary: "Who can buy a home in Jersey, the steps from offer to keys, and the 2026 stamp duty bands with worked examples.",
  crumbs: crumbs("Buying property in Jersey", "/guides/buying-property-in-jersey"),
  lead: "Buying a home in Jersey, Channel Islands, differs from buying in England in three ways: your residential status matters, the island sets its own stamp duty, and freehold sales are completed in the Royal Court.",
  sections: [
    { id: "who", h2: "Who can buy a home in Jersey?",
      answer: "People with Permanent Entitled or Entitled status can buy any home. Licensed status allows one, to live in. With Entitled for Work Only or Licensed for Lease Only, you can buy only jointly with a partner who holds one of those three. A person with Standard status, which most newcomers have, cannot buy.",
      body: `<p>Source: ${src("housing", "Government of Jersey housing guidance")}. ${link("/guides/jersey-housing-qualifications", "Check your housing status")} before you make an offer. Anyone can buy the shares in a share transfer property, but the rules on who can live in it still apply. Only a Jersey mortgage can be used to buy property in the island (${src("mortgages", "Government of Jersey")}).</p>` },
    { id: "steps", h2: "What are the steps from offer to keys?",
      answer: "Get your finance agreed and choose a Jersey lawyer, then make an offer through the agent. Once it is accepted, your lawyer checks the title and runs the searches while you arrange a survey. The purchase completes when the contract is passed before the Royal Court, or when share transfer papers are signed.",
      body: `${steps(["Check that your residential status lets you buy.", "Speak to a lender that offers Jersey mortgages.", "Appoint a Jersey lawyer and agree the fee at the start.", "View homes and make an offer through the agent.", "Arrange a survey. Your lawyer checks the title and orders the searches.", "Agree the contract and have the stamp duty ready to pay.", "Pass the contract before the Royal Court and collect the keys."])}
<p>Either side can still withdraw after an offer is accepted, because nothing binds them until completion unless they have signed a pre-sale agreement. That agreement is optional and may set out what happens if someone pulls out (${src("consultation", "Government of Jersey, October 2026")}). Expect the whole process to take weeks or months, depending on finance, chains and searches.</p>
${table("t-search", "Common search fees, December 2026", ["Search", "Fee", "Time"], [["Planning", "£189.95", "10 working days"], ["Drainage, standard", "£103.15", "10 working days"], ["Drainage, express", "£137.52", "3 working days"], ["Environmental Health", "£92.61", "10 working days"]], [1])}
<p>Source: ${src("searches", "property searches")}, Government of Jersey. Fees may change in January.</p>` },
    { id: "tenure", h2: "What is the difference between freehold, flying freehold and share transfer?",
      answer: "With freehold you own the building and its land. With flying freehold you own a unit inside a larger building, usually a flat, plus rights and duties over the shared parts. With share transfer you buy shares in the company that owns the building, and those shares give you the right to live there.",
      body: `${table("t-tenure", "Three ways to own a home in Jersey", ["Form", "What you own", "How it completes", "Tax"], [["Freehold", "The land and the building", "Royal Court", "Stamp duty"], ["Flying freehold", "A unit in a larger building, with shared parts", "Royal Court", "Stamp duty"], ["Share transfer", "Shares in the company that owns the building", "Without the Royal Court", "Land transaction tax"]])}
<p>Sources: ${src("consultation", "Government of Jersey")} and ${src("ltt", "land transaction tax")}. The two taxes use the same bands for homes.</p>` },
    { id: "stamp-duty", h2: "How much is stamp duty in Jersey?",
      answer: "On a home you will live in, stamp duty starts at 0.5% on the first £50,000 and rises in bands to 11% above £6 million. A £500,000 home costs £8,000 and a £650,000 home costs £12,500. If it will not be your main home, each band is 2 percentage points higher.",
      body: `<p>Each rate applies only to the part of the price inside its band. The tax is worked out on the price or the market value, whichever is higher.</p>
${table("t-bands", "Stamp duty and land transaction tax on homes in Jersey, 2026", ["Part of the price", "Main home", "Any other home"], [["Up to £50,000", "0.5%", "2.5%"], ["£50,000 to £300,000", "1.5%", "3.5%"], ["£300,000 to £500,000", "2%", "4%"], ["£500,000 to £700,000", "3%", "5%"], ["£700,000 to £1 million", "3.5%", "5.5%"], ["£1 million to £1.5 million", "4.5%", "6.5%"], ["£1.5 million to £2 million", "5.5%", "7.5%"], ["£2 million to £3 million", "7.5%", "9.5%"], ["£3 million to £6 million", "10%", "12%"], ["Over £6 million", "11%", "13%"]], [1, 2])}
<p>The higher rate stays at 2 points above the standard rate in 2026 and 2027. The Government says it will review the position for the next Budget (${src("budget2027", "Proposed Budget 2027 to 2030")}). Some older guides still quote the larger surcharge that applied until 2025.</p>
${table("t-examples", "Worked examples", ["Price", "Main home", "First-time buyer", "Any other home"], [["£400,000", "£6,000", "£500", "£14,000"], ["£500,000", "£8,000", "£1,500", "£18,000"], ["£650,000", "£12,500", "£8,250", "£25,500"], ["£1,000,000", "£24,500", "No relief", "£44,500"]], [1, 2, 3])}
<p>We worked these out from the bands. They leave out fixed charges, such as the £90 added to land transaction tax. Sources: ${src("stampLaw", "the stamp duty law")} and ${src("ltt", "the Government's rates page")}.</p>
<p>A mortgage usually adds 0.5% of the loan. That charge falls away on a home worth up to £600,000 that you will live in, and is reduced between £600,000 and £700,000 (${src("ltt", "rates page")}). On a share transfer, the tax is due within 28 days, and paying late adds 10% (${src("lttFacts", "fact sheet")}).</p>` },
    { id: "royal-court", h2: "Why do sales pass through the Royal Court?",
      answer: "In Jersey, a freehold or flying freehold home changes hands by a contract passed before the Royal Court, which sits for property on Friday afternoons. The contract is then kept in the Public Registry. The registry does not certify who owns what, so your lawyer checks the title and is responsible for it.",
      body: `<p>You cannot present the contract yourself. A qualified lawyer has to do it, and you can attend or appoint someone to stand in for you. You normally get a set of keys on the day, but the seller often has until around midday on the Saturday to move out.</p>
<p>Sources: ${src("registry", "Public Registry")}, ${src("chambers", "Chambers")} for the Friday sitting and ${src("mourantSale", "Mourant")} for attendance and handover.</p>` },
    { id: "first-time", h2: "What help do first-time buyers get in Jersey?",
      answer: "First-time buyers pay no stamp duty on the first £350,000 and 1% from there to £600,000. The relief shrinks between £600,000 and £700,000 and stops above that. You must live in the home, and neither you nor your spouse or civil partner can ever have owned one, in Jersey or anywhere else.",
      body: `${table("t-ftb", "Who can claim the first-time buyer rate", ["When", "Status needed"], [["Until 31 December 2026", "“Entitled” in the words of the law, unless granted on grounds of wealth, or buying jointly with a spouse or civil partner who is"], ["From 1 January 2027", "Permanent Entitled, Entitled (unless granted on economic or social grounds) or Licensed, or buying jointly with a spouse or civil partner who is"]])}
<p>The 2027 rule is in the ${src("finance2027", "Finance (2027 Budget) Law")}, which the States Assembly has adopted. The official rates page still showed the 2026 rule when we checked it, so ask your lawyer to confirm the position on the day you buy (${src("ltt", "rates page")}).</p>
<p>This relief is a separate matter from homes that are restricted to first-time buyers. Licensed status will open the tax relief in 2027, but it still does not let you buy one of those homes (${src("housing", "housing guidance")}).</p>` },
    { id: "next", h2: "Find a home",
      body: `<p>See ${link(FOR_SALE, "houses for sale in Jersey")} or ${link(REGISTER, "register your search")}. If you have a home to sell first, start with ${link("/sell", "selling your current home")}.</p>` },
  ],
  sources: ["housing", "mortgages", "consultation", "searches", "ltt", "lttFacts", "stampLaw", "budget2027", "finance2027", "registry", "chambers", "mourantSale"], note: notAdvice,
  aside: [FOR_SALE, "See homes for sale"],
  band: { h2: "Tell us what you are looking for", text: "Register your budget and the parishes you prefer, and our team will be in touch.",
    links: [[REGISTER, "Register your search"], [FOR_SALE, "See homes for sale"]] },
});

export const landlordRules = guide({
  path: "/guides/jersey-landlord-rules", type: "Article", published: "2026-12-23", updated,
  title: "Jersey Landlord Rules 2026: A Plain Guide | Hampton Estates",
  description: "What Jersey landlords need in 2026: the rented dwelling licence, the tenancy law in force since 15 April, condition reports, deposits and notice.",
  h1: "Jersey landlord rules in 2026",
  summary: "Licence, tenancy law, notice periods, rent increases and deposits for landlords in Jersey.",
  crumbs: crumbs("Jersey landlord rules", "/guides/jersey-landlord-rules"),
  lead: "If you let a home in Jersey, Channel Islands, you need a licence, and since 15 April 2026 you also need to follow an amended tenancy law. This guide covers the rules that landlords meet most often.",
  sections: [
    { id: "licence", h2: "Do you need a licence to rent out a property in Jersey?",
      answer: "Yes, in almost every case. Since 1 May 2024 each rented home has needed its own Rented Dwellings Licence, and since 1 August 2024 it has been an offence to let without one. A licence costs £61.50 and lasts two years. It stays with the property if you sell.",
      body: `<p>The scheme covers homes occupied for more than 30 days a year in return for any reward, including staff housing and lets to relatives who pay rent. You do not need this licence for a lodging house, for registered tourist accommodation, or if you live in the home and have up to two lodgers. A holiday let that is not registered as tourist accommodation does need one.</p>
<p>Tell the department within 28 days if the owner, your contact details or your agent's details change (${src("licence", "Rented Dwellings Licence")}).</p>` },
    { id: "april-2026", h2: "What changed on 15 April 2026?",
      answer: "The amended Residential Tenancy Law came into force. A first fixed term can last up to three years and then becomes periodic, which means it runs on until someone gives notice. Rent rises are limited in timing and amount. To end a periodic tenancy, a landlord needs to give a year's notice or have a reason listed in the law.",
      body: `<p>It applies to agreements signed on or after that date and to periodic tenancies that were already running. A fixed term signed earlier stays under the old law until the term ends. Rooms let separately, with a kitchen or bathroom shared with other occupiers, are not covered (${src("tenancyGuide", "official guide, December 2026")}).</p>` },
    { id: "notice", h2: "What notice must you give in Jersey?",
      answer: "A landlord can end a periodic tenancy without a reason by giving one year's notice, or three or six months for reasons such as selling the home. To end a tenancy when its first fixed term finishes, give at least three months' notice before that date. Tenants give at least one month.",
      body: `${table("t-notice", "Minimum notice to end a tenancy in Jersey", ["Who and why", "During or at the end of the first fixed term", "Periodic tenancy"], [
        ["Tenant, no reason needed", "1 month before the term ends", "1 month"],
        ["Landlord, no reason given", "3 months before the term ends", "1 year"],
        ["Landlord is selling the home or has planning permission to change its use", "Not available", "3 months, or 6 if the tenancy has lasted 5 years or more"],
        ["Landlord is renovating the home so that no one could live there", "Not available", "3 months, or 6 if the tenancy has lasted 5 years or more"],
        ["Landlord or family will live there for 6 months or more", "Not available", "3 months, or 6 if the tenancy has lasted 5 years or more"],
        ["Tenant's status does not allow them to live there", "3 months", "3 months"],
        ["Serious breach the tenant has not put right after notice", "1 month", "1 month"],
        ["Home cannot be lived in", "1 month", "1 month"],
        ["Job tied to the home has ended", "7 days", "7 days"],
        ["Illegal use or serious nuisance", "7 days", "7 days"]])}
<p>Sources: ${src("tenancyLaw", "Residential Tenancy Law, Articles 6C to 6F")} and ${src("tenancyGuide", "official guide, section 13")}. These are the common cases; the law lists a few more. The agreement must also say how either side can end the first term early, again with at least three months' notice from the landlord or one from the tenant.</p>
<p>Give notice in writing. It must say that the tenancy is to end, name the Article of the law you are using, give the last day of the tenancy and state the reason if one is needed. A paper notice must be signed and dated (Article 6B). If the tenant does not leave, you have to go to the Petty Debts Court. Changing the locks or cutting off services is not allowed.</p>` },
    { id: "rent", h2: "How can you increase the rent?",
      answer: "Rent can go up no more than once in any 12 months, with at least two months' written notice. The rise cannot be more than the latest annual increase in the Jersey Retail Prices Index published before you give notice. These limits do not apply to the rent you agree at the start of a new tenancy.",
      body: `<p>If the index has fallen, the limit is zero. In most private lets, you can go above the limit only if you have improved the home to the tenant's benefit or the rent has fallen well below the market. In both cases, the notice must say so and show how you reached the figure.</p>
<p>Look up the current figure at ${src("rpi", "Statistics Jersey")} on the day you write the notice, because it changes through the year. A tenant who disagrees has two months and two weeks from receiving the notice to apply to the Rent Tribunal (${src("tenancyGuide", "official guide")}).</p>` },
    { id: "before", h2: "What must be in place before a tenant moves in?",
      answer: "You need the licence, an electrical report, a gas inspection if there is a supply, smoke alarms and a condition report. The agreement must be in writing, and the tenant must have at least one working day to read it before signing. Check the tenant's registration card before they move in.",
      body: `${list(["An electrical report (EICR), valid for five years, with a copy for a new tenant when they move in.", "An annual gas inspection by a Gas Safe registered engineer.", "A smoke alarm on every storey, and a carbon monoxide alarm in each habitable room where fuel is burned.", "A condition report, completed at or before the start of the tenancy, with two signed copies for the tenant.", "A copy of the licence and written details of how to raise a complaint, given within 28 days of signing.", "A signed copy of the tenancy agreement for the tenant. Fees that are not in it cannot be charged."])}
<p>The Government publishes a model tenancy agreement you can use. Sources: ${src("licence", "Rented Dwellings Licence")}, ${src("tenancyGuide", "official guide")} and ${src("landlordCards", "landlords and registration cards")}. See also ${link("/guides/jersey-housing-qualifications", "who can rent Qualified or Registered housing")}.</p>` },
    { id: "deposits", h2: "How are tenancy deposits protected in Jersey?",
      answer: "A deposit for a self-contained home must be placed with MyDeposits Jersey, the only approved scheme, within 30 days of the tenant paying it. A landlord who does not do so can be fined up to £10,000. The deposit is typically one month's rent. You must also give the tenant a receipt.",
      body: `<p>At the end, either side can apply for the money. If both agree, the scheme pays out within five working days, and it has a free service for disputes. You cannot deduct anything for fair wear and tear.</p>
<p>Sources: ${src("deposits", "deposit protection")}, ${src("arrange", "arranging accommodation")} for the usual amount and ${src("tenantRights", "tenant and landlord rights")} for the receipt.</p>` },
    { id: "help", h2: "If you are letting your own property",
      body: `<p>We are ${link("/landlords", "letting agents in Jersey")} and can suggest a rent for your home with a ${link("/valuations", "free rental valuation")}.</p>` },
  ],
  sources: ["licence", "tenancyGuide", "tenancyLaw", "rpi", "landlordCards", "deposits", "arrange", "tenantRights"], note: notAdvice,
  aside: ["/landlords", "Let your property"],
  band: { h2: "Letting a home in Jersey?", text: "Send us the address and the date it will be free. We will suggest a rent, free of charge.",
    links: [[OWNERS, "Tell us about your property"], ["/landlords", "How letting works"]] },
});

const guides = [qualifications, buying, landlordRules];
const ABOUT = {
  [qualifications.path]: "Start here if you are moving to Jersey or renting for the first time. It explains the six residential statuses, the two categories of home, and what each status lets you rent or buy.",
  [buying.path]: "The steps from offer to keys, the three forms of ownership and the stamp duty bands, with worked examples. It also covers the first-time buyer changes due on 1 January 2027.",
  [landlordRules.path]: "The licence, the tenancy law in force since 15 April 2026, notice periods, rent increases and deposits. Written for owners who let one home or several.",
};
export const guidesIndex = page({
  path: "/guides", type: "CollectionPage", updated, parts: guides.map(g => [g.h1, g.path]),
  title: "Jersey Property Guides | Hampton Estates Jersey",
  description: "Plain guides to buying, renting and letting property in Jersey, Channel Islands, published by a St Helier family agency and linked to official sources.",
  h1: "Jersey property guides",
  summary: "Plain guides to buying, renting and letting in Jersey, with links to the official sources.",
  crumbs: [["Home", "/"], ["Guides", "/guides"]],
  lead: "Short guides to buying, renting and letting in Jersey, Channel Islands. Each one names its official sources and the date we checked them.",
  sections: guides.map(g => ({ id: g.path.split("/").pop(), h2: link(g.path, g.h1), toc: g.crumbs[2][0], body: `<p>${ABOUT[g.path]}</p>` })),
  aside: ["/contact", "Ask us a question"],
  band: { h2: "Thinking of selling?", text: "We have written down how a sale works in Jersey, what it costs and how long it takes.",
    links: [["/sell", "How selling works"], ["/valuations", "Free valuation"]] },
});
