// The guides. Every figure and rule was read again in its official source on the date in `updated`. When a rule changes
// on a known date, both dates are given. Before editing: the rent cap has no fixed figure here because it follows RPI.
import { page, byline, phrases, closing, crumbsNav, inOneMinute, table, percent, bar, mark, steps, list, link, src, withToday, homesNow, offered, showing, OWNERS_LET, REGISTER, FOR_SALE, TO_RENT } from "./layout.js";
import { dutyCalculator, dutyPrice } from "../../site/duty.js";
import pages from "../../site/pages.js";

const updated = "2026-12-24";
// Each guide's address, name and what it is for, and the figure people come for with what it means: said here once, for the list
// of guides and for the end of the other two.
const GUIDES = {
  status: ["/guides/jersey-housing-qualifications", "Jersey housing qualifications: what can you rent or buy?",
    "For newcomers and first-time tenants: the six residential statuses, the two categories of home, and what each status lets you rent or buy.",
    "10&nbsp;years", "in Jersey without a break, and you can usually buy any home."],
  buying: ["/guides/buying-property-in-jersey", "Buying property in Jersey: the steps and the costs",
    "For buyers: the steps from checking your status to collecting the keys, a stamp duty calculator, and the first-time buyer changes due on 1 January 2027.",
    "£8,000", "of stamp duty on a £500,000 home to live in."],
  landlords: ["/guides/jersey-landlord-rules", "Jersey landlord rules in 2026",
    "For owners who let one home or several: the licence, the tenancy law in force since 15 April 2026, notice, rent increases and deposits.",
    "£61.50", "for the licence each rented home needs. It lasts two years."],
};
// `published` never changes. name: the short one, for the breadcrumbs. first: what people come for, in the first screen, under
// the title and before the words that explain it.
const guide = ({ key, name, first, lead, ...entry }) => { const [path, h1] = GUIDES[key], crumbs = [["Home", "/"], ["Guides", "/guides"], [name, path]];
  return page({ ...entry, path, h1, type: "Article", updated, signed: "top", note: notAdvice, crumbs, chapters: true,
    opening: `<div class="sea">${crumbsNav(crumbs)}
<header class="page-head answers"><h1>${phrases(h1)}</h1>
<div class="first">${first}</div>
<div class="words"><p class="lead">${lead}</p>${byline(updated, "Sources checked")}</div></header></div>`,
    more: Object.values(GUIDES).filter(g => g[0] !== path).map(g => g.slice(0, 3)) }); };
// A table of words to compare: on a phone its columns stay side by side, under the name of each row (site/content.css).
// What the two guides for buyers say to someone who moves here with means. The words of the official pages, and no figure: the sources differ.
const WITH_MEANS = `<p>Moving to Jersey with substantial means? You can apply to the Government for Entitled status, which it may grant if your application offers a social or economic benefit and serves the interests of the island community. Status granted this way always carries conditions that limit which homes you can buy. Read its page on ${src("highValue", "high value residency")}, and speak to a Jersey lawyer before you make an offer.</p>`;
// An answer that is a figure, large, with what it means beside it.
const figureRow = (figure, text) => `<div class="minute"><p><b class="num">${figure}</b> <span>${text}</span></p></div>`;
// Where a home of ours goes, so that no guide runs for a screen and a half without a photo or a colour.
const HOME = "<!--home-->", HOME_2 = "<!--home-2-->", homeHere = mark => ({ h2: "", full: mark });
// The third of the list first: /sell shows the first two.
const homeForSale = i => PUB => { const homes = homesNow(PUB, "sale"); return showing("selling", [...homes.slice(2), ...homes.slice(0, 2)].slice(i, i + 1)); };
const pairs = table => `<div class="pairs">${table}</div>`;
const notAdvice = "This guide is general information, not legal or tax advice. Rules change, so check the official page before you act.";

