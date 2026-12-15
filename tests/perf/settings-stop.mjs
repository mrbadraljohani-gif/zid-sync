// ============================================================================
// G-SETTINGS-STOP — فشل تحميل app_settings ⇒ توقّف كامل (قرار بدر): لا مطابقة ولا ملفّ، ولا قيمة من الجهاز
//   ولا قيمة افتراضيّة. يشغّل run() الحقيقية على تجهيزة تُنتج ملفّين عادةً (نفس تجهيزة G-RUN-LOG):
//     ⓪ الضابط: التحميل ناجح ⇒ run يبني الملفّين (qty>0) ⇒ التجهيزة صالحة فعلاً (لا نجاح فارغ)
//     ① الفشل (getAll يرمي): settingsIncomplete · run لا يبني شيئاً (lastQtyRows/lastPriceRows/lastRunSummary null)
//        · رسالة «تعذّر تحميل إعدادات المطابقة المشتركة» · dlQty/dlPrice بلا href ومعطّلان · XLSX.write = 0
//        · downloadSelected/downloadOne (ملفّات التجربة) محجوبان ⇒ XLSX.write = 0
//     ② مفتاح ناقص (4 من 5) ⇒ توقّف (لا إكمال بقيمة افتراضيّة)
//     ③ قيمة غير صالحة (low_price="abc") ⇒ توقّف
//     ④ نافذة التحميل: loadMappingsFromDB بدأ ولم تُحمَّل الإعدادات بعد ⇒ run محجوب (لا تعمل الأداة بقيم الجهاز)
//     ⑤ الإقلاع لا يقرأ الإعدادات الخمسة من localStorage (600 محفوظة ⇒ opts.lowPrice ليست 600)
//     ⑥ الكتابة في وضع الفشل مرفوضة بلا localStorage بديل
// --broken: يزيل بوّابة settingsIncomplete من run ⇒ الملفّان يُبنيان رغم الفشل ⇒ يرسب.
// ============================================================================
import { readFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const BROKEN = process.argv.includes("--broken");
let html = readFileSync(process.env.HTML_PATH || join(root, "index.html"), "utf8").replace(/\r\n/g, "\n");
if (BROKEN) {
  const A = '  if (settingsIncomplete) { showSettingsIncomplete(); setBusy("result", false); setBusy("runBtn", false); return; }';
  if (!html.includes(A)) { console.error("✗ (--broken) لم أجد بوّابة settingsIncomplete في run"); process.exit(2); }
  html = html.replace(A, "");
}
function findChrome(){const c=[process.env.CHROME_PATH||"","/Applications/Google Chrome.app/Contents/MacOS/Google Chrome","/usr/bin/google-chrome-stable","/usr/bin/google-chrome"];for(const x of c)if(x&&existsSync(x))return x;for(const n of ["google-chrome-stable","google-chrome","chromium"])try{return execFileSync("bash",["-lc","command -v "+n]).toString().trim();}catch{}return"";}
const server = createServer((req, res) => {
  if ((req.url || "").startsWith("/version.txt")) { res.setHeader("Content-Type", "text/plain"); return res.end("test"); }
  res.setHeader("Content-Type", "text/html; charset=utf-8"); res.end(html);
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
const port = server.address().port;
const b = await puppeteer.launch({ executablePath: findChrome(), headless: "new", args: ["--no-sandbox"] });
const p = await b.newPage();
const pageErrors = [];
p.on("pageerror", e => pageErrors.push(String(e && e.message || e)));
// ⑤ «جهاز» بإعدادات قديمة مختلفة قبل الإقلاع
await p.evaluateOnNewDocument(() => { try { localStorage.setItem("zid-options-v1", JSON.stringify({ lowPrice: 600, lowQty: 9, price: "excl", lowzero: "off", split: "full" })); } catch {} });
await p.setRequestInterception(true);
p.on("request", r => { const u = r.url(); if (u.startsWith("http://127.0.0.1:" + port)) return r.continue(); if (/^https?:/.test(u)) return r.abort(); r.continue(); });
await p.goto("http://127.0.0.1:" + port + "/", { waitUntil: "load" });

const res = await p.evaluate(async () => {
  const out = {};
  out.boot = { lowPrice: opts.lowPrice, lowQty: opts.lowQty, price: opts.price, lowzero: opts.lowzero, split: opts.split };
  const HEADER = ["sku", "name_ar", "name_en", "quantity", "price", "barcode", "sale_price", "published", "has_variants", "parent_ref"];
  const Z = (sku, qty, price, o = {}) => [sku, "زد " + sku, "en " + sku, qty, price, "", "", o.pub || "Yes", "No", ""];
  const WH = (code, qty, incl) => ({ "رقم الصنف": code, "الكمية": qty, "سعر البيع شامل الضريبة": incl, "سعر البيع قبل الضريبة": incl, "اسم الصنف": "مخزن " + code, "باركود المستودع": "" });
  const mk = () => { const c = { select() { return c; }, delete() { return c; }, upsert: async () => ({ error: null }), insert: async () => ({ error: null }), eq: async () => ({ error: null }), in: async () => ({ error: null }), order() { return c; }, range: async () => ({ data: [], error: null }) }; return c; };
  window.confirm = () => true;
  sb = { from: mk, auth: { getSession: async () => ({ data: { session: null } }) } };
  dbOnline = true; myRole = "owner"; histIncomplete = false; zidSyncedAt = 1700000000000;
  let writes = 0;
  window.XLSX = { utils: { aoa_to_sheet: () => ({}), book_new: () => ({}), book_append_sheet: () => {}, sheet_to_json: () => [] }, write: () => { writes++; return new Uint8Array(0); }, read: () => ({}) };
  try { URL.createObjectURL = () => "blob:x"; } catch (e) {}
  HTMLAnchorElement.prototype.click = function () {};   // لا تنزيل فعليّ
  const setFixture = () => {
    stData = { sheetName: "P", header: HEADER, rows: [HEADER, Z("AB0", "3", "500"), Z("PC", "5", "100"), Z("RP", "5", "100", { pub: "No" })] };
    whRows = [WH("AB0", 9, 500), WH("PC", 9, 150), WH("RP", 9, 100)];
    lastMerge = { unified: ["AB0", "PC", "RP"].map(c => ({ code: c })), noPrice: [] };
    manualMap = {}; matchedHistory = new Set(); waitingSet = new Set();
  };
  const ROWS5 = () => [
    { key: "low_price", value: { v: 400 } }, { key: "low_qty", value: { v: 3 } }, { key: "price_basis", value: { v: "incl" } },
    { key: "lowzero", value: { v: "on" } }, { key: "split", value: { v: "equal" } },
  ];
  const state = () => ({
    qty: lastQtyRows ? lastQtyRows.length : null, price: lastPriceRows ? lastPriceRows.length : null, summary: lastRunSummary,
    msg: (document.getElementById("verifyMsg") || {}).textContent || "",
    dlQty: { href: document.getElementById("dlQty").getAttribute("href"), disabled: document.getElementById("dlQty").classList.contains("disabled") },
    dlPrice: { href: document.getElementById("dlPrice").getAttribute("href"), disabled: document.getElementById("dlPrice").classList.contains("disabled") },
    incomplete: settingsIncomplete, source: settingsSource,
  });

  // ⓪ الضابط
  db.settings = { async getAll() { return ROWS5(); }, async set() {} };
  await loadAppSettingsFromDB();
  setFixture(); writes = 0;
  run(false); await new Promise(r => setTimeout(r, 80));
  out.control = state(); out.control.writes = writes;

  // ① الفشل الكامل
  db.settings.getAll = async () => { const e = new Error('relation "public.app_settings" does not exist'); e.code = "42P01"; throw e; };
  await loadAppSettingsFromDB();
  setFixture(); lastQtyRows = null; lastPriceRows = null; lastRunSummary = null; writes = 0;
  document.getElementById("dlQty").setAttribute("href", "blob:stale"); document.getElementById("dlQty").classList.remove("disabled");
  run(false); await new Promise(r => setTimeout(r, 80));
  out.fail = state(); out.fail.writes = writes;
  // ملفّات التجربة (من آخر تشغيل مكتمل — نعيد ملأها لنتأكّد أن الحجب لا يعتمد على فراغها)
  lastQtyRows = [["sku", "name_ar", "name_en", "q"], ["PC", "", "", 9]]; lastPriceRows = [];
  try { testSelected = new Set(["PC"]); } catch (e) {}
  writes = 0;
  try { downloadSelected(); } catch (e) {}
  try { downloadOne("PC"); } catch (e) {}
  out.fail.testWrites = writes;
  // ⑥ الكتابة مرفوضة بلا localStorage بديل
  const locBefore = localStorage.getItem(OPT_KEY);
  out.fail.saveRefused = (await saveSharedSetting("lowPrice", 777)) === false && opts.lowPrice !== 777 && localStorage.getItem(OPT_KEY) === locBefore;

  // ② مفتاح ناقص
  db.settings.getAll = async () => ROWS5().filter(r => r.key !== "split");
  await loadAppSettingsFromDB();
  setFixture(); lastQtyRows = null; run(false);
  out.missingKey = { incomplete: settingsIncomplete, qty: lastQtyRows ? lastQtyRows.length : null };

  // ③ قيمة غير صالحة
  db.settings.getAll = async () => ROWS5().map(r => r.key === "low_price" ? { key: "low_price", value: { v: "abc" } } : r);
  await loadAppSettingsFromDB();
  setFixture(); lastQtyRows = null; run(false);
  out.badValue = { incomplete: settingsIncomplete, qty: lastQtyRows ? lastQtyRows.length : null };

  // ④ نافذة التحميل: جلسة جديدة لم تُحمَّل إعداداتها بعد
  settingsSource = "local"; settingsIncomplete = false;
  let release; const gate = new Promise(r => { release = r; });
  db.mappings = { async getAll() { await gate; throw new Error("stop-here"); } };
  const pending = loadMappingsFromDB();
  setFixture(); lastQtyRows = null; run(false);
  out.window = { incomplete: settingsIncomplete, qty: lastQtyRows ? lastQtyRows.length : null };
  release(); await pending.catch(() => {});
  return out;
});
await b.close(); server.close();

const fails = [];
const c = res.control, f = res.fail;
if (res.boot.lowPrice === 600 || res.boot.price === "excl" || res.boot.split === "full" || res.boot.lowQty === 9 || res.boot.lowzero === "off") fails.push("⑤ الإقلاع قرأ إعدادات الجهاز من localStorage: " + JSON.stringify(res.boot));
if (!(c.qty > 1 && c.incomplete === false && c.source === "db")) fails.push("⓪ الضابط: التحميل الناجح لم يُنتج ملف كميات (qty=" + c.qty + ") — التجهيزة لا تثبت شيئاً");
if (!c.dlQty.href) fails.push("⓪ الضابط: زرّ ملف الكميات بلا href بعد تشغيل ناجح");
if (!(f.incomplete === true && f.source === "missing")) fails.push("① الفشل لم يضبط settingsIncomplete/missing: " + JSON.stringify({ i: f.incomplete, s: f.source }));
if (f.qty !== null || f.price !== null || f.summary !== null) fails.push("① run بنى ملفّات رغم فشل التحميل: qty=" + f.qty + " price=" + f.price + " summary=" + (f.summary ? "موجود" : "null"));
if (!/تعذّر تحميل «إعدادات المطابقة المشتركة»/.test(f.msg)) fails.push("① لا رسالة توقّف واضحة: «" + f.msg.slice(0, 80) + "»");
if (f.dlQty.href || !f.dlQty.disabled || f.dlPrice.href || !f.dlPrice.disabled) fails.push("① زرّا التنزيل غير معطّلين: " + JSON.stringify({ q: f.dlQty, p: f.dlPrice }));
if (f.writes !== 0) fails.push("① كُتب ملفّ أثناء run الفاشل (XLSX.write=" + f.writes + ")");
if (f.testWrites !== 0) fails.push("① ملفّات التجربة (downloadSelected/downloadOne) كتبت رغم الفشل (XLSX.write=" + f.testWrites + ")");
if (!f.saveRefused) fails.push("⑥ تغيير الإعداد في وضع الفشل لم يُرفض/كُتب في localStorage");
if (!(res.missingKey.incomplete && res.missingKey.qty === null)) fails.push("② مفتاح ناقص لم يُوقف: " + JSON.stringify(res.missingKey));
if (!(res.badValue.incomplete && res.badValue.qty === null)) fails.push("③ قيمة غير صالحة لم تُوقف: " + JSON.stringify(res.badValue));
if (!(res.window.incomplete && res.window.qty === null)) fails.push("④ نافذة التحميل: run عمل قبل تحميل الإعدادات: " + JSON.stringify(res.window));
if (pageErrors.length) fails.push("أخطاء JS: " + pageErrors.slice(0, 3).join(" | "));

if (BROKEN) {
  if (fails.some(x => x.startsWith("①"))) { console.log("✅ (--broken) G-SETTINGS-STOP مسك التشغيل رغم الفشل: " + fails.find(x => x.startsWith("①"))); process.exit(0); }
  console.error("✗ (--broken) لم يرسب رغم إزالة البوّابة — لا أسنان."); process.exit(1);
}
if (fails.length) { console.error("✗ G-SETTINGS-STOP:\n  " + fails.join("\n  ")); process.exit(1); }
console.log(`✅ G-SETTINGS-STOP: الضابط يبني ملف كميات (${c.qty} صفّاً) · فشل التحميل ⇒ صفر ملفّ (run · زرّا التنزيل · ملفّات التجربة) ＋ رسالة توقّف · مفتاح ناقص/قيمة شاذّة/نافذة التحميل ⇒ توقّف · الإقلاع لا يقرأ إعدادات الجهاز · لا كتابة بديلة.`);
