// ============================================================================
// G-ZID-PUSH — «اعتمد للإرسال إلى زد»: الدفعة المكتوبة في صندوق الإرسال == ما في الملفّين بالقيمة، وبصمّاماتهما.
//   يشغّل run() الحقيقية ثم approveZidPush() على تجهيزة: AB0 كمية فقط · PC كمية＋سعر · RP كمية＋إعادة نشر.
//     ① الأصناف بالقيمة: كمية من ملف الكميات · سعر/نشر **فقط حيث تغيّر** عن الأصل · 🚫 لا sale_price ولا مفتاح زائد
//     ② المالك: تأكيد بالأعداد ⇒ rpc واحد بالأصناف نفسها ⇒ سطر الحالة «بانتظار الإرسال»
//     ③ viewer/marketing: لا rpc والصندوق مخفيّ · admin مسموح
//     ④ لا دفعة صالحة (بلا تشغيل · إعدادات ناقصة · بلا اتصال) ⇒ لا rpc
//     ⑤ إلغاء التأكيد ⇒ لا rpc · صمّام التصفير يُلغى ⇒ لا rpc
//     ⑥ موقع لم يُرفع اليوم ⇒ التأكيد يذكره بالاسم · تعذّر جلب الرفعات ⇒ لا rpc
//     ⑦ فشل rpc ⇒ توست فشل لا نجاح
// --broken: يُسقط شرط «السعر تغيّر عن الأصل» ⇒ RP يُرسَل بسعر لم يتغيّر ⇒ يرسب.
// --broken-gate: يُسقط فحص الدور ⇒ viewer يكتب ⇒ يرسب.
// ============================================================================
import { readFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const BROKEN = process.argv.includes("--broken"), BROKEN_GATE = process.argv.includes("--broken-gate");
let html = readFileSync(process.env.HTML_PATH || join(root, "index.html"), "utf8").replace(/\r\n/g, "\n");
if (BROKEN) {
  const A = ' && String(pv) !== String(o[iP]) && Number(pv) > 0) get(sku).price';
  if (!html.includes(A)) { console.error("✗ (--broken) لم أجد شرط تغيّر السعر في buildZidPushItems"); process.exit(2); }
  html = html.replace(A, ' && Number(pv) > 0) get(sku).price');
}
if (BROKEN_GATE) {
  const A = '  if (!canPushZid()) { showToast("🔒 اعتماد الإرسال إلى زد للمالك والمشرف فقط"); return; }';
  if (!html.includes(A)) { console.error("✗ (--broken-gate) لم أجد فحص الدور في approveZidPush"); process.exit(2); }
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
await p.setRequestInterception(true);
p.on("request", r => { const u = r.url(); if (u.startsWith("http://127.0.0.1:" + port)) return r.continue(); if (/^https?:/.test(u)) return r.abort(); r.continue(); });
await p.goto("http://127.0.0.1:" + port + "/", { waitUntil: "load" });

const res = await p.evaluate(async () => {
  const out = {};
  const HEADER = ["sku", "name_ar", "name_en", "quantity", "price", "barcode", "sale_price", "published", "has_variants", "parent_ref"];
  const Z = (sku, qty, price, o = {}) => [sku, "زد " + sku, "en " + sku, qty, price, "", "", o.pub || "Yes", "No", ""];
  const WH = (code, qty, incl) => ({ "رقم الصنف": code, "الكمية": qty, "سعر البيع شامل الضريبة": incl, "سعر البيع قبل الضريبة": incl, "اسم الصنف": "مخزن " + code, "باركود المستودع": "" });
  const mk = () => { const c = { select() { return c; }, delete() { return c; }, upsert: async () => ({ error: null }), insert: async () => ({ error: null }), eq: async () => ({ error: null }), in: async () => ({ error: null }), order() { return c; }, range: async () => ({ data: [], error: null }) }; return c; };
  const confirms = []; let confirmAnswer = () => true;
  window.confirm = m => { confirms.push(String(m)); return confirmAnswer(String(m)); };
  const toasts = []; const _st = showToast; showToast = m => { toasts.push(String(m)); try { _st(m); } catch (e) {} };
  sb = { from: mk, auth: { getSession: async () => ({ data: { session: null } }) } };
  dbOnline = true; myRole = "owner"; histIncomplete = false; zidSyncedAt = 1700000000000;
  window.XLSX = { utils: { aoa_to_sheet: () => ({}), book_new: () => ({}), book_append_sheet: () => {}, sheet_to_json: () => [] }, write: () => new Uint8Array(0), read: () => ({}) };
  try { URL.createObjectURL = () => "blob:x"; } catch (e) {}
  db.settings = { async getAll() { return [
    { key: "low_price", value: { v: 400 } }, { key: "low_qty", value: { v: 3 } }, { key: "price_basis", value: { v: "incl" } },
    { key: "lowzero", value: { v: "on" } }, { key: "split", value: { v: "equal" } } ]; }, async set() {} };
  await loadAppSettingsFromDB();
  const calls = []; let latest = null, rpcFail = false;
  db.outbox = {
    async submit(items, note) { if (rpcFail) throw new Error("permission denied"); calls.push({ items: JSON.parse(JSON.stringify(items)), note });
      latest = { id: "b1", status: "pending", item_count: items.length, qty_count: items.filter(x => "qty" in x).length, price_count: items.filter(x => "price" in x).length, publish_count: items.filter(x => "published" in x).length, created_at: new Date().toISOString() };
      return { batch_id: "b1", items: items.length, replaced_pending: 0 }; },
    async latest() { return latest; },
  };
  invBranches = [{ id: "br1", name: "العزيزية" }];
  let upsFail = false, upsToday = true;
  db.sales.uploads = async () => { if (upsFail) throw new Error("net"); const t = new Date(Date.now() - (upsToday ? 60e3 : 30 * 3600e3)).toISOString(); return [{ location: "wh", captured_at: new Date().toISOString() }, { location: "br1", captured_at: t }]; };
  const setFixture = () => {
    stData = { sheetName: "P", header: HEADER, rows: [HEADER, Z("AB0", "3", "500"), Z("PC", "5", "100"), Z("RP", "5", "100", { pub: "No" })] };
    whRows = [WH("AB0", 9, 500), WH("PC", 9, 150), WH("RP", 9, 100)];
    lastMerge = { unified: ["AB0", "PC", "RP"].map(c => ({ code: c })), noPrice: [] };
    manualMap = {}; matchedHistory = new Set(); waitingSet = new Set();
  };
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const boxState = () => ({ shown: document.getElementById("zidPushBox").style.display !== "none", note: document.getElementById("zidPushNote").textContent });

  // ④-أ بلا تشغيل
  await approveZidPush(); out.noRun = { calls: calls.length, toast: toasts[toasts.length - 1] || "" };
  setFixture(); run(false); await wait(120);
  out.qtyRows = lastQtyRows.slice(1).map(r => [String(r[0]), Number(r[3])]);
  out.items = buildZidPushItems(lastQtyRows, lastPriceRows, lastPriceOrig);
  out.boxOwner = boxState();
  // ② المالك
  confirms.length = 0; await approveZidPush(); await wait(60);
  out.owner = { calls: calls.length, sent: calls[0] && calls[0].items, confirm: confirms[confirms.length - 1] || "", box: boxState(), toast: toasts[toasts.length - 1] || "" };
  // ⑤ إلغاء التأكيد
  let n = calls.length; confirmAnswer = () => false; await approveZidPush(); out.cancel = calls.length - n; confirmAnswer = () => true;
  // ⑤ صمّام التصفير يُلغى
  n = calls.length; const zr = lastZeroRatio; lastZeroRatio = Object.assign({}, zr, { exact: 90, pct: 90 }); confirms.length = 0;
  confirmAnswer = m => !/نسبة التصفير/.test(m); await approveZidPush();
  out.zeroGate = { calls: calls.length - n, asked: confirms.some(m => /نسبة التصفير/.test(m)) }; lastZeroRatio = zr; confirmAnswer = () => true;
  // ⑥ موقع لم يُرفع اليوم
  n = calls.length; upsToday = false; confirms.length = 0; await approveZidPush();
  out.stale = { calls: calls.length - n, confirm: confirms[confirms.length - 1] || "", note: calls[calls.length - 1] && calls[calls.length - 1].note }; upsToday = true;
  n = calls.length; upsFail = true; await approveZidPush(); out.upsFail = { calls: calls.length - n, toast: toasts[toasts.length - 1] || "" }; upsFail = false;
  // ⑦ فشل rpc
  n = calls.length; rpcFail = true; await approveZidPush(); out.rpcFail = { calls: calls.length - n, toast: toasts[toasts.length - 1] || "" }; rpcFail = false;
  // ④ إعدادات ناقصة · بلا اتصال
  n = calls.length; settingsIncomplete = true; await approveZidPush(); out.settings = calls.length - n; settingsIncomplete = false;
  n = calls.length; dbOnline = false; await approveZidPush(); out.offline = calls.length - n; dbOnline = true;
  // ③ الأدوار
  out.roles = {};
  for (const role of ["viewer", "marketing", "admin"]) { myRole = role; n = calls.length; await approveZidPush(); await renderZidPush(); out.roles[role] = { calls: calls.length - n, box: boxState().shown }; }
  myRole = "owner";
  // حالات سطر الحالة
  out.notes = {};
  for (const stt of ["running", "done", "failed", "expired"]) { latest = { status: stt, item_count: 3, qty_count: 3, price_count: 1, publish_count: 1, created_at: new Date().toISOString(), finished_at: new Date().toISOString(), done_count: 2, failed_count: 1 }; await renderZidPush(); out.notes[stt] = boxState().note; }
  db.outbox.latest = async () => { throw new Error("relation does not exist"); }; await renderZidPush(); out.missingTable = boxState().shown;
  return out;
});
await b.close(); server.close();

const fails = [];
const by = Object.fromEntries((res.items || []).map(x => [x.sku, x]));
const keysOk = (res.items || []).every(x => Object.keys(x).every(k => ["sku", "qty", "price", "published"].includes(k)));
if (!(res.qtyRows.length === 3)) fails.push("التجهيزة: ملف الكميات ليس 3 صفوف: " + JSON.stringify(res.qtyRows));
if (!(res.items.length === 3 && keysOk)) fails.push("① عدد/مفاتيح الأصناف: " + JSON.stringify(res.items));
if (!(by.AB0 && by.AB0.qty === 9 && !("price" in by.AB0) && !("published" in by.AB0))) fails.push("① AB0 (كمية فقط): " + JSON.stringify(by.AB0));
if (!(by.PC && by.PC.qty === 9 && by.PC.price === 150 && !("published" in by.PC))) fails.push("① PC (كمية＋سعر): " + JSON.stringify(by.PC));
if (!(by.RP && by.RP.qty === 9 && by.RP.published === true && !("price" in by.RP))) fails.push("① RP (كمية＋نشر، بلا سعر — لم يتغيّر): " + JSON.stringify(by.RP));
if (!(res.noRun.calls === 0 && /طابق وأنشئ/.test(res.noRun.toast))) fails.push("④ بلا تشغيل: " + JSON.stringify(res.noRun));
if (!(res.owner.calls === 1 && JSON.stringify(res.owner.sent) === JSON.stringify(res.items))) fails.push("② المالك: rpc ليس واحداً بالأصناف نفسها: " + JSON.stringify(res.owner.sent));
if (!/الأصناف: 3/.test(res.owner.confirm) || !/كميات: 3 · أسعار: 1 · نشر: 1/.test(res.owner.confirm)) fails.push("② التأكيد بلا الأعداد: " + res.owner.confirm.slice(0, 120));
if (/لم تُرفع اليوم/.test(res.owner.confirm)) fails.push("② تحذير «لم تُرفع اليوم» ظهر والمواقع مرفوعة");
if (!(res.owner.box.shown && /بانتظار الإرسال: 3 صنفاً \(كميات 3 · أسعار 1 · نشر 1\)/.test(res.owner.box.note))) fails.push("② سطر الحالة: " + JSON.stringify(res.owner.box));
if (!/اعتُمدت للإرسال: 3/.test(res.owner.toast)) fails.push("② توست النجاح: " + res.owner.toast);
if (res.cancel !== 0) fails.push("⑤ إلغاء التأكيد كتب");
if (!(res.zeroGate.asked && res.zeroGate.calls === 0)) fails.push("⑤ صمّام التصفير: " + JSON.stringify(res.zeroGate));
if (!(res.stale.calls === 1 && /لم تُرفع اليوم: العزيزية/.test(res.stale.confirm) && /العزيزية/.test(res.stale.note || ""))) fails.push("⑥ موقع قديم: " + JSON.stringify({ c: res.stale.calls, n: res.stale.note, m: res.stale.confirm.slice(0, 160) }));
if (!(res.upsFail.calls === 0 && /لم تُعتمد/.test(res.upsFail.toast))) fails.push("⑥ تعذّر جلب الرفعات: " + JSON.stringify(res.upsFail));
if (!(res.rpcFail.calls === 0 && /لم تُعتمد الدفعة/.test(res.rpcFail.toast) && !/✓/.test(res.rpcFail.toast))) fails.push("⑦ فشل rpc: " + JSON.stringify(res.rpcFail));
if (res.settings !== 0 || res.offline !== 0) fails.push("④ إعدادات ناقصة/بلا اتصال كتب: " + res.settings + "/" + res.offline);
if (res.roles.viewer.calls !== 0 || res.roles.viewer.box) fails.push("③ viewer: " + JSON.stringify(res.roles.viewer));
if (res.roles.marketing.calls !== 0 || res.roles.marketing.box) fails.push("③ marketing: " + JSON.stringify(res.roles.marketing));
if (!(res.roles.admin.calls === 1 && res.roles.admin.box)) fails.push("③ admin غير مسموح: " + JSON.stringify(res.roles.admin));
if (!/جارٍ الإرسال/.test(res.notes.running) || !/أُرسلت آخر دفعة/.test(res.notes.done) || !/نجح 2 · فشل 1/.test(res.notes.failed) || !/انتهت صلاحية/.test(res.notes.expired)) fails.push("حالات السطر: " + JSON.stringify(res.notes));
if (res.missingTable !== false) fails.push("الجدول غائب: الصندوق ظاهر");
if (pageErrors.length) fails.push("أخطاء JS: " + pageErrors.slice(0, 3).join(" | "));

if (BROKEN) {
  if (fails.some(x => x.startsWith("① RP"))) { console.log("✅ (--broken) G-ZID-PUSH مسك سعراً لم يتغيّر: " + fails.find(x => x.startsWith("① RP"))); process.exit(0); }
  console.error("✗ (--broken) لم يرسب — لا أسنان.\n  " + fails.join("\n  ")); process.exit(1);
}
if (BROKEN_GATE) {
  if (fails.some(x => x.startsWith("③ viewer"))) { console.log("✅ (--broken-gate) G-ZID-PUSH مسك كتابة viewer: " + fails.find(x => x.startsWith("③ viewer"))); process.exit(0); }
  console.error("✗ (--broken-gate) لم يرسب — لا أسنان.\n  " + fails.join("\n  ")); process.exit(1);
}
if (fails.length) { console.error("✗ G-ZID-PUSH:\n  " + fails.join("\n  ")); process.exit(1); }
console.log("✅ G-ZID-PUSH: الدفعة == الملفّان بالقيمة (كمية · سعر/نشر حيث تغيّرا فقط) · المالك/المشرف يعتمدان بتأكيد بالأعداد · viewer/marketing محجوبان · لا دفعة بلا تشغيل/إعدادات/اتصال · الإلغاء وصمّام التصفير يمنعان · موقع قديم يُذكر بالاسم · فشل الكتابة لا يُعلن نجاحاً.");