export const qualifications = withToday(guide({
  key: "status", name: "Jersey housing qualifications", published: "2026-12-23",
  title: "Jersey Housing Qualifications Explained | Hampton Estates",
  description: "Entitled, Licensed, Entitled for Work Only or Standard? See which homes each status lets you rent or buy in Jersey, with links to the official rules.",
  summary: "The six residential statuses in force since 14 September 2026 and which homes each one can rent or buy.",
  lead: "Your residential status decides which homes you can rent or buy in Jersey. The rules changed on 14 September 2026, and many older guides still describe the previous system.",
  first: `<div class="at-a-glance">${table("t-glance", "What your status lets you do", ["Status", "Rent", "Buy"], [
    ["Permanent Entitled", mark("yes", "Any home"), mark("yes", "Any home")],
    ["Entitled", mark("yes", "Any home"), mark("yes", "Any home")],
    ["Licensed", mark("part", "One home"), mark("part", "One home")],
    ["Licensed for Lease Only", mark("part", "One home"), mark("part", "One, with a partner")],
    ["Entitled for Work Only", mark("part", "One Registered home"), mark("part", "One, with a partner")],
    ["Standard", mark("part", "One Registered home"), mark("no", "No")]])}
<p>${link("#statuses", "The conditions of each status")}</p></div>`,
  sections: [
    inOneMinute([["categories", "9 in 10", "homes are Qualified, and four of the six statuses can rent them. Any status can rent the rest."],
      ["who-can-buy", "10 years", "in Jersey without a break, and you can usually buy any home."],
      ["change", "25 years", "without a break brings a status you keep even if you move away."]]),
    { id: "statuses", h2: "What are Jersey's residential statuses?", toc: "The statuses",
      answer: "There are six: Permanent Entitled, Entitled, Licensed, Licensed for Lease Only, Entitled for Work Only and Standard. The status is printed on your registration card and usually depends on your job or how long you have lived in Jersey. Each one sets which homes you can rent and whether you can buy.",
      body: `${pairs(table("t-status", "What each status can rent and buy in Jersey", ["Status", "Rent", "Buy", "How people usually get it"], [
        ["Permanent Entitled", mark("yes", "Any home"), mark("yes", "Any home"), "Born in Jersey, or arrived as a child, with 10 years' residence. Or 25 years without a break"],
        ["Entitled", mark("yes", "Any home"), mark("yes", "Any home"), "10 years' residence without a break"],
        ["Licensed", mark("part", "One home to live in, not social housing"), mark("part", "One home to live in, not first-time buyer housing"), "A job for which the employer holds a licensed permission"],
        ["Licensed for Lease Only", mark("part", "One home to live in, not social housing. If Qualified, on a lease of under nine years"), mark("part", "One home to live in, and only jointly with a partner who is Permanent Entitled, Entitled or Licensed"), "A job for which the employer holds this permission"],
        ["Entitled for Work Only", mark("part", "One Registered home to live in"), mark("part", "One home to live in, and only jointly with a partner who is Permanent Entitled, Entitled or Licensed"), "5 years' residence without a break, or an eligible partner"],
        ["Standard", mark("part", "One Registered home to live in"), mark("no", "No"), "Newly resident, with no other status"]]))}
<p>These are the usual routes (${src("statuses", "residential statuses")} and ${src("housing", "housing guidance")}). Entitled status granted on economic or social grounds always carries conditions, and on hardship grounds it may.</p>
<p>Standard replaced Registered as the name of a status on 14 September 2026. An older card that says Registered is still good (${src("chwNews", "announcement of the change")}).</p>` },
    { id: "change", h2: "How can your status change?", toc: "Changing status",
      answer: "Time is the usual reason. Five years of unbroken residence can lead to Entitled for Work Only, ten years to Entitled and 25 years to Permanent Entitled. A new job or a new partner can change it as well. Long absences count against you, so keep a record of when you leave and return.",
      body: `<ol class="ladder">${[[5, "Entitled for Work Only"], [10, "Entitled"], [25, "Permanent Entitled"]].map(([years, name], i, all) =>
        `<li style="--w:${years - (all[i - 1]?.[0] ?? 0)};--n:${years}"><b class="num">${years} years</b> <span>${name}</span></li>`).join("")}</ol>
<p>Up to 10 weeks away in any 12 months does not interrupt your residence. Entitled for Work Only is lost after more than 12 months of broken residence in total, and Entitled after more than five years. Permanent Entitled is for good (${src("individuals", "guidance for individuals")}).</p>` },
    { id: "categories", h2: "What is the difference between Qualified and Registered housing?", toc: "Qualified or Registered", say: "The category belongs to the home and the status to you.",
      answer: "They are the two categories of home in Jersey. Registered homes can be rented by a person with any residential status. Qualified homes can be rented by people with Permanent Entitled, Entitled, Licensed or Licensed for Lease Only status. About 90% of homes are Qualified and about 10% are Registered.",
      body: `<p>You will also hear Registered homes called “non-qualified”, as in the official ${src("housingNeeds", "housing needs survey")}.</p>
<p>Match the two before you view. You can always share a home with someone whose status lets them rent or buy it (${src("housing", "housing guidance")}).</p>` },
    { id: "entitled-for-work", h2: "What can you rent with Entitled for Work Only status?", toc: "Entitled for Work Only",
      answer: "On your own, you can rent one Registered home and you must live in it as your main home. You can also rent a Qualified home jointly with an eligible partner who has Permanent Entitled, Entitled, Licensed or Licensed for Lease Only status. Standard status works the same way for renting alone.",
      body: `<p>An eligible partner is a spouse, a civil partner, or someone you have been in a similar relationship with for at least two years (${src("housing", "housing guidance")}).</p>` },
    { id: "who-can-buy", h2: "Who can buy property in Jersey?", toc: "Who can buy",
      answer: "People with Permanent Entitled or Entitled status can buy any number of homes. Someone with Licensed status can buy one, to live in. With Entitled for Work Only or Licensed for Lease Only, you can buy only jointly with a partner who holds one of those three. Standard status, which most newcomers have, does not let you buy.",
      body: `${WITH_MEANS}
<p><b>How long do you have to live in Jersey before you can buy a house?</b></p>
${figureRow("10 years", "without a break, which brings Entitled status. You can buy sooner with a job that carries Licensed status, or jointly with a partner who can buy.")}
<p><b>Can you buy a holiday home in Jersey?</b> Yes, with Permanent Entitled or Entitled status, at the ${link("/guides/buying-property-in-jersey#stamp-duty", "higher rate of stamp duty")}. A Licensed buyer cannot, because the one home they buy must be their main home. A couple buying jointly cannot either, if one of them has Entitled for Work Only or Licensed for Lease Only status.</p>
${list(["If you lose Licensed status, a home you bought with it has to be sold or transferred to someone whose status allows it.", "Anyone can buy the shares in a share transfer property, but the rules on who can live in it still apply.", "A company needs the Minister's permission to buy or rent a home."])}
<p>Source: ${src("housing", "housing guidance")}.</p>` },
    homeHere(HOME),
    { id: "card", h2: "How do you get a registration card?", toc: "The card",
      answer: "You get it from the Customer Hub in Union Street, St&nbsp;Helier, once you have given evidence of your residence in Jersey. The card is proof of your status. You need one when you move to the island, move house or start a job. Get the card before you sign any housing contract.",
      body: `<p>Your first card is free if you are Permanent Entitled, Entitled or Entitled for Work Only; with the other three there is a charge. An expired card does not mean you have lost your status, but you will have to confirm it before you get a new one (${src("individuals", "guidance for individuals")} and ${src("arrange", "arranging accommodation")}).</p>` },
  ],
  sources: ["statuses", "housing", "housingNeeds", "chwNews", "individuals", "highValue", "arrange"],
  aside: [REGISTER, "Register your search"],
  band: { h2: "Tell us your status and what you need.", text: `Register your search and we will look for it. Or start with our ${link(TO_RENT, "homes to rent")} or our ${link(FOR_SALE, "homes for sale")}.`,
    links: [[REGISTER, "Register your search"]] },
}), [HOME, homeForSale(2)]);

