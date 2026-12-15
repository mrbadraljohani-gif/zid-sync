// ============================================================================
// G-OPTIONS-OWNER — «الخيارات» للمالك فقط: المدخل والصفحة **غير موجودين في الـDOM** لغيره (لا إخفاء ولا تعطيل).
//   لكل دور (admin · viewer · marketing · null=غير محمَّل) عند 1200 و390 (قائمة الجوال):
//     • صفر `.side-link[data-page="options"]` · صفر `#page-options` · صفر `#lowPriceInp`/`#settingsNote`
//     • لا زرّ/رابط آخر يفتحها: صفر `[onclick*="goPage('options')"]` وصفر `a[href="#options"]` في المستند
//     • الرابط المحفوظ `#options` ⇒ صفحة أخرى (لا options) · `goPage('options')` المباشر لا يركّبها
//     • «الزيادات المحفوظة» (owner فقط): صفر `#offsetsCard`/`#offBody`/`#offSearch`/`#offCount` ولا نصّها في المستند —
//       حتى بعد نداء `renderOffsetsList()` المباشر (لا يُنشئ شيئاً لغير المالك)
//   المالك: المدخل والصفحة مركّبان، ويُفتحان، وأزرار الإعدادات متزامنة مع opts.
//   تبدّل الحساب (مالك ⇒ admin): تُنزَع من الـDOM ولا تبقى الصفحة نشطة.
// --broken: mountOwnerOnly يركّب للجميع ⇒ المدخل يظهر لـadmin ⇒ يرسب.
// ============================================================================
import { readFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "node:http";
import puppeteer from "puppeteer-core";
const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const BROKEN = process.argv.includes("--broken");
let html = readFileSync(process.env.HTML_PATH || join(root, "index.html"), "utf8").replace(/\r\n/g, "\n");
if (BROKEN) {
  const ANCHOR = "function mountOwnerOnly() {\n  const own = isOwner();";
  if (!html.includes(ANCHOR)) { console.error("✗ (--broken) لم أجد mountOwnerOnly"); process.exit(2); }
  html = html.replace(ANCHOR, "function mountOwnerOnly() {\n  const own = true;");
}
function findChrome(){const c=[process.env.CHROME_PATH||"","/Applications/Google Chrome.app/Contents/MacOS/Google Chrome","/usr/bin/google-chrome-stable","/usr/bin/google-chrome"];for(const x of c)if(x&&existsSync(x))return x;for(const n of ["google-chrome-stable","google-chrome","chromium"])try{return execFileSync("bash",["-lc","command -v "+n]).toString().trim();}catch{}return"";}
const server = createServer((req, res) => {
  if ((req.url || "").startsWith("/version.txt")) { res.setHeader("Content-Type", "text/plain"); return res.end("test"); }
  res.setHeader("Content-Type", "text/html; charset=utf-8"); res.end(html);
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
const port = server.address().port;
const b = await puppeteer.launch({ executablePath: findChrome(), headless: "new", args: ["--no-sandbox"] });
const fails = [], pageErrors = [];

// نصّ الواجهة فقط: عُقد النصّ خارج <script>/<style> (body.textContent يشمل تعليقات السكربت فيكذب)
const UI_TEXT_FN = `window.uiText = re => { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, { acceptNode: n => /^(SCRIPT|STYLE)$/.test(n.parentNode.nodeName) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT }); for (let n; (n = w.nextNode());) if (re.test(n.nodeValue)) return true; return false; };`;
async function probe(role, width, hash) {
  const p = await b.newPage();
  p.on("pageerror", e => pageErrors.push(`[${role}@${width}] ` + String(e && e.message || e)));
  await p.setViewport({ width, height: 900, isMobile: width < 500, hasTouch: width < 500 });
  await p.setRequestInterception(true);
  p.on("request", r => { const u = r.url(); if (u.startsWith("http://127.0.0.1:" + port)) return r.continue(); if (/^https?:/.test(u)) return r.abort(); r.continue(); });
  await p.goto("http://127.0.0.1:" + port + "/" + (hash || ""), { waitUntil: "load" });
  await p.evaluate(UI_TEXT_FN);
  const out = await p.evaluate(async (role) => {
    const lo = document.getElementById("loginOverlay"); if (lo) lo.style.display = "none";
    myRole = role; applyRoleUI(); routeFromHash();
    try { if (typeof toggleSidebar === "function" && innerWidth < 500) toggleSidebar(); } catch (e) {}   // قائمة الجوال مفتوحة
    const count = sel => document.querySelectorAll(sel).length;
    const r = {
      link: count('.side-link[data-page="options"]'),
      page: count("#page-options"),
      inputs: count("#lowPriceInp, #lowQtyInp, #settingsNote, #offsetsCard"),
      opener: count(`[onclick*="goPage('options')"], [onclick*='goPage("options")'], a[href="#options"]`),
      navText: [...document.querySelectorAll("#sidebar .side-link")].some(a => /الخيارات/.test(a.textContent)),
      active: (document.querySelector(".page.active") || {}).id || "",
    };
    try { if (typeof renderOffsetsList === "function") renderOffsetsList(); } catch (e) {}   // نداء مباشر لا يُنشئ القائمة
    r.offsets = count("#offsetsCard, #offBody, #offSearch, #offCount");
    r.offsetsText = uiText(/الزيادات المحفوظة/);
    goPage("options");   // نداء مباشر (كأنه من الكونسول/زرّ قديم) لا يركّبها لغير المالك
    r.afterDirect = { page: count("#page-options"), active: (document.querySelector(".page.active") || {}).id || "" };
    return r;
  }, role);
  await p.close();
  return out;
}

// غير المالك — كل الأدوار ＋ غير المحمَّل، بعرضين، ومع الرابط المحفوظ #options
for (const role of ["admin", "viewer", "marketing", null]) {
  for (const width of [1200, 390]) {
    const r = await probe(role, width, "#options");
    const tag = `[${role}@${width}]`;
    if (r.link) fails.push(`${tag} مدخل «الخيارات» موجود في الـDOM (${r.link})`);
    if (r.page) fails.push(`${tag} #page-options موجود في الـDOM`);
    if (r.inputs) fails.push(`${tag} عناصر الإعدادات موجودة في الـDOM (${r.inputs})`);
    if (r.opener) fails.push(`${tag} زرّ/رابط آخر يفتح «الخيارات» (${r.opener})`);
    if (r.navText) fails.push(`${tag} نصّ «الخيارات» في قائمة التنقّل`);
    if (r.offsets) fails.push(`${tag} «الزيادات المحفوظة» موجودة في الـDOM (${r.offsets} عنصر)`);
    if (r.offsetsText) fails.push(`${tag} نصّ «الزيادات المحفوظة» ظاهر في المستند`);
    if (r.active === "page-options") fails.push(`${tag} الرابط المحفوظ #options فتح الصفحة`);
    if (r.afterDirect.page || r.afterDirect.active === "page-options") fails.push(`${tag} goPage('options') المباشر ركّبها/فتحها`);
  }
}

// المالك: مركّبة وتُفتح ＋ تبدّل الحساب يُنزعها
{
  const p = await b.newPage();
  p.on("pageerror", e => pageErrors.push("[owner] " + String(e && e.message || e)));
  await p.setViewport({ width: 1200, height: 900 });
  await p.setRequestInterception(true);
  p.on("request", r => { const u = r.url(); if (u.startsWith("http://127.0.0.1:" + port)) return r.continue(); if (/^https?:/.test(u)) return r.abort(); r.continue(); });
  await p.goto("http://127.0.0.1:" + port + "/#options", { waitUntil: "load" });
  await p.evaluate(UI_TEXT_FN);
  const o = await p.evaluate(() => {
    const lo = document.getElementById("loginOverlay"); if (lo) lo.style.display = "none";
    myRole = "owner"; opts.lowPrice = 400; applyRoleUI(); routeFromHash();
    const r = {
      link: document.querySelectorAll('.side-link[data-page="options"]').length,
      page: document.querySelectorAll("#page-options").length,
      active: (document.querySelector(".page.active") || {}).id || "",
      inp: (document.getElementById("lowPriceInp") || {}).value,
      chipOn: !!document.querySelector('.chip[data-group="price"][data-v="incl"].on'),
      offsets: document.querySelectorAll("#offsetsCard, #offBody, #offSearch, #offCount").length,
      offsetsText: uiText(/الزيادات المحفوظة/),
    };
    applyRoleUI(); r.idempotent = document.querySelectorAll('.side-link[data-page="options"]').length + document.querySelectorAll("#page-options").length;
    myRole = "admin"; applyRoleUI();   // تبدّل الحساب
    r.afterSwitch = { link: document.querySelectorAll('.side-link[data-page="options"]').length, page: document.querySelectorAll("#page-options").length, active: (document.querySelector(".page.active") || {}).id || "", offsets: document.querySelectorAll("#offsetsCard, #offBody, #offSearch, #offCount").length };
    return r;
  });
  await p.close();
  if (o.link !== 1 || o.page !== 1) fails.push(`[owner] المدخل/الصفحة غير مركّبين (link=${o.link} page=${o.page})`);
  if (o.active !== "page-options") fails.push(`[owner] #options لم يفتح الصفحة (active=${o.active})`);
  if (o.inp !== "400" || !o.chipOn) fails.push(`[owner] الإعدادات غير متزامنة مع opts بعد التركيب (inp=${o.inp} chip=${o.chipOn})`);
  if (o.offsets !== 4 || !o.offsetsText) fails.push(`[owner] «الزيادات المحفوظة» غير مركّبة للمالك (عناصر=${o.offsets} نصّ=${o.offsetsText})`);
  if (o.afterSwitch.offsets) fails.push(`[owner⇒admin] «الزيادات المحفوظة» بقيت في الـDOM بعد تبدّل الحساب (${o.afterSwitch.offsets})`);
  if (o.idempotent !== 2) fails.push(`[owner] إعادة applyRoleUI كرّرت التركيب (${o.idempotent} بدل 2)`);
  if (o.afterSwitch.link || o.afterSwitch.page) fails.push(`[owner⇒admin] لم تُنزَع من الـDOM بعد تبدّل الحساب`);
  if (!o.afterSwitch.active || o.afterSwitch.active === "page-options") fails.push(`[owner⇒admin] لا صفحة نشطة صالحة بعد النزع (${o.afterSwitch.active})`);
}
await b.close(); server.close();
if (pageErrors.length) fails.push("أخطاء JS: " + pageErrors.slice(0, 3).join(" | "));

if (BROKEN) {
  if (fails.some(f => f.includes("[admin@"))) { console.log("✅ (--broken) G-OPTIONS-OWNER مسك التركيب لغير المالك: " + fails[0]); process.exit(0); }
  console.error("✗ (--broken) لم يرسب رغم تركيب «الخيارات» للجميع — لا أسنان."); process.exit(1);
}
if (fails.length) { console.error("✗ G-OPTIONS-OWNER:\n  " + fails.join("\n  ")); process.exit(1); }
console.log("✅ G-OPTIONS-OWNER: «الخيارات» غير موجودة في الـDOM لـadmin/viewer/marketing/غير المحمَّل (@1200 و@390 ＋ #options ＋ goPage المباشر) · «الزيادات المحفوظة» غائبة عن الـDOM لغير المالك (حتى بعد renderOffsetsList المباشر) وحاضرة للمالك · مركّبة للمالك ومتزامنة · تُنزَع عند تبدّل الحساب.");
