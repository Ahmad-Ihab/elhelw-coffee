const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const {chromium} = require("playwright-core");

async function run() {
  const root = path.resolve(__dirname, "../../www");
  const server = http.createServer((req, res) => {
    const name = new URL(req.url, "http://localhost").pathname.slice(1) || "index.html";
    const file = path.resolve(root, name);
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) return res.writeHead(404).end();
    const types = {".js":"application/javascript",".html":"text/html; charset=utf-8",".css":"text/css"};
    res.setHeader("Content-Type", types[path.extname(file)] || "application/octet-stream");
    fs.createReadStream(file).pipe(res);
  });
  await new Promise(ok => server.listen(0, "127.0.0.1", ok));
  let browser;
  try {
    browser = await chromium.launch({executablePath:process.argv[2], args:["--no-sandbox","--disable-dev-shm-usage"]});
    const page = await browser.newPage({viewport:{width:360,height:800}});
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    page.setDefaultTimeout(6000);
    await page.route(/^https:/, route => route.abort());
    const base = "http://127.0.0.1:" + server.address().port;
    await page.goto(base);
    await page.getByRole("heading",{name:"تسجيل الدخول"}).waitFor();
    await page.getByRole("button",{name:"English",exact:true}).click();
    await page.getByRole("heading",{name:"Sign in",exact:true}).waitFor();
    assert.equal(await page.locator("html").getAttribute("dir"), "ltr");
    await page.goto(base);
    await page.getByRole("heading",{name:"Sign in",exact:true}).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true);
    for (const lang of ["en","ar"]) {
      if (lang === "ar") await page.getByRole("button",{name:"العربية",exact:true}).click();
      await page.waitForFunction(expected => document.documentElement.lang === expected, lang);
      await page.waitForFunction(() => typeof window.renderElhelwERP === "function").catch(e => { throw Error(errors.join(" | ") || e.message); });
      await page.evaluate(async () => {
        const root = document.createElement("article");
        root.id = "supplier-fixture";
        document.body.append(root);
        const supplier = "المشتريات", product = "حفظ";
        const snapshot = {choices:{suppliers:[{id:"s1", label:supplier}],catalog:[{id:"i1",label:product}],
          quotes:[{supplier:"s1",item:"i1",name:product,price:12.5,unit:"KG"}]},
          permissions:["purchases.manage","purchases.catalog"],records:{},flow:{}};
        const client = {rpc:async (command,args) => {
          if (command === "elhelw_erp_workspace") return {data:snapshot};
          window.savedQuote = args;
          snapshot.choices.quotes[0].price = args.p_payload.price;
          return {data:{}};
        }};
        await window.renderElhelwERP(root,client,"test-actor","supplier_profiles");
      });
      const fixture = page.locator("#supplier-fixture");
      await fixture.getByRole("heading",{name:lang === "en" ? "Supplier profiles" : "ملفات الموردين",exact:true}).waitFor();
      await fixture.getByRole("button",{name:/المشتريات/}).click();
      await fixture.getByRole("heading",{name:"المشتريات",exact:true}).waitFor();
      await fixture.locator(".supplier-price-row strong").getByText("حفظ",{exact:true}).waitFor();
      await fixture.locator(".supplier-price-row button").click();
      await fixture.locator("input[name=price]").fill("18.75");
      await fixture.locator("button[type=submit]").click();
      await page.waitForFunction(() => window.savedQuote);
      const args = await page.evaluate(() => window.savedQuote);
      assert.equal(args.p_action,"supplier_quote");
      assert.equal(args.p_payload.supplier,"s1");
      assert.equal(args.p_payload.item,"i1");
      assert.equal(Number(args.p_payload.price),18.75);
      assert.equal(await page.evaluate(() => elhelwErrorMessage("الرصيد غير كافٍ للخامة المشتريات: المتاح 3 كجم والمطلوب 5 كجم")),
        lang === "en" ? "Insufficient stock for المشتريات: available 3 kg, required 5 kg" : "الرصيد غير كافٍ للخامة المشتريات: المتاح 3 كجم والمطلوب 5 كجم");
    }
    for (const variant of ["", ".en"]) {
      await page.goto(base + "/production-calculator/index" + variant + ".html");
      const html = await page.evaluate(async () => {
        applyCatalog({materials:[{id:"m",name:"حفظ"}],recipes:[{id:"r",name:"Home / الرئيسية"}],
          recipeItems:[{recipe_id:"r",raw_material_id:"m",output_kg_per_kg:1}]});
        document.getElementById("orderName").value = "المشتريات";
        document.getElementById("recipe_r").value = 2;
        calculate();
        const printed = new Promise(resolve => window.addEventListener("message", function receive(event) {
          if (event.data?.type === "elhelw-pc-print") {window.removeEventListener("message",receive);resolve(event.data.html);}
        }));
        await printResult();
        return printed;
      });
      assert.ok(html.includes("Home / الرئيسية") && html.includes("المشتريات") && html.includes("حفظ"));
      assert.ok(html.includes(variant ? 'lang="en" dir="ltr"' : 'lang="ar" dir="rtl"'));
    }
    assert.deepEqual(errors, []);
    console.log("Passed mobile language switching, persistence, supplier and item identity, price edits, service messages and bilingual print output.");
  } finally {
    if (browser) await browser.close();
    server.close();
  }
}
run().catch(error => { console.error(error); process.exitCode=1; });
