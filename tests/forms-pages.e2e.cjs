// The forms on real addresses: /valuations, /register, /alerts, /contact and /privacy, their old /#/ addresses, and what a sent
// request leaves in the local D1 and in the panel. Isolated fixture only (npm run test:e2e:isolated).
const assert = require("./loose-assert.cjs");
const { execFileSync } = require("node:child_process");
const { readFileSync, mkdirSync } = require("node:fs");
const { parseEnv } = require("node:util");
const { chromium } = require(process.env.PW || "playwright-core");
const BASE = process.env.BASE, shots = process.env.E2E_SHOTS || "/tmp/hampton-shots";
const sql = q => JSON.parse(execFileSync("npx", ["wrangler", "d1", "execute", "hampton", "--local", "--persist-to", process.env.E2E_PERSIST, "--json", "--command", q], { encoding: "utf8" }))[0].results;

(async () => {
  assert.equal(process.env.HAMPTON_E2E_ISOLATED, "1");
  mkdirSync(shots, { recursive: true });
  sql(`INSERT OR REPLACE INTO app_settings(key,value,updated_at,updated_by) VALUES('owner_enquiries','{"enabled":true,"privacy_version":"2026-12-11"}','2026-12-24T00:00:00.000Z','fixture')`);
  const browser = await chromium.launch({ executablePath: process.env.CHROME });
  const open = async (width, options = {}) => {
    const ctx = await browser.newContext({ viewport: { width, height: 844 }, reducedMotion: "reduce", ...options });
    await ctx.route("https://challenges.cloudflare.com/turnstile/v0/api.js*", route => route.fulfill({ contentType: "text/javascript",
      body: `window.turnstile={render(el,o){el.innerHTML='<input type="hidden" name="cf-turnstile-response" value="offline-test">';window.widget=true;window.widgetSize=o.size;return "w"},getResponse:()=>"offline-test",reset(){},remove(){}};window.onTurnstile();` }));
    const page = await ctx.newPage(); page.errors = []; page.on("pageerror", e => page.errors.push(e.message));
    page.shot = name => page.screenshot({ path: `${shots}/${name}-${width}.png` });
    page.full = name => page.screenshot({ path: `${shots}/${name}-${width}-full.png`, fullPage: true });
    return page;
  };
  const fits = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  try {
    for (const width of [1280, 390, 320]) {
      const page = await open(width);
      // The old addresses, opened as an e-mail or a QR code does, with their campaign mark.
      for (const [old, path, heading] of [["apply", "/register", "Register your search"], ["privacy", "/privacy", "Privacy notice"], ["alerts", "/alerts", "Email me new homes"]]) {
        await page.goto(`${BASE}?utm_source=mail#/${old}`); await page.waitForURL(`**${path}?utm_source=mail`);
        assert.equal(await page.locator("h1").textContent(), heading);
        assert.equal(await page.locator("h1").count(), 1);
        assert.ok(await fits(page), `${path} at ${width}`);
      }
      await page.goto(BASE + "privacy"); await page.shot("privacy");
      await page.goto(BASE + "alerts"); await page.waitForSelector("[data-form] [role=status] a"); // switched off in the fixture
      const options = { parishes: ["St Helier", "St Saviour"], property_types: [["flat", "Flat"], ["house", "House"]], operation: [["rent", "To Let"], ["buy", "To Buy"]] };
      await page.route("**/api/saved-searches/availability", route => route.fulfill({ json: { available: true, privacy_version: "x", options } }));
      await page.reload(); await page.waitForSelector(".alerts-form"); await page.full("alerts"); assert.ok(await fits(page));
      // Followed inside the site, without loading the home page again.
      await page.goto(BASE + "properties"); await page.waitForSelector("#app[data-ready]", { state: "attached" });
      await page.evaluate(() => { const a = Object.assign(document.createElement("a"), { href: "/#/apply" }); document.body.append(a); a.click(); });
      await page.waitForURL("**/register"); await page.goBack(); await page.waitForURL("**/properties");
      await page.goto(BASE + "#/owners"); await page.waitForSelector("form.owner-form"); await page.full("owners-old");
      assert.equal(await page.locator("[name=valuation_requested]").isChecked(), false);

      // The valuation form: in view, filled with the keyboard only, and sent.
      await page.goto(BASE + "valuations"); await page.waitForFunction(() => window.widget === true);
      const form = page.locator("#request form");
      await page.shot("valuations"); await page.full("valuations");
      assert.ok(await fits(page));
      const top = await form.locator("[name=address]").evaluate(e => e.getBoundingClientRect().bottom);
      assert.ok(top < 844, `the first field is in view at ${width}: ${top}`);
      await page.waitForFunction(() => !document.querySelector(".owner-form button").disabled);
      await form.getByRole("button", { name: "Ask for a free valuation" }).focus(); await page.keyboard.press("Enter");
      assert.ok(await page.evaluate(() => { const l = document.activeElement, r = l.getBoundingClientRect(); return l.matches(".form-errors") && r.top >= 0 && r.bottom <= innerHeight; }), "the list is seen and has the focus");
      assert.deepEqual(await form.locator(".form-errors li").allTextContents(), ["Enter the property address", "Choose Sell or Let", "Enter your name", "Enter your email address", "Enter your phone number"]);
      await page.shot("valuations-errors");
      const email = `Owner-${width}@example.test`;
      await page.keyboard.press("Tab"); await page.keyboard.press("Enter"); // its first link
      assert.equal(await page.evaluate(() => document.activeElement.name), "address");
      await page.keyboard.type("12 Example Road, St Helier"); await page.keyboard.press("Tab");
      await page.keyboard.press("Space"); await page.keyboard.press("Tab"); // Sell, the first of the two
      await page.keyboard.type("Keyboard Owner"); await page.keyboard.press("Tab");
      await page.keyboard.type(email); await page.keyboard.press("Tab");
      await page.keyboard.type("07700 900123"); await page.keyboard.press("Tab");
      assert.equal(await form.locator(".form-errors").textContent(), "", "every answered field left the list");
      assert.equal(await page.evaluate(() => document.activeElement.name), "valuation_requested"); await page.keyboard.press("Tab");
      await page.keyboard.press("Tab");
      assert.equal(await page.evaluate(() => document.activeElement.textContent), "Ask for a free valuation");
      await page.shot("valuations-filled");
      const answer = page.waitForResponse(r => r.url().endsWith("/api/owner-requests"));
      await page.keyboard.press("Enter"); assert.equal((await answer).status(), 201);
      await page.getByRole("heading", { name: "Thank you. We have your request." }).waitFor(); await page.shot("valuations-sent");
      assert.ok(await page.evaluate(() => document.activeElement.matches(".confirm")), "the thanks are read out");
      assert.match(await page.locator(".confirm .facts").innerText(), /12 Example Road, St Helier/);
      await page.evaluate(() => scrollTo(0, document.body.scrollHeight / 2)); await page.waitForTimeout(150);
      assert.equal(await page.locator(".parts .btn:visible").count(), 0, "the bar does not ask again for what has just been asked");
      const [row] = sql(`SELECT o.id,name,phone,email,address,operation,valuation_requested,privacy_version,status,e.data,n.title FROM owner_requests o
        JOIN events e ON e.entity_id='owner-request:'||o.id AND e.type='owner.requested' JOIN notifications n ON n.event_id=e.id WHERE email='${email.toLowerCase()}'`);
      const { id, data, ...stored } = row;
      assert.deepEqual(stored, { name: "Keyboard Owner", phone: "+447700900123", email: email.toLowerCase(), address: "12 Example Road, St Helier", operation: "sale",
        valuation_requested: 1, privacy_version: "2026-12-11", status: "new", title: "Contact property owner · valuation requested" });
      assert.deepEqual(JSON.parse(data), { operation: "sale", valuation_requested: 1 });
      page.owner = id;

      // Register, to the last step and sent.
      await page.goto(BASE + "register"); const reg = page.locator(".apply form"); await reg.waitFor(); await page.shot("register");
      assert.equal(await page.evaluate(() => scrollY), 0, "the page opens at its top");
      assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("input:not([type=radio],[type=checkbox]),select,textarea")].filter(e => parseFloat(getComputedStyle(e).fontSize) < 16).map(e => e.name)), [], "an iPhone enlarges the page for less than 16 px");
      const next = reg.locator("button[type=submit]"), pick = (name, value) => reg.locator(`input[name="${name}"][value="${value}"] + span`).click();
      await pick("search_category", "residential"); await pick("operation", "rent"); await next.click();
      // Pressing the island ticks the parish, and so does its checkbox: the same answer.
      await pick("area_answer", "selected");
      const isle = name => page.locator(`.registering .pick-isle use[href="#isle-${name}"]:visible`), fill = name => isle(name).evaluate(e => getComputedStyle(e).fill), off = await fill("trinity");
      await isle("trinity").scrollIntoViewIfNeeded(); const at = await isle("trinity").boundingBox(); await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
      await reg.locator('[name=parishes_wanted][value="St Helier"]').focus(); await page.keyboard.press("Space"); await page.mouse.move(0, 0);
      assert.deepEqual(await reg.locator("[name=parishes_wanted]:checked").evaluateAll(es => es.map(e => e.value)), ["St Helier", "Trinity"]);
      assert.ok(await fill("trinity") !== off && await fill("st-helier") !== off && await fill("st-ouen") === off, "and lights on the map");
      assert.ok(await fits(page)); await page.full("register-where");
      await next.click(); await pick("bedrooms_min", "2"); await next.click();
      await pick("parking_spaces", "unknown"); await pick("pets", "unknown"); await next.click();
      // The browser's Back is the step before, and the sentence has what was said.
      const now = () => page.locator(".apply-progress p").textContent();
      await page.goBack(); assert.equal(await now(), "Step 4 of 7"); assert.equal(await reg.locator("[name=pets]:checked").inputValue(), "unknown"); await next.click(); assert.equal(await now(), "Step 5 of 7");
      assert.equal((await page.locator(".apply-said .voice").textContent()).replaceAll("\u00a0", " "), "A two-bedroom home to rent in St Helier or Trinity…");
      await reg.locator("[name=budget_max]").fill("2000"); await next.click(); await next.click();
      await next.click(); // with nothing written: the errors keep the hint of the phone
      assert.equal(await reg.locator("[name=phone]").getAttribute("aria-describedby"), "e-phone h-phone");
      await reg.locator("[name=name]").fill("Page Applicant"); await reg.locator("[name=email]").fill(`applicant-${width}@example.test`);
      await reg.locator("[name=phone]").fill(`07700 900${width === 1280 ? 201 : width}`);
      assert.equal(await reg.locator("[name=phone]").getAttribute("aria-describedby"), "h-phone");
      await reg.locator("[name=privacy]").check(); await page.full("register-last");
      assert.ok(await fits(page));
      const saved = page.waitForResponse(r => r.url().endsWith("/api/applicants"));
      await next.click(); assert.equal((await saved).status(), 201); await page.locator(".confirm").waitFor(); await page.shot("register-sent");
      await page.waitForFunction(() => !history.state?.apply?.deep); await page.goBack(); assert.ok(!page.url().endsWith("/register"), "once sent, Back leaves instead of going through the steps");
      const [search] = sql(`SELECT a.id,a.operation,a.budget_max,a.bedrooms_min,a.source,e.data FROM applicants a JOIN contacts c ON c.id=a.contact_id
        JOIN events e ON e.entity_type='applicant' AND e.entity_id=CAST(a.id AS TEXT) AND e.type='applicant.created' WHERE c.email='applicant-${width}@example.test'`);
      assert.deepEqual({ ...search, id: 0, data: JSON.parse(search.data) }, { id: 0, operation: "rent", budget_max: 2000, bedrooms_min: 2, source: "web", data: { operation: "rent", source: "web" } });

      // The general viewing form: from the old address, on /contact, with the anti-spam check that fits.
      await page.goto(`${BASE}?utm_source=mail#book`); await page.waitForURL("**/contact?utm_source=mail#viewing");
      const book = page.locator("#viewing form"); await book.locator("[name=date]:not(:disabled)").first().waitFor({ state: "attached" });
      assert.deepEqual([await page.locator("h1").textContent(), await book.locator("[name=date]:checked, [name=time]:checked").count()], ["Contact Hampton Estates Jersey", 0]);
      await book.locator(".ts").scrollIntoViewIfNeeded(); await page.waitForFunction(() => window.widget);
      assert.equal(await page.evaluate(() => window.widgetSize), width === 320 ? "compact" : "normal"); assert.ok(await fits(page));
      await book.getByRole("button", { name: "Request an appointment" }).click();
      assert.deepEqual(await book.locator(".form-errors li").allTextContents(), ["Choose a day", "Enter your name", "Enter your email address"]);
      assert.ok(await page.evaluate(() => document.activeElement.matches(".form-errors"))); await page.shot("viewing-errors");
      if (width === 1280) {
        await book.locator("[name=date]:not(:disabled) + span").first().click(); await book.locator("[name=time]:not(:disabled) + span").first().click();
        await book.locator("[name=name]").fill("Viewer"); await book.locator("[name=email]").fill("viewer@example.test");
        await page.shot("viewing");
        const booked = page.waitForResponse(r => r.url().endsWith("/api/viewings"));
        await book.getByRole("button", { name: "Request an appointment" }).click(); assert.equal((await booked).status(), 201);
        await page.locator("#viewing .confirm").waitFor(); await page.shot("viewing-sent");
        assert.equal(await page.locator("#viewing .before:visible").count(), 0, "beside the thanks nothing asks for a day");
        const [v] = sql("SELECT v.id FROM viewing_requests v JOIN events e ON e.entity_type='viewing' AND e.entity_id=CAST(v.id AS TEXT) AND e.type='viewing.requested' WHERE v.email='viewer@example.test'");
        // Where the team reads the three.
        const { signSession, COOKIE } = await import("../server/auth.js");
        const secret = parseEnv(readFileSync(process.env.E2E_VARS, "utf8")).SESSION_SECRET;
        await page.context().addCookies([{ name: COOKIE, value: await signSession("admin@example.test", secret), domain: new URL(BASE).hostname, path: "/", secure: true, httpOnly: true, sameSite: "Strict" }]);
        for (const [hash, text] of [[`owners/${page.owner}`, "Keyboard Owner"], [`viewings?viewing=${v.id}`, "Viewer"], [`applicants/${search.id}/timeline`, "Page Applicant"]]) {
          await page.goto("about:blank"); await page.goto(`${BASE}admin/#/${hash}`);
          await page.getByText(text).first().waitFor(); await page.shot(`panel-${hash.split(/\W/)[0]}`);
          assert.ok((await page.locator("body").innerText()).includes(text), hash);
        }
      }
      assert.deepEqual(page.errors, []); await page.context().close();
    }

    // Without JavaScript: the notice reads whole, and where there is a form there is the phone.
    const plain = await open(390, { javaScriptEnabled: false });
    await plain.goto(BASE + "privacy"); assert.match(await plain.locator("main").innerText(), /Last updated 11 December 2026\.[\s\S]*or call 01534 727582\./);
    for (const path of ["valuations", "register", "alerts", "contact"]) {
      await plain.goto(BASE + path); await plain.shot(`nojs-${path}`);
      assert.ok(await plain.locator('main a[href="tel:+441534727582"]').first().isVisible(), path);
      assert.equal(await plain.locator("main form:visible").count(), 0, path);
    }
    await plain.context().close();
    // The requests closed: the page says so, with the phone.
    const closed = await open(1280);
    await closed.route("**/api/owner-requests/availability", route => route.fulfill({ json: { available: false } }));
    await closed.goto(BASE + "valuations"); await closed.getByText("Please call us on 01534 727582 and we will take the details of your property.").waitFor();
    assert.equal(await closed.locator("main form").count(), 0); await closed.shot("valuations-closed");
    // The API does not answer: the form keeps what is written and sending says so. And the anti-spam key does not come: another try.
    const down = await open(1280);
    await down.route("**/api/owner-requests/availability", route => route.abort());
    await down.goto(BASE + "valuations"); await down.waitForFunction(() => !document.querySelector(".owner-form button").disabled);
    await down.fill("[name=address]", "12 Example Road"); await down.click("[name=operation][value=sale] + span"); await down.fill("[name=name]", "Owner"); await down.fill("[name=phone]", "07700 900123"); await down.fill("[name=email]", "o@example.test");
    await down.click(".owner-form button[type=submit]"); await down.getByText("We could not send it. Your answers are still here").waitFor();
    assert.equal(await down.inputValue("[name=address]"), "12 Example Road"); await down.shot("valuations-down");
    await down.unroute("**/api/owner-requests/availability"); await down.route("**/api/config", route => route.abort());
    await down.goto(BASE + "valuations"); await down.getByRole("button", { name: "Try again" }).waitFor();
    await down.unroute("**/api/config"); await down.fill("[name=name]", "Kept"); await down.getByRole("button", { name: "Try again" }).click();
    await down.waitForFunction(() => !document.querySelector(".owner-form button[type=submit]").disabled); assert.equal(await down.inputValue("[name=name]"), "Kept");
    await down.route("**/api/availability*", route => route.abort());
    await down.goto(BASE + "contact"); await down.getByText("Online booking is unavailable right now").waitFor(); await down.shot("viewing-down");
    assert.equal(await down.locator("#viewing .before:visible").count(), 0, "nor when no day can be picked");
    console.log("forms on their own pages: old addresses, keyboard, the island, D1, panel, no JavaScript, 1280/390/320 PASS");
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