const friday = `<section class="friday low sea" id="royal-court" aria-labelledby="rc-h"><div class="split"><div class="side"><p class="friday-word flush" style="${pages.fitLine("Friday")}" aria-hidden="true">Friday</p>
<h2 class="heading" id="rc-h">Why do sales pass through the Royal Court?</h2></div>
<div class="body prose"><p class="lead">In Jersey, a freehold or flying freehold home changes hands by a contract passed before the Royal Court, which sits for property on Friday afternoons. The contract is then kept in the Public Registry. The registry does not certify who owns what, so your lawyer checks the title and is responsible for it.</p>
<p>You cannot present the contract yourself: a qualified lawyer has to do it (${src("registry", "Public Registry")}). You can attend, or appoint someone to stand in for you. You normally get a set of keys on the day, but the seller often has until around midday on the Saturday to move out (${src("mourantSale", "Mourant")}). The Friday sitting is described by ${src("chambers", "Chambers")}.</p></div></div></section>`;
const buyingGuide = withToday(guide({
  key: "buying", name: "Buying property in Jersey", published: "2026-12-23",
  title: "Buying Property in Jersey: Steps and Costs | Hampton Estates",
  description: "How buying a home in Jersey works: who can buy, the steps, freehold and share transfer, a stamp duty calculator and the Royal Court on a Friday.",
  summary: "Who can buy a home in Jersey, the steps from checking your status to collecting the keys, and the 2026 stamp duty bands with worked examples.",
  lead: "Buying a home in Jersey differs from buying in England in three ways: your residential status matters, the island sets its own stamp duty, and freehold sales are completed in the Royal Court.",
  first: dutyCalculator(pages),
  sections: [
    inOneMinute([["steps", "7 steps", "from checking your status to collecting the keys."],
      ["tenure", "3 ways", "to own a home: freehold, flying freehold and share transfer."],
      ["stamp-duty", "£1,500", "of stamp duty on a £500,000 home for a first-time buyer who qualifies. £8,000 for others who will live in it, £18,000 if it is not your main home."],
      ["royal-court", "Friday", "is the day freehold and flying freehold homes change hands, before the Royal Court. Share transfers do not go through it."]]),
    { id: "who", h2: "Who can buy a home in Jersey?", toc: "Who can buy",
      answer: "Anyone with Permanent Entitled or Entitled status can. Licensed status lets you buy one home, to live in. With Entitled for Work Only or Licensed for Lease Only you need to buy jointly with a partner who holds one of those three. Standard status, which most newcomers have, does not let you buy.",
      body: `${WITH_MEANS}
<p><b>Only a Jersey mortgage can be used to buy property in the island</b> (${src("mortgages", "accommodation restrictions")}).</p>
<p>Anyone can buy the shares in a share transfer property, but the rules on who can live in it still apply (${src("housing", "housing guidance")}).</p>
<p>If you are not sure where you stand, ${link("/guides/jersey-housing-qualifications", "check your residential status")} before you make an offer.</p>` },
    homeHere(HOME),
    { id: "steps", h2: "What are the steps to buying a home in Jersey?", toc: "The steps",
      answer: "There are seven. Unless you sign a pre-sale agreement, nothing binds you or the seller until the last one: either side can still withdraw after an offer is accepted. Expect weeks or months in all, depending on finance, chains and searches. A share transfer follows the same steps, except that the papers are signed without the Royal Court.",
      body: `${steps(["Check that your residential status lets you buy.", "Speak to a lender that offers Jersey mortgages.", "Appoint a Jersey lawyer and agree the fee at the start.", "View homes and make an offer through the agent.", "Arrange a survey. Your lawyer checks the title and orders the searches.", "Agree the contract and have the stamp duty ready to pay.", "Pass the contract before the Royal Court and collect the keys."])}
<p>A pre-sale agreement is optional and may set out what happens if someone pulls out (${src("consultation", "consultation paper, October 2026")}).</p>
${table("t-search", "Common search fees, December 2026", ["Search", "Fee", "Working days"], [["Planning", "£189.95", "10"], ["Drainage, standard", "£103.15", "10"], ["Drainage, express", "£137.52", "3"], ["Environmental Health", "£92.61", "10"]], [1, 2])}
<p>Source: ${src("searches", "property searches")}, Government of Jersey. Fees may change in January.</p>` },
    homeHere(HOME_2),
    { id: "tenure", h2: "What is the difference between freehold, flying freehold and share transfer?", toc: "Ways to own",
      answer: "With freehold you own the building and its land. With flying freehold you own a unit inside a larger building, usually a flat, plus rights and duties over the shared parts. With share transfer you buy shares in the company that owns the building, and those shares give you the right to live there.",
      body: `${pairs(table("t-tenure", "How each one completes in Jersey", ["Form", "Where", "Tax"], [["Freehold", "Royal Court", "Stamp duty"], ["Flying freehold", "Royal Court", "Stamp duty"], ["Share transfer", "Outside the Royal Court", "Land transaction tax"]]))}
<p>Sources: ${src("consultation", "consultation paper, October 2026")} and ${src("ltt", "land transaction tax rates")}. The two taxes use the same bands for homes.</p>` },
    { id: "stamp-duty", h2: "How much is stamp duty in Jersey?", toc: "Stamp duty",
      answer: "On a home you will live in, stamp duty starts at 0.5% on the first £50,000 and rises in bands to 11% above £6&nbsp;million. That is £8,000 on a £500,000 home and £12,500 on a £650,000 home. If it will not be your main home, each band is 2 percentage points higher.",
      body: `${table("t-bands", "Stamp duty and land transaction tax on homes in Jersey, 2026", ["Part of the price", "Main home", "Any other home"], [["Up to £50,000", 0.5], ["£50,000 to £300,000", 1.5], ["£300,000 to £500,000", 2], ["£500,000 to £700,000", 3], ["£700,000 to £1&nbsp;million", 3.5], ["£1&nbsp;million to £1.5&nbsp;million", 4.5], ["£1.5&nbsp;million to £2&nbsp;million", 5.5], ["£2&nbsp;million to £3&nbsp;million", 7.5], ["£3&nbsp;million to £6&nbsp;million", 10], ["Over £6&nbsp;million", 11]].map(([part, rate]) => [part, ...[rate, rate + 2].map(n => bar(n, 13, percent(n)))]), [1, 2])}
<p>${link("#calculator", "Work out yours in the stamp duty calculator")}</p>
<p>Each rate applies only to the part of the price inside its band. The tax is worked out on the price or the market value, whichever is higher.</p>
<p>The higher rate stays at 2 points above the standard rate in 2026 and 2027. The Government says it will review the position for the next Budget (${src("budget2027", "Proposed Budget 2027 to 2030")}). Some older guides still quote the larger surcharge that applied until 2025.</p>
${table("t-examples", "Worked examples", ["Price", "Main home", "First home", "Any other home"], [["£400,000", "£6,000", "£500", "£14,000"], ["£500,000", "£8,000", "£1,500", "£18,000"], ["£650,000", "£12,500", "£8,250", "£25,500"], ["£1,000,000", "£24,500", '<span class="none">No relief</span>', "£44,500"]], [1, 2, 3])}
<p>Above £700,000 a first-time buyer pays the main home rate. We worked these out from the bands in ${src("stampLaw", "the stamp duty law")} and ${src("ltt", "the Government's rates page")}. They leave out fixed charges, such as the £90 added to land transaction tax.</p>
<p>A mortgage usually adds 0.5% of the loan. That charge falls away on a home worth up to £600,000 that you will live in, and is reduced between £600,000 and £700,000 (${src("ltt", "rates page")}). On a share transfer, the tax is due within 28 days, and paying late adds 10% (${src("lttFacts", "land transaction tax fact sheet")}).</p>` },
    { id: "royal-court", h2: "Why do sales pass through the Royal Court?", toc: "Royal Court", full: friday },
    { id: "first-time", h2: "What help do first-time buyers get in Jersey?", toc: "First-time buyers",
      figures: [["£1,500", "of stamp duty on a £500,000 home, instead of £8,000, for a first-time buyer who qualifies"]],
      answer: "First-time buyers pay no stamp duty on the first £350,000 and 1% from there to £600,000. The relief shrinks between £600,000 and £700,000 and stops above that. You must live in the home, and neither you nor your spouse or civil partner can ever have owned one, in Jersey or anywhere else.",
      body: `${table("t-ftb", "Who can claim the first-time buyer rate", ["When", "Status needed"], [["Until 31 December 2026", "“Entitled” in the words of the law, unless granted on grounds of wealth, or buying jointly with a spouse or civil partner who has that status"], ["From 1 January 2027", "Permanent Entitled, Entitled (unless granted on economic or social grounds) or Licensed, or buying jointly with a spouse or civil partner who has one of them"]])}
<p>The 2027 rule is in the ${src("finance2027", "Finance (2027 Budget) Law")}, which the States Assembly has adopted. The official ${src("ltt", "rates page")} still showed the 2026 rule when we checked it, so ask your lawyer to confirm the position on the day you buy.</p>
<p>This relief is a separate matter from homes that are restricted to first-time buyers. Licensed status will open the tax relief in 2027, but it still does not let you buy one of those homes (${src("housing", "housing guidance")}).</p>` },
  ],
  sources: ["housing", "highValue", "mortgages", "consultation", "searches", "ltt", "lttFacts", "stampLaw", "budget2027", "finance2027", "registry", "chambers", "mourantSale"],
  aside: [FOR_SALE, "Homes for sale"],
  band: { id: "next", h2: "What are you hoping to find?", text: `Tell us your budget and the parishes you prefer, and we will look for it. Or start with our ${link(FOR_SALE, "homes for sale")}.`,
    links: [[`${REGISTER}#sale`, "Register your search"]] },
}), [HOME, homeForSale(0)], [HOME_2, homeForSale(1)]);
// The calculator opens on the price in the address, ?price=: a listing's, or the one typed in the list of guides.
export const buying = { ...buyingGuide, today: (PUB, url) => { const price = dutyPrice(url.searchParams.get("price")), html = buyingGuide.today(PUB);
  return price ? html.replace(dutyCalculator(pages), () => dutyCalculator(pages, price)) : html; } };

