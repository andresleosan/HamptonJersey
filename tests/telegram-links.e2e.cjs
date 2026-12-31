// Run in the networkless fixture with E2E_SCRIPT=tests/telegram-links.e2e.cjs.
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { readFileSync } = require("node:fs");
const { join, dirname } = require("node:path");
const { parseEnv } = require("node:util");

(async () => {
  assert.equal(process.env.HAMPTON_E2E_ISOLATED, "1");
  assert.equal(process.env.E2E_PRODUCTION_READONLY, "0");
  const base = process.env.BASE.replace("127.0.0.1", "localhost");
  assert.equal(new URL(base).hostname, "localhost");
  const vars = parseEnv(readFileSync(process.env.E2E_VARS, "utf8"));
  const { signSession, COOKIE } = await import("../server/auth.js");
  const wrangler = join(dirname(require.resolve("wrangler")), "..", "bin", "wrangler.js");
  const now = new Date().toISOString();
  // Open and resolved cases, including a repeat submission. The linked notice is beyond the normal 200 rows.
  execFileSync(process.execPath, [wrangler, "d1", "execute", "hampton", "--local", "--persist-to", process.env.E2E_PERSIST,
    "--json", "--command", `
      WITH RECURSIVE x(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM x WHERE i<201)
        INSERT INTO notifications(event_id,category,title,action_required,created_at)
        SELECT 1,'task','Other item '||i,1,'2020-01-01T10:00:00.000Z' FROM x;
      INSERT INTO notifications(id,event_id,category,title,action_required,created_at,resolved_at,resolved_by)
        VALUES(9001,1,'new_applicant','Reviewed registration',1,'${now}','${now}','admin@example.test'),
              (9002,2,'matched','Review saved matches',1,'${now}',NULL,NULL);
      INSERT INTO notifications(id,event_id,category,title,action_required,created_at,target_deleted)
        VALUES(9003,1,'new_applicant','Removed registration',1,'${now}',1);
      UPDATE contacts SET last_contact_at='${now}' WHERE id=2;
      UPDATE contacts SET last_contact_at=strftime('%Y-%m-%dT%H:%M:%fZ','now','-21 days') WHERE id=1;
      INSERT INTO matches(applicant_id,listing_id,score,checks,status,created_at,updated_at)
        VALUES(2,'HE-R001',80,'[]','shortlisted','${now}','${now}');
      INSERT INTO contacts(id,name,email,last_activity_at,created_at,updated_at)
        VALUES(511,'Internal fixture','internal.fixture@example.test','${now}','${now}','${now}');
      INSERT INTO applicants(id,contact_id,operation,source,stage,created_at,updated_at,budget_max,bedrooms_min,pets,household_adults,household_children,household_total,requirement_priorities)
        VALUES(511,511,'rent','web','searching','${now}','${now}',2000,2,'[{"kind":"none"}]',1,0,1,'{"version":1,"values":{"budget":"must","bedrooms":"must"},"unknown":[]}');
      INSERT INTO listings(id,title,use,operation,availability,matchable,rent,rent_period,currency,country,housing_category,bedrooms,parish,published,specs,created_at,updated_at,updated_by)
        VALUES('HE-R7511','Staff review home','residential','rent','to_let',1,1600.80,'month','GBP','Jersey','registered',2,'St Helier',0,'[]','${now}','${now}','fixture');
      INSERT INTO matches(applicant_id,listing_id,score,checks,status,requirements_rank,created_at,updated_at)
        VALUES(511,'HE-R7511',80,'[]','found',0,'${now}','${now}');
      INSERT INTO events(at,actor,entity_type,entity_id,type,data)
        VALUES('${now}','system','applicant','511','applicant.matched','{}');
      INSERT INTO notifications(id,event_id,category,title,action_required,created_at)
        VALUES(9511,last_insert_rowid(),'matched','Check home before sharing',1,'${now}');
      INSERT INTO bus28_checks(listing_id,url,state,checked_at) VALUES('HE-R7511','https://example.test/property','listed','${now}');
      INSERT INTO applicant_team_ready(applicant_id,marked_at,marked_by,revision)
        SELECT id,'${now}','admin@example.test',match_inputs_revision FROM applicants WHERE id=2;
    `]);
  const browser = await require(process.env.PW).chromium.launch();
  try {
    for (const width of [1280, 390]) {
      console.log("Checking staff links at", width);
      const ctx = await browser.newContext({ viewport: { width, height: 900 } });
      const page = await ctx.newPage(), errors = [], reads = [];
      page.setDefaultTimeout(10000);
      page.on("pageerror", e => errors.push(e.message));
      page.on("request", r => { if (r.url().includes("/notification-tasks/")) reads.push(new URL(r.url()).pathname); });
      const open = path => page.goto(base + "admin/#/" + path);
      const fits = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), page.url());
      const title = value => page.locator("#n-title").filter({ hasText: value }).waitFor();
      const target = page.locator(".inbox-detail a[href^='#/']").first();
      await open("inbox/notice/4");
      await page.getByRole("button", { name: "Sign in with Google" }).waitFor();
      assert.deepEqual(reads, []);
      assert.equal((await ctx.request.get(base + "api/admin/notification-tasks/4")).status(), 401);
      await ctx.addCookies([{ name: COOKIE, value: await signSession("admin@example.test", vars.SESSION_SECRET),
        domain: "localhost", path: "/", httpOnly: true, secure: true, sameSite: "Strict" }]);
      await page.reload();
      await title("registered again");
      assert.equal(await target.getAttribute("href"), "#/applicants/2");
      await fits();
      const owner = page.getByRole("combobox", { name: "Assigned to", exact: true });
      await owner.selectOption("colleague@example.test");
      await page.getByText("Discard task changes").waitFor();
      page.once("dialog", d => d.dismiss());
      await page.evaluate(() => { location.hash = "#/inbox/notice/9001"; });
      await page.waitForFunction(() => location.hash === "#/inbox/notice/4");
      assert.equal(await owner.inputValue(), "colleague@example.test");
      await page.getByText("Discard task changes").click();
      await page.getByText("Discard task changes").waitFor({state:"detached"});
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
      await open("inbox/notice/9001");
      await title("Reviewed registration");
      await page.locator(".inbox-detail dd").filter({ hasText: /^Done$/ }).waitFor();
      assert.equal(await page.locator(".inbox-detail").getByRole("button", { name: "Approve", exact: true }).count(), 0);
      assert.ok(reads.every(p => /^\/api\/admin\/notification-tasks\/(4|9001)(\/read)?$/.test(p)));
      await open("inbox/notice/9003");
      await title("Removed registration");
      await page.getByText("The related record is no longer available.").waitFor();
      assert.equal(await target.count(), 0);
      for (const bad of ["0", "1/bad", "9999999999999999999", "999999"]) {
        await open("inbox/notice/" + bad);
        await page.locator("main [role=alert]").filter({
          hasText: bad === "999999" ? "This notice is no longer available" : "Invalid notice link",
        }).waitFor();
        assert.equal(await page.locator(".inbox-detail").count(), 0);
      }
      for (const [category, label, item, href] of [
        ["new_applicant", /^New applicants/, "New applicant", "#/applicants/1"],
        ["matched", /^Matched/, "Review saved matches", "#/applicants/2/matches"],
        ["viewing", /^Viewings/, "Viewing request", "#/viewings?viewing=1"],
      ]) {
        await open("inbox/" + category);
        await page.getByRole("group", { name: "Category", exact: true }).getByRole("button", { name: label, pressed: true }).waitFor();
        await title(item);
        assert.equal(await target.getAttribute("href"), href);
        await fits();
      }
      await open("rentals/tasks");
      await page.locator(".todo-title:focus").waitFor();
      await page.locator("#h-checks").waitFor();
      await fits();
      await open("listings/to_confirm");
      await page.getByRole("button", { name: /^To confirm/, pressed: true }).waitFor();
      await open("applicants/expiring");
      await page.getByRole("button", { name: "Expiring", pressed: true }).waitFor();
      await open("applicants/quiet");
      const row = id => page.locator(`table.applicants a[href="#/applicants/${id}"]`);
      await row(1).waitFor();
      assert.equal(await page.getByLabel("Last contact").inputValue(), "quiet");
      assert.equal(await row(2).count(), 0);
      await fits();
      await open("applicants/ready");
      await row(2).waitFor();
      assert.equal(await page.locator("table.applicants tbody tr").count(), 1);
      await page.getByText("Ready for the team", { exact: true }).waitFor();
      await fits();
      await open("triage/proposals");
      await page.getByRole("heading", { name: "Private proposals" }).waitFor();
      await page.getByText("No private proposals are waiting for review.").waitFor();
      await fits();
      await page.getByRole("link",{name:"Review match checks"}).click();
      await page.getByRole("heading",{name:"Match checks",exact:true}).waitFor();
      await page.locator('a[href="#/triage/matches/9511"]').click();
      await page.getByRole("heading",{name:"Match check · 9511"}).waitFor();
      await page.getByText("Internal selection",{exact:true}).waitFor();
      await page.getByText("Availability unconfirmed",{exact:true}).waitFor();
      await page.getByText(/Advert seen/).first().waitFor();
      await page.getByText(/£1,600\.80 pcm/).waitFor();
      await page.getByText("Availability enquiry draft").click();
      await page.getByText(/please confirm whether it is still available/).waitFor();
      await page.getByText("Private photos need checking",{exact:true}).waitFor();
      assert.equal(await page.getByRole("button",{name:/^(Send|Accept|Approve|Create private)/}).count(),0);
      assert.equal(await page.locator('a[href*="presentation#"]').count(),0);
      await fits();
      await page.getByRole("link",{name:"Original notice"}).click();
      await title("Check home before sharing");
      await page.getByRole("link",{name:"Check matches",exact:true}).click();
      await page.getByRole("heading",{name:"Match check · 9511"}).waitFor();
      await fits();
      await open("triage/followups");
      await page.getByRole("heading", { name: "Follow-ups" }).waitFor();
      await page.locator(".triage-list summary").first().click();
      await page.getByText(/still looking/i).first().waitFor();
      assert.equal(await page.getByRole("button", { name: /^Send/ }).count(), 0);
      await fits();
      await open("triage");
      await page.getByRole("heading", { name: "Priorities" }).waitFor();
      await page.getByRole("button", { name: "Show more" }).click();
      await fits();
      await page.locator('.triage-list a[href="#/inbox/notice/4"]').click();
      await title("registered again");
      assert.deepEqual(errors, []);
      await ctx.close();
    }
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
