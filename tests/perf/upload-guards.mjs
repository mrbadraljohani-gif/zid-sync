// ============================================================================
// G-UPLOAD-GUARDS — حراسات حادثة 2026-12-26 (تصدير زد رُفع في خانة المستودع):
//   ١ ملف زد في خانة مخزن (مستودع/فرع) ⇒ رفض قبل أي اعتماد أو كتابة ＋ تسجيل upload_rejected.
//   ٢ خانة زد تقبل «تصدير المنتجات» الكامل فقط (أعمدة جوهريّة ＋ ≥60 عموداً) — ملف الكميات/المخزن يُرفض.
//   ٣ صمّام حذف المرآة: حذف >5% (وأرضية 10) ⇒ تأكيد؛ الإلغاء لا يكتب شيئاً ويعيد بيانات زد السابقة.
//   ٤ صمّام العودة الجماعيّة من «غير متوفر»: >20% (وأرضية 20) ⇒ تأكيد؛ الإلغاء لا يحذف محلياً ولا من القاعدة.
// يفحص السلوك على المسار الكامل (onMergeWh/onMergeBranch/onStore/processWaitingOnUpload) لا الدوالّ وحدها.
// الأسنان: --broken (بصمة زد) · --broken-zid (فحص ملف زد) · --broken-del (صمّام الحذف) · --broken-wait (صمّام العودة).
// ============================================================================
import { readFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const MODE = ["--broken", "--broken-zid", "--broken-del", "--broken-wait"].find(a => process.argv.includes(a)) || "";
let html = readFileSync(process.env.HTML_PATH || join(root, "index.html"), "utf8").replace(/\r\n/g, "\n");
const mutate = (from, to) => { if (!html.includes(from)) { console.error(`✗ (${MODE}) لم أجد هدف الطفرة: ${from}`); process.exit(2); } html = html.replace(from, to); };
if (MODE === "--broken") mutate('return h.includes("sku") && ZID_SIG_COLS.some(c => h.includes(c));', "return false;");
if (MODE === "--broken-zid") mutate("if (!missing.length && cols.length >= ZID_MIN_COLS) return null;", "return null;");
if (MODE === "--broken-del") mutate("if (!existCount || delCount < ZID_DEL_FLOOR) return true;", "return true;");
if (MODE === "--broken-wait") mutate("if (!total || n < WAIT_RETURN_FLOOR) return true;", "return true;");

function findChrome(){const c=["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",process.env.CHROME_PATH||"","/usr/bin/google-chrome-stable","/usr/bin/google-chrome"];for(const x of c)if(x&&existsSync(x))return x;for(const n of ["google-chrome-stable","google-chrome","chromium"])try{return execFileSync("bash",["-lc","command -v "+n]).toString().trim();}catch{}return"";}
const b = await puppeteer.launch({ executablePath: findChrome(), headless: "new", args: ["--no-sandbox"] });
const p = await b.newPage();
await p.setRequestInterception(true); p.on("request", r => { const u = r.url(); if (u.startsWith("data:") || u.startsWith("about:")) return r.continue(); if (/^https?:/.test(u)) return r.abort(); r.continue(); });
await p.setContent(html, { waitUntil: "load" });
const res = await p.evaluate(async () => {
  const out = {};
  // ---- تجهيزة مشتركة ----
  const zidHeader = n => { const h = ["sku", "name_ar", "name_en", "price", "sale_price", "quantity", "published", "has_variants", "barcode"]; for (let i = h.length; i < n; i++) h.push("col_" + i); return h; };
  const zidRow = (sku, n) => { const r = [sku, "منتج " + sku, "", 100, "", 5, "Yes", "No", ""]; for (let i = r.length; i < n; i++) r.push(""); return r; };
  let aoaNow = [], confirmAnswer = true, confirmCalls = [];
  window.confirm = msg => { confirmCalls.push(String(msg)); return confirmAnswer; };
  readWB = async () => ({ SheetNames: ["S"], Sheets: { S: {} } });
  window.XLSX = { utils: { sheet_to_json: () => aoaNow, aoa_to_sheet: () => ({}), book_new: () => ({}), book_append_sheet: () => {} }, read: () => ({}), write: () => new Uint8Array(0) };
  dbOnline = true; sb = { from: () => ({ select: () => ({}) }) };
  const acts = []; db.activity = { insert: async (t, s, d) => { acts.push({ t, d }); }, bulkInsert: async () => {} };
  let invUpserts = 0;
  db.inventory = Object.assign({}, db.inventory, { getAll: async () => [], getAllCodes: async () => [], bulkUpsert: async () => { invUpserts++; }, removeCodes: async () => {}, setMeta: async () => {} });
  const BR = [{ id: "br1", name: "العزيزية", item_count: 0 }];
  invBranches = BR; db.branches = { getAll: async () => BR, setMeta: async () => {}, create: async () => {} };
  invMeta = { id: 1 };
  const mkCard = () => { const st = { className: "", textContent: "", innerHTML: "" }; return { st, card: { dataset: { branch: "br1" }, querySelector: q => q === ".ustatus" ? st : null, classList: { add() {}, remove() {} } } }; };
  const upload = async (handler, aoa, name) => { aoaNow = aoa; const c = mkCard(); await handler({ files: [{ name }], value: "", closest: () => c.card }); return c.st; };

  // ===== ١ ملف زد في خانة المستودع/الفرع =====
  const SENT = [{ code: "PREV", name: "سابق", qty: 1, incl: 10, excl: "" }];
  mergeWh = SENT; invUpserts = 0; acts.length = 0;
  const zidAoa = [zidHeader(76), zidRow("A1", 76), zidRow("A2", 76)];
  await upload(onMergeWh, zidAoa, "products_export.xlsx");
  const whSt = document.getElementById("whStatus");
  out.wh = { kept: mergeWh === SENT, upserts: invUpserts, rejected: whSt.className.includes("rejected"), txt: whSt.textContent, log: acts.find(a => a.t === "upload_rejected") || null };
  invUpserts = 0; acts.length = 0;
  const brSt = await upload(onMergeBranch, zidAoa, "products_export.xlsx");
  out.br = { upserts: invUpserts, rejected: brSt.className.includes("rejected"), txt: brSt.textContent, log: acts.find(a => a.t === "upload_rejected") || null };
  // ملف الكميات (٤ أعمدة: sku · name_ar · name_en · الكمية) في خانة المستودع
  mergeWh = SENT; invUpserts = 0;
  await upload(onMergeWh, [["sku", "name_ar", "name_en", "عبدالله صلاح الجهني للتجارة - كميات"], ["A1", "منتج", "", 3]], "zid_quantities_update.xlsx");
  out.whQty = { kept: mergeWh === SENT, upserts: invUpserts };
  // ضابط: ملف مخزن سليم يمرّ
  mergeWh = null; invUpserts = 0;
  await upload(onMergeWh, [["رقم الصنف", "اسم الصنف", "الكمية", "السعر"], [80151, "كرسى", 9, 380]], "المستودع.xlsx");
  out.whOk = { upserts: invUpserts, n: mergeWh ? mergeWh.length : 0 };
  mergeWh = null; mergeBranches = []; whRows = null; lastMerge = null;   // حتى لا تنطلق مطابقة في اختبارات زد

  // ===== ٢/٣ خانة زد =====
  let zUps = 0, zDel = null, zMeta = 0, existing = [];
  db.zidProducts = { getAllSkus: async () => existing, getAll: async () => [], bulkUpsert: async rows => { zUps += rows.length; }, removeSkus: async s => { zDel = s.slice(); }, getMeta: async () => null, setMeta: async () => { zMeta++; } };
  const PREVZ = { sheetName: "Products", header: zidHeader(76), rows: [zidHeader(76), zidRow("OLD", 76)] };
  const zidUp = async (aoa, name) => { setStData(PREVZ); zUps = 0; zDel = null; zMeta = 0; acts.length = 0; confirmCalls.length = 0; aoaNow = aoa; await onStore({ files: [{ name }], value: "" });
    const st = document.getElementById("stStatus");
    return { kept: stDataFull === PREVZ, ups: zUps, del: zDel ? zDel.length : null, meta: zMeta, rejected: st.className.includes("rejected"), txt: st.textContent, confirms: confirmCalls.length, confirmTxt: confirmCalls[0] || "", log: acts.find(a => a.t === "upload_rejected") || null }; };
  existing = [];
  out.zQty = await zidUp([["sku", "name_ar", "name_en", "عبدالله صلاح الجهني للتجارة - كميات"], ["A1", "منتج", "", 3]], "zid_quantities_update.xlsx");
  out.zInv = await zidUp([["رقم الصنف", "اسم الصنف", "الكمية", "السعر"], [80151, "كرسى", 9, 380]], "المستودع.xlsx");
  { const h = zidHeader(76).filter(c => c !== "has_variants"); out.zNoCol = await zidUp([h, h.map(() => "")], "partial.xlsx"); }
  out.zFew = await zidUp([zidHeader(30), zidRow("A1", 30)], "few.xlsx");
  const mkFile = skus => [zidHeader(76), ...skus.map(s => zidRow(s, 76))];
  const seq = (a, z) => { const o = []; for (let i = a; i < z; i++) o.push("S" + i); return o; };
  existing = seq(0, 3);
  out.zOk = await zidUp(mkFile(seq(0, 3)), "products_export.xlsx");
  // صمّام الحذف: 100 في القاعدة · الملف 80 ⇒ حذف 20 (20%)
  existing = seq(0, 100); confirmAnswer = false;
  out.zDelCancel = await zidUp(mkFile(seq(0, 80)), "products_export.xlsx");
  confirmAnswer = true;
  out.zDelOk = await zidUp(mkFile(seq(0, 80)), "products_export.xlsx");
  // الحدّ: 200 في القاعدة · حذف 10 = 5% بالضبط ⇒ يمرّ بلا سؤال · حذف 11 = 5.5% ⇒ يسأل
  existing = seq(0, 200); confirmAnswer = false;
  out.zEdge10 = await zidUp(mkFile(seq(0, 190)), "p.xlsx");
  out.zEdge11 = await zidUp(mkFile(seq(0, 189)), "p.xlsx");
  // الأرضية: 20 في القاعدة · حذف 9 (45%) ⇒ أقلّ من 10 ⇒ بلا سؤال
  existing = seq(0, 20);
  out.zFloor = await zidUp(mkFile(seq(0, 11)), "p.xlsx");
  confirmAnswer = true;

  // ===== ٤ صمّام العودة الجماعيّة =====
  let wRemoved = null;
  db.waiting = Object.assign({}, db.waiting, { bulkRemove: async s => { wRemoved = s.slice(); }, bumpMeta: async () => {} });
  const waitCase = (total, back, answer) => {
    waitingSet = new Set(); waitingMeta = new Map(); manualMap = {}; wRemoved = null; acts.length = 0; confirmCalls.length = 0; confirmAnswer = answer;
    for (let i = 0; i < total; i++) { const k = String(700000 + i); waitingSet.add(k); waitingMeta.set(k, { sku: k, name: "ص" + i, missed: 0 }); }
    lastMerge = { unified: Array.from({ length: back }, (_, i) => ({ code: String(700000 + i) })), noPrice: [] };
    whWasUploaded = true; processWaitingOnUpload();
    return { size: waitingSet.size, removed: wRemoved ? wRemoved.length : null, reapp: reappearedSet.size, react: lastReactivated.length, confirms: confirmCalls.length, confirmTxt: confirmCalls[0] || "", log: acts.find(a => a.t === "waiting_return_blocked") || null };
  };
  out.wCancel = waitCase(100, 30, false);
  out.wOk = waitCase(100, 30, true);
  out.wEdge = waitCase(100, 20, false);    // 20% بالضبط ⇒ بلا سؤال
  out.wOver = waitCase(100, 21, false);    // 21% ⇒ يسأل
  out.wFloor = waitCase(30, 19, false);    // 63% لكن أقلّ من 20 صنفاً ⇒ بلا سؤال
  out.wOne = waitCase(100, 3, false);      // العودة الطبيعيّة
  await new Promise(r => setTimeout(r, 30));
  return out;
});
await b.close();

const F = { slot: [], zid: [], del: [], wait: [] };
const t = (grp, ok, msg) => { if (!ok) F[grp].push(msg); };
// ١
t("slot", res.wh.kept, "ملف زد في خانة المستودع اعتُمد محلياً (mergeWh تغيّر)");
t("slot", res.wh.upserts === 0, "ملف زد في خانة المستودع كُتب في القاعدة");
t("slot", res.wh.rejected, "بطاقة المستودع لم تُظهر الرفض");
t("slot", /زد/.test(res.wh.txt) && res.wh.txt.includes("لم يُحفظ") && res.wh.txt.includes("products_export.xlsx") && res.wh.txt.includes("متجر زد"), "رسالة المستودع لا تذكر (زد · الملف · البطاقة الصحيحة · لم يُحفظ)");
t("slot", res.wh.log && res.wh.log.d.slot === "wh" && res.wh.log.d.reason === "zid_export_in_inventory_slot", "رفض المستودع لم يُسجَّل upload_rejected");
t("slot", res.br.upserts === 0 && res.br.rejected, "ملف زد في خانة الفرع لم يُرفَض");
t("slot", res.br.log && res.br.log.d.slot === "branch", "رفض الفرع لم يُسجَّل");
t("slot", res.whQty.kept && res.whQty.upserts === 0, "ملف الكميات (٤ أعمدة) قُبل في خانة المستودع");
t("slot", res.whOk.upserts === 1, "ضابط: ملف المخزن السليم لم يصل الكتابة");   // (mergeWh يُعاد بناؤه من القاعدة الوهميّة الفارغة بعد المزامنة — نفحص الكتابة)
// ٢
for (const [k, lbl] of [["zQty", "ملف الكميات"], ["zInv", "ملف مخزن"], ["zNoCol", "تصدير بلا has_variants"], ["zFew", "تصدير بـ30 عموداً"]]) {
  const r = res[k];
  t("zid", r.kept && r.ups === 0 && r.meta === 0, `${lbl}: قُبل في خانة زد (اعتماد أو كتابة)`);
  t("zid", r.rejected && r.txt.includes("لم يُحفظ"), `${lbl}: البطاقة لم تُظهر الرفض`);
  t("zid", r.log && r.log.d.slot === "zid" && r.log.d.reason === "zid_file_incomplete", `${lbl}: لم يُسجَّل upload_rejected`);
}
t("zid", res.zNoCol.txt.includes("has_variants"), "الرسالة لا تسمّي العمود المفقود");
t("zid", res.zInv.txt.includes("مخزن"), "ملف مخزن في خانة زد: الرسالة لا تقول إنه ملف مخزن");
t("zid", !res.zOk.rejected && res.zOk.ups === 3 && res.zOk.meta === 1 && !res.zOk.kept, "ضابط: التصدير الكامل لم يُعتمَد");
// ٣
t("del", res.zDelCancel.confirms === 1, "حذف 20% من المرآة لم يسأل");
t("del", /20/.test(res.zDelCancel.confirmTxt) && /100/.test(res.zDelCancel.confirmTxt) && /80/.test(res.zDelCancel.confirmTxt), "حوار الحذف بلا أرقامه (20 · 100 · 80)");
t("del", res.zDelCancel.ups === 0 && res.zDelCancel.del === null && res.zDelCancel.meta === 0, "الإلغاء كتب في القاعدة");
t("del", res.zDelCancel.kept, "الإلغاء لم يُعِد بيانات زد السابقة للجلسة");
t("del", res.zDelCancel.rejected && res.zDelCancel.log && res.zDelCancel.log.d.reason === "zid_delete_gate", "الإلغاء لم يظهر في البطاقة/السجلّ");
t("del", res.zDelOk.confirms === 1 && res.zDelOk.del === 20 && res.zDelOk.ups === 80, "الموافقة لم تُطبّق الحذف");
t("del", res.zEdge10.confirms === 0 && res.zEdge10.del === 10, "5% بالضبط سأل (يجب أن يمرّ)");
t("del", res.zEdge11.confirms === 1 && res.zEdge11.del === null, "5.5% مرّ بلا سؤال");
t("del", res.zFloor.confirms === 0 && res.zFloor.del === 9, "تحت الأرضية (9) سأل");
// ٤
t("wait", res.wCancel.confirms === 1 && /30/.test(res.wCancel.confirmTxt) && /100/.test(res.wCancel.confirmTxt), "عودة 30 من 100 لم تسأل بأرقامها");
t("wait", res.wCancel.size === 100 && res.wCancel.removed === null, "الإلغاء حذف من «غير متوفر» (محلياً أو من القاعدة)");
t("wait", res.wCancel.reapp === 0 && res.wCancel.react === 0, "الإلغاء أبقى وسم «توفّر»");
t("wait", res.wCancel.log && res.wCancel.log.d.count === 30, "الإيقاف لم يُسجَّل");
t("wait", res.wOk.size === 70 && res.wOk.removed === 30, "الموافقة لم تُخرج العائدين");
t("wait", res.wEdge.confirms === 0 && res.wEdge.size === 80, "20% بالضبط سأل");
t("wait", res.wOver.confirms === 1 && res.wOver.size === 100, "21% مرّ بلا سؤال");
t("wait", res.wFloor.confirms === 0 && res.wFloor.size === 11, "تحت الأرضية (19) سأل");
t("wait", res.wOne.confirms === 0 && res.wOne.size === 97 && res.wOne.removed === 3, "العودة الطبيعيّة (3) تعطّلت");

const all = Object.values(F).flat();
if (MODE) {
  const grp = { "--broken": "slot", "--broken-zid": "zid", "--broken-del": "del", "--broken-wait": "wait" }[MODE];
  if (F[grp].length) { console.log(`✅ (${MODE}) الحارس مسك العطل: ${F[grp][0]}`); process.exit(0); }
  console.error(`✗ (${MODE}) لم يرسب بعد تعطيل الحراسة — لا أسنان.`); process.exit(1);
}
if (all.length) { console.error("✗ G-UPLOAD-GUARDS:\n  " + all.join("\n  ")); process.exit(1); }
console.log("✅ G-UPLOAD-GUARDS: ملف زد في خانة مخزن مرفوض ومسجَّل · خانة زد تقبل التصدير الكامل فقط · صمّام حذف المرآة (5%/10) · صمّام العودة الجماعيّة (20%/20) — الإلغاء بلا كتابة.");
