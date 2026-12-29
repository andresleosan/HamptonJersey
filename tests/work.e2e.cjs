// Only the isolated, disposable fixture. The model is exercised separately on its host.
const assert=require("node:assert/strict");
const fs=require("node:fs");
const {parseEnv}=require("node:util");
const {chromium}=require(process.env.PW);
const {BASE,E2E_VARS,E2E_SHOTS}=process.env;
assert.equal(process.env.HAMPTON_E2E_ISOLATED,"1");
assert.equal(process.env.E2E_PRODUCTION_READONLY,"0");
assert.ok(["localhost","127.0.0.1"].includes(new URL(BASE).hostname));
const cfg=parseEnv(fs.readFileSync(E2E_VARS,"utf8"));
const answer={title:"Two-bedroom house in St Helier",summary:"Includes a garden and one bathroom.",description:"A two-bedroom house with a garden and one bathroom.",social:"Two-bedroom house for sale in St Helier, Jersey. £495,000.",brochure:"A two-bedroom house in St Helier with a garden."};
(async()=>{
 const {signSession,COOKIE}=await import("../server/auth.js");
 const browser=await chromium.launch(),ctx=await browser.newContext({viewport:{width:1320,height:950}});
 const request=ctx.request;
 const door=async (action,data={})=>{
   const r=await request.post(BASE+"api/hermes/work/"+action,{headers:{Authorization:"Bearer "+cfg.HERMES_WORK_KEY},data});
   assert.equal(r.status(),200,(await r.text()).slice(0,140));return r.json();
 };
 const page=await ctx.newPage();
 const errors=[];
 page.on("pageerror",e=>errors.push(e.message));
 page.on("dialog",d=>d.accept());
 page.setDefaultTimeout(14000);
 fs.mkdirSync(E2E_SHOTS,{recursive:true});
 const button=name=>page.getByRole("button",{name,exact:true});
 const shot=name=>page.screenshot({path:E2E_SHOTS+"/"+name+".png",fullPage:true});
 const upload=async files=>page.getByLabel("Choose files",{exact:true}).setInputFiles(files);
 async function deliver(kind,result){
   let task;
   for(let i=0;i<35&&!task;i++){
     ({task}=await door("next"));
     if(!task)await new Promise(r=>setTimeout(r,180));
   }
   assert.equal(task?.kind,kind);assert.ok(!task.owner);
   const {id,attempt}=task;
   assert.equal((await door("next")).task,null);
   await door("finish",{id,attempt,result});
   return task;
 }
 async function get(name,ext){
   const [dl]=await Promise.all([page.waitForEvent("download",{timeout:16000}),button(name).click()]);
   assert.ok(dl.suggestedFilename().endsWith(ext));
   const path=E2E_SHOTS+"/"+dl.suggestedFilename();await dl.saveAs(path);
   assert.ok(fs.statSync(path).size>1200);return path;
 }
 try{
   assert.equal((await request.get(BASE+"api/admin/work")).status(),401);
   assert.equal((await request.post(BASE+"api/hermes/work/next",{data:{}})).status(),401);
   await door("next");
   await ctx.addCookies([{name:COOKIE,value:await signSession("admin@example.test",cfg.SESSION_SECRET),domain:new URL(BASE).hostname,path:"/",httpOnly:true,secure:true,sameSite:"Strict"}]);
   await page.goto(BASE+"admin/");
   await page.getByRole("link",{name:"Work",exact:true}).click();
   await page.getByText("Hermes connected").waitFor();
   await shot("home");
   await page.getByRole("link",{name:/Start a property/}).click();
   await page.getByLabel("Public location").fill("St Helier");
   await page.getByRole("combobox",{name:/^Parish/}).selectOption({label:"St Helier"});
   await page.getByText("House · St Helier",{exact:true}).waitFor();
   await page.getByLabel("Price (GBP)").fill("495000");
   await page.getByLabel("Bedrooms").fill("2");
   await page.getByLabel("Bathrooms").fill("1");
   await page.getByLabel("Confirmed features").fill("A garden.");
   await upload(["tests/fixtures/media-upload/baseline.jpg","tests/fixtures/media-upload/rgb.png"]);
   await page.getByText("2 files",{exact:true}).waitFor();
   await page.getByLabel("Brochure length").selectOption("2");
   await button("Prepare property pack").click();
   const t=await deliver("property",answer);assert.equal(t.images.length,2);
   await button("Preview Google listing").click();await page.getByText("Structured data preview").waitFor();
   await shot("property");
   const pdf=await get("Window brochure PDF",".pdf");
   const bundle=await get("Download property pack",".zip");
   const {unzipSync}=require("fflate");
   const parts=unzipSync(fs.readFileSync(bundle));
   assert.deepEqual(Object.keys(parts).sort(),["catalogue.json","catalogue.txt","photos/01.jpg","photos/02.jpg","social.txt","window-brochure.pdf"]);
   await get("Photo ZIP",".zip");
   await button("Save private listing").click();
   const link=page.getByRole("link",{name:/Review in Listings/});
   await link.waitFor();
   const id=(await link.getAttribute("href")).split("/").at(-1).split("?")[0];
   const record=await (await request.get(BASE+"api/admin/listings/"+id)).json();
   assert.equal(record.listing.published,0);assert.equal(record.listing.matchable,0);
   assert.equal(record.listing.sale_price,495000);assert.equal(record.listing.bedrooms,2);
   assert.equal(record.listing.description,answer.description);
   assert.match(await page.locator(".wk").innerText(),/2 of 2 photos/);
   await link.click();await page.locator(".wk").waitFor({state:"detached"});
   await page.goto(BASE+"admin/#/work/invoice");
   await page.getByLabel("Invoice number").fill("INV-TEST");
   await page.getByLabel("Bill to").fill("Example customer");
   await page.getByLabel("Service",{exact:true}).fill("Office services");
   await page.getByLabel("Qty").fill("3");await page.getByLabel("Rate (£)").fill("12.05");
   await button("Preview invoice").click();assert.match(await page.locator("#out-text").inputValue(),/36.15/);
   await get("PDF",".pdf");await get("DOCX",".docx");
   await page.goto(BASE+"admin/#/work/ocr");
   await upload(pdf);await page.getByText("2 files",{exact:true}).waitFor();
   await button("Extract text").click();await deliver("ocr",{text:"A garden."});
   assert.equal(await page.locator("#out-text").inputValue(),"A garden.");
   await page.goto(BASE+"admin/#/work/reply");
   await page.setViewportSize({width:390,height:844});
   await page.getByLabel("Upload voice note").setInputFiles({name:"voice.wav",mimeType:"audio/wav",buffer:Buffer.from("fixture-audio")});
   await deliver("voice",{text:"A dictated question"});
   await page.waitForFunction(()=>document.querySelector(".wk textarea")?.value==="A dictated question");
   await page.getByLabel("Your instructions").fill("Draft an invitation");
   await button("Get answer").click();await deliver("reply",{text:"Please arrange a viewing."});
   await page.locator("#out-text").waitFor();
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   await shot("mobile");
   assert.deepEqual(errors,[]);
   console.log("Staff Work passed: authentication, queue, photos, search, brochure, ZIP, private listing, invoice, Word, PDF reading, OCR, mobile reply.");
 }catch(e){console.error(errors,(await page.locator("body").innerText()).slice(-900));await shot("failure");throw e;}
 finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