export const landlordRules = withToday(guide({
  key: "landlords", name: "Jersey landlord rules", published: "2026-12-23",
  title: "Jersey Landlord Rules 2026: A Plain Guide | Hampton Estates",
  description: "What Jersey landlords need in 2026: the rented dwelling licence, the tenancy law in force since 15 April, condition reports, deposits and notice.",
  summary: "Licence, tenancy law, notice periods, rent increases and deposits for landlords in Jersey.",
  lead: "If you let a home in Jersey, you need a licence, and since 15 April 2026 you also need to follow an amended tenancy law.",
  first: `<section id="in-one-minute" aria-label="In one minute">${inOneMinute([["licence", "£61.50", "for the licence each rented home needs. It lasts two years."],
      ["notice", "1 year", "of notice to end a periodic tenancy without a reason. Three or six months if you are selling."],
      ["rent", "2 months", "of written notice for a rent increase, once in any 12 months."],
      ["deposits", "30 days", "to place the deposit with MyDeposits Jersey."]]).body}</section>`,
  sections: [
    { id: "licence", h2: "Do you need a licence to rent out a property in Jersey?", toc: "The licence",
      answer: "Yes, in almost every case. Since 1 May 2024 each rented home has needed its own Rented Dwellings Licence, and since 1 August 2024 it has been an offence to let without one. A licence costs £61.50 and lasts two years. It stays with the property if you sell.",
      body: `<p>The scheme covers homes occupied for more than 30 days a year in return for any reward, including staff housing and lets to relatives who pay rent. You do not need this licence for a lodging house, for registered tourist accommodation, or if you live in the home and have up to two lodgers. A holiday let that is not registered as tourist accommodation does need one. Tell the department within 28 days if the owner, your contact details or your agent's details change (${src("licence", "Rented Dwellings Licence")}).</p>` },
    { id: "april-2026", h2: "What changed on 15 April 2026?", toc: "The 2026 law",
      figures: [["3 years", "at most, for a first fixed term agreed since that day"]],
      answer: "The amended Residential Tenancy Law came into force. A first fixed term has a limit and then becomes periodic, which means it runs on until someone gives notice. Rent rises are limited in timing and amount. To end a periodic tenancy, a landlord needs to give a year's notice or have a reason listed in the law.",
      body: `<p>It applies to agreements signed on or after that date and to periodic tenancies that were already running. Rooms let separately, with a kitchen or bathroom shared with other occupiers, are not covered.</p>
<p><b>Can you extend a fixed term?</b> A new one, yes, if you both agree before it ends and the total is no more than three years. One signed before 15 April 2026 cannot be renewed or varied. It stays under the old law until it ends. After that you sign a new agreement, or it becomes periodic if the tenant stays and you go on accepting the rent (${src("tenancyGuide", "official guide, December 2026")}).</p>` },
    { id: "notice", h2: "What notice must you give in Jersey?", toc: "Notice", say: "The notice must be in writing.",
      answer: "A landlord can end a periodic tenancy without a reason by giving one year's notice, or three or six months for reasons such as selling the home. To end a tenancy when its first fixed term finishes, give at least three months' notice before that date. Tenants give at least one month.",
      body: `${pairs(table("t-notice", "Minimum notice to end a tenancy in Jersey", ["Who and why", "First fixed term", "Periodic tenancy"], [
        ["Tenant, no reason needed", "1 month before the term ends", "1 month"],
        ["Landlord, no reason given", "3 months before the term ends", "1 year"],
        ["Landlord is selling the home, has planning permission to change its use, is renovating it and no one could reasonably live there during the work, or needs it for themselves or family for 6 months or more", "Not available", "3 months, or 6 if the tenancy has lasted 5 years or more"],
        ["Tenant's status does not allow them to live there", "3 months", "3 months"],
        ["Serious breach the tenant has not put right after notice", "1 month", "1 month"],
        ["Home cannot be lived in", "1 month", "1 month"],
        ["Job tied to the home has ended", "7 days", "7 days"],
        ["Illegal use or serious nuisance", "7 days", "7 days"]]))}
<p>These are the common cases; the law lists a few more (${src("tenancyLaw", "Residential Tenancy Law, Articles 6C to 6F")} and ${src("tenancyGuide", "official guide, section 13")}). The agreement must also say how either side can end the first term early, again with at least three months' notice from the landlord or one from the tenant.</p>
<p>The notice must be in writing, say that the tenancy is to end, name the Article of the law you are using, give the last day of the tenancy and state the reason if one is needed. A paper notice must be signed and dated (Article 6B). If the tenant does not leave, you have to go to the Petty Debts Court. Changing the locks or cutting off services is not allowed.</p>` },
    { id: "rent", h2: "How can you increase the rent?", toc: "Rent increases",
      answer: "Rent can go up no more than once in any 12 months, and only after at least two months' written notice. The rise cannot be more than the latest annual increase in the Jersey Retail Prices Index published before you give notice. These limits do not apply to the rent you agree at the start of a new tenancy.",
      body: `<p>If the index has fallen, the limit is zero. In most private lets, you can go above the limit only if you have improved the home to the tenant's benefit or the rent has fallen well below the market. The notice must then say so and show how you reached the figure.</p>
<p>The index changes through the year, so look it up at ${src("rpi", "Statistics Jersey")} on the day you write the notice. A tenant who disagrees has two months and two weeks from receiving it to apply to the Rent Tribunal (${src("tenancyGuide", "official guide")}).</p>` },
    homeHere(HOME),
    { id: "before", h2: "What must be in place before a tenant moves in?", toc: "Before move-in",
      answer: "You need your licence and the six things below. The agreement must be in writing, and the tenant must have at least one working day to read it before signing. The Government publishes a model agreement you can use. Check the tenant's registration card before they move in.",
      items: [["An electrical report (EICR)", "Valid for five years, with a copy for a new tenant when they move in."],
        ["A gas inspection", "Every year, if there is a gas supply. By a Gas Safe registered engineer."],
        ["Alarms", "A smoke alarm on every storey, and a carbon monoxide alarm in each habitable room where fuel is burned."],
        ["A condition report", "Completed at or before the start of the tenancy, with two signed copies for the tenant."],
        ["A copy of the licence", "And written details of how to raise a complaint, given within 28 days of signing."],
        ["The tenancy agreement", "A signed copy for the tenant. Fees that are not in it cannot be charged."]],
      body: `<p>Sources: ${src("licence", "Rented Dwellings Licence")}, ${src("tenancyGuide", "official guide")} and ${src("landlordCards", "landlords and registration cards")}. See also ${link("/guides/jersey-housing-qualifications", "who can rent Qualified or Registered housing")}.</p>` },
    { id: "deposits", h2: "How are tenancy deposits protected in Jersey?", toc: "Deposits",
      figures: [["£10,000", "is the most a landlord can be fined for placing it late"]],
      answer: "A deposit for a self-contained home must be placed with MyDeposits Jersey, the only approved scheme, within 30 days of the day the tenant pays it. The deposit is typically one month's rent. You must also give the tenant a receipt.",
      body: `<p>At the end, either side can apply for the money. If both agree, the scheme pays out within five working days, and it has a free service for disputes. You cannot deduct anything for fair wear and tear. Sources: ${src("deposits", "deposit protection")}, ${src("arrange", "arranging accommodation")} for the usual amount and ${src("tenantRights", "tenant and landlord rights")} for the receipt.</p>` },
  ],
  sources: ["licence", "tenancyGuide", "tenancyLaw", "rpi", "landlordCards", "deposits", "arrange", "tenantRights"],
  aside: ["/landlords", "Let your property"],
  band: { id: "help", h2: "Letting a home in Jersey?", text: `We can suggest a rent for yours, free of charge. See ${link("/landlords", "how letting works")}.`,
    links: [[OWNERS_LET, "Ask for a free valuation"]] },
}), [HOME, PUB => showing("letting", offered(PUB, "rent").filter(p => pages.fillsPage(p)).slice(0, 1))]);

const guides = [qualifications, buying, landlordRules];
const index = {
  path: "/guides", type: "CollectionPage", updated, parts: guides.map(g => [g.h1, g.path]),
  title: "Jersey Property Guides | Hampton Estates Jersey",
  description: "Plain guides to buying, renting and letting property in Jersey, Channel Islands, published by a St Helier family agency and linked to official sources.",
  h1: "Jersey property guides",
  summary: "Plain guides to buying, renting and letting in Jersey, with links to the official sources.",
  crumbs: [["Home", "/"], ["Guides", "/guides"]],
};
export const guidesIndex = { ...index, html: `<div class="sea">${crumbsNav(index.crumbs)}
<header class="page-head beside"><h1>${index.h1}</h1>
<p class="lead">Plain guides to buying, renting and letting in Jersey. Each one names its official sources and the date we checked them.</p></header></div>
<ul class="guides land">${Object.values(GUIDES).map(([path, h1, text, figure, means]) =>
    `<li id="${path.split("/").pop()}"><p class="figure"><b class="num">${figure}</b> <span>${means}</span></p>
<div><h2><a href="${path}">${phrases(h1)}</a></h2><p>${text}</p></div></li>`).join("\n")}</ul>
<form class="try-duty land" action="${buying.path}#calculator"><h2 class="heading">Stamp duty calculator</h2>
<label class="duty-price"><span>Price of the home</span><input name="price" type="text" inputmode="numeric" maxlength="11" autocomplete="off"></label>
<button class="btn">Work it out</button></form>
${closing({ h2: "Thinking of selling?", text: "We have written down how a sale works in Jersey, what it costs and how long it takes.",
    links: [["/sell", "How selling works"]] })}` };
