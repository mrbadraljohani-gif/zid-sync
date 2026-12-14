// ============================================================================
// المشغّل السلوكي لـrun() — يشغّل الكود الحقيقي في متصفّح فعلي (puppeteer-core)
// على بيانات وهمية، ويثبت **سلوكاً** لا بنية:
//   ج-١ : الملفّان (lastQtyRows+lastPriceRows) متطابقان قبل/بعد حذف فرع isInf.
//   ٤   : إجراء عبر applyDecision ⇒ الملفّان يعكسانه فوراً (run(true) داخله).
//   ٥   : إجماع الأب — ابن حيّ يحميه · كل الأبناء 0 يُخفيه.
//   —   : صمام تعارض التخفيض — sale ≥ price ⇒ مُستبعَد من الأسعار + في lastSaleConflicts.
//   ٣+١ : العائد — مربوط يستأنف بوسم reappeared · غير مربوط ⇒ «يحتاج قرار» · متجاهَل يبقى.
// المنهجية (CLAUDE.md): كل ادّعاء إصلاحه في الجلسة يُشغَّل على **النسخة قبل الإصلاح**
//   ويُتأكَّد أنه يرسب هناك (ج-١ before/after · ج-٣ على 917989d). وإلا فلا أسنان له.
//
// يخدم الصفحة عبر http://localhost (فـlocalStorage/saveMatchedHistory تعمل) ويحجب
// الشبكة الخارجية (CDN/Supabase) فلا نلمس القاعدة الحيّة، وSupabase يبقى وهمياً.
// ============================================================================
import { readFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const curHtml = readFileSync(join(root, "index.html"), "utf8").replace(/\r\n/g, "\n");
const showAt = ref => execFileSync("git", ["show", ref + ":index.html"], { cwd: root, maxBuffer: 64 * 1024 * 1024 }).toString().replace(/\r\n/g, "\n");

function findChrome() {
  const c = ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome-stable", "/usr/bin/google-chrome", process.env.CHROME_PATH || ""];
  for (const x of c) if (x && existsSync(x)) return x;
  for (const n of ["google-chrome-stable", "google-chrome", "chromium"]) try { return execFileSync("bash", ["-lc", "command -v " + n]).toString().trim(); } catch {}
  return "";
}

// ---- fixtures ----
const HEADER = ["sku", "name_ar", "name_en", "quantity", "price", "barcode", "sale_price", "published", "has_variants", "parent_ref"];
// صفّ زد: [sku,name_ar,name_en,quantity,price,barcode,sale_price,published,has_variants,parent_ref]
const Z = (sku, qty, price, { sale = "", pub = "Yes", hv = "No", par = "" } = {}) => [sku, "زد " + sku, sku, qty, price, "", sale, pub, hv, par];
const WH = (code, qty, incl) => ({ "رقم الصنف": code, "الكمية": qty, "سعر البيع شامل الضريبة": incl, "سعر البيع قبل الضريبة": incl, "اسم الصنف": "مخزن " + code, "باركود المستودع": "" });
const merge = codes => ({ unified: codes.map(c => ({ code: c })), noPrice: [] });

// المشهد الرئيسي: يغطّي كل الحالات دفعةً واحدة
function masterCfg() {
  const rows = [HEADER,
    Z("A1", "5", "100"),                                   // مطابَق عادي (5→9)
    Z("INF1", "infinite", "50"),                            // لا-محدود بلا مطابقة (ج-١)
    Z("SC1", "10", "100", { sale: "200" }),                 // تخفيض 200 ≥ سعر نهائي 150 ⇒ استبعاد
    Z("P1", "3", "1000", { hv: "Yes" }),                    // أب — كل أبنائه 0 ⇒ يُخفى
    Z("P1.1", "0", "1000", { par: "P1" }),
    Z("P1.2", "0", "1000", { par: "P1" }),
    Z("P2", "3", "1000", { hv: "Yes" }),                    // أب — ابن حيّ ⇒ لا يُخفى
    Z("P2.1", "0", "1000", { par: "P2" }),
    Z("W1", "2", "300"),                                    // انتظار عاد كوده (غير مربوط)
    Z("W2", "2", "300"),                                    // انتظار عاد كوده المربوط (WH2)
    Z("IG1", "2", "300"),                                   // انتظار عاد (كان متجاهَلاً — حُذف «تجاهل» في الدفعة ١)
    Z("W3", "2", "300"),                                    // انتظار ما زال غائباً
    Z("NEW1", "7", "300"),                                  // جديد بلا مطابقة (لاختبار applyDecision: wait ⇒ يُصفَّر فوراً)
  ];
  const whRows = [WH("A1", 9, 100), WH("SC1", 8, 150), WH("P1.1", 0, 1000), WH("P1.2", 0, 1000), WH("P2.1", 7, 1000), WH("W1", 4, 300), WH("WH2", 6, 300), WH("IG1", 5, 300)];
  const codes = ["A1", "SC1", "P1.1", "P1.2", "P2.1", "W1", "WH2", "IG1"];
  return {
    stData: { sheetName: "P", header: HEADER, rows },
    whRows, lastMerge: merge(codes),
    manualMap: { W2: "WH2" },
    waiting: [{ skuN: "W1", sku: "W1" }, { skuN: "W2", sku: "W2" }, { skuN: "IG1", sku: "IG1" }, { skuN: "W3", sku: "W3" }],
    history: [], opts: { price: "incl", absent: "keep", lowzero: "off", split: "equal" },
    uploaded: true, callHook: true,
  };
}

// ===== fixture الدفعة ٥: «غائب عن المخزن» ⇒ كمية 0 ＋ published=No دائماً =====
// المنطقة كانت **بلا حارس** إطلاقاً (صفر مرساة على absent في b3، وصفر مشهد سلوكي).
// AB1: له matchedHistory · غائب عن المخزن الموحّد · كمية زد 7 (≠0) · منشور  ⇒ يجب: qty=0 ＋ published=No
// AB2: مربوط يدوياً وكوده المخزني غائب ⇒ نفس المعاملة (الغياب لا يفرّق بين مصدر التاريخ)
// AB0: مطابَق ضابط — يثبت أن التغيير لم يمسّ المسار العادي
// ABZ: غائب لكن كمية زد 0 أصلاً ⇒ stripNoChangeQty يُسقطه (لا استيراد عبثي)
// ABV: غائب ومتغيّر (له أب) ⇒ لا published على صفّه (النشر يُدار من الأب)
function absentCfg() {
  const rows = [HEADER,
    Z("AB0", "3", "500"),                                 // مطابَق: زد 3 ⇒ مخزن 9 (تغيير فعليّ وإلا أسقطه stripNoChangeQty)
    Z("AB1", "7", "500"),
    Z("AB2", "4", "500"),
    Z("ABZ", "0", "500"),
    Z("ABP", "3", "500", { hv: "Yes" }),
    Z("ABV", "5", "500", { par: "ABP" }),
  ];
  return {
    stData: { sheetName: "P", header: HEADER, rows },
    whRows: [WH("AB0", 9, 500)], lastMerge: merge(["AB0"]),
    manualMap: { AB2: "WHX" },
    waiting: [],
    history: ["AB1", "ABZ", "ABV"],
    // **keep عمداً**: بعد الدفعة ٥ لم يعد للخيار أثر — فنجاحُ الفحص يثبت أن التصفير
    // صار قاعدة لا خياراً، ورسوبُه على النسخة القديمة يثبت أن للفحص أسناناً.
    opts: { price: "incl", absent: "keep", lowzero: "off", split: "equal" },
    uploaded: false, callHook: false,
  };
}

// مشهد ج-١ الأدنى: عنصر لا-محدود + مطابَق ضابط — بلا انتظار/خطاف (يعمل على النسخ القديمة)
function infCfg() {
  const rows = [HEADER, Z("A1", "5", "100"), Z("INF1", "infinite", "50")];
  return {
    stData: { sheetName: "P", header: HEADER, rows },
    whRows: [WH("A1", 9, 100)], lastMerge: merge(["A1"]),
    manualMap: {}, waiting: [], history: [],
    opts: { price: "incl", absent: "keep", lowzero: "off", split: "equal" },
    uploaded: false, callHook: false,
  };
}

// عطل ٢: خليط «يحتاج قرار» (جديد، ليس wasLinked) + «غائب مربوط يدوياً» (wasLinked) — لتفعيل فلتر «سبق ربطه فقط»
function countsCfg() {
  const rows = [HEADER, Z("N1", "5", "100"), Z("N2", "6", "100"), Z("L1", "2", "300"), Z("L2", "2", "300")];
  return {
    stData: { sheetName: "P", header: HEADER, rows }, whRows: [], lastMerge: merge([]),
    manualMap: { L1: "WL1", L2: "WL2" }, waiting: [], history: ["L1", "L2"],
    opts: { price: "incl", absent: "keep", lowzero: "off", split: "equal" }, uploaded: false, callHook: false, countsProbe: true,
  };
}

// إصلاح البانر: صنف مربوط يدوياً (كوده الخاص ليس في المخزن) — حذف الرابط يجب أن يُخرجه من الملفّين فوراً
function delmapCfg() {
  return {
    stData: { sheetName: "P", header: HEADER, rows: [HEADER, Z("MAP1", "3", "100")] },
    whRows: [WH("WMAP", 9, 100)], lastMerge: merge(["WMAP"]), manualMap: { MAP1: "WMAP" },
    waiting: [], history: [], opts: { price: "incl", absent: "keep", lowzero: "off", split: "equal" }, uploaded: false,
  };
}

// أب has_variants=Yes **وله كود مستودع مطابِق** ⇒ يجب صفر صفوف كميات (لولا الاستبعاد لطابَق ودخل — مشهد معزول ذو أسنان). A1 ضابط.
function parentQtyCfg() {
  return {
    stData: { sheetName: "P", header: HEADER, rows: [HEADER, Z("A1", "5", "100"), Z("PV", "5", "200", { hv: "Yes" })] },
    whRows: [WH("A1", 9, 100), WH("PV", 9, 200)], lastMerge: merge(["A1", "PV"]), manualMap: {},
    waiting: [], history: [], opts: { price: "incl", absent: "keep", lowzero: "off", split: "equal" }, uploaded: false, callHook: false,
  };
}

// ٥أ G-SHARE: كود مستودعيّ كميته 7 يطابقه 3 متغيّرات (بالنقطة، بلا أب) ⇒ يُوزَّع 3+2+2 (الباقي للأول). المجموع == 7 (لا مخزون وهميّ ولا مبخّر).
function shareCfg() {
  return {
    stData: { sheetName: "P", header: HEADER, rows: [HEADER, Z("80151.1", "0", "100"), Z("80151.2", "0", "100"), Z("80151.3", "0", "100")] },
    whRows: [WH("80151", 7, 100)], lastMerge: merge(["80151"]), manualMap: {},
    waiting: [], history: [], opts: { price: "incl", absent: "keep", lowzero: "off", split: "equal" }, uploaded: false, callHook: false,
  };
}
// ٥أ G-OFFSET: متغيّر بزيادة 180 على سعر مستودع 100 (سعر زد الحالي 100) ⇒ السعر المُصدَّر 280. A1 ضابط بلا زيادة.
function offsetCfg() {
  return {
    stData: { sheetName: "P", header: HEADER, rows: [HEADER, Z("A1", "5", "100"), Z("80151.1", "5", "100")] },
    whRows: [WH("A1", 9, 100), WH("80151.1", 9, 100)], lastMerge: merge(["A1", "80151.1"]), manualMap: {},
    priceOffsets: { "80151.1": 180 },
    waiting: [], history: [], opts: { price: "incl", absent: "keep", lowzero: "off", split: "equal" }, uploaded: false, callHook: false,
  };
}

// ٥ب G-LOWVAL: LV سعر 300(<400)/كمية 2(≤3) ⇒ يُصفَّر (qty=0) · HV سعر 500(≥400) ⇒ لا يُصفَّر (qty=2). lowzero مفعّل.
function lowValCfg() {
  return {
    stData: { sheetName: "P", header: HEADER, rows: [HEADER, Z("LV", "5", "300"), Z("HV", "5", "500")] },
    whRows: [WH("LV", 2, 300), WH("HV", 2, 500)], lastMerge: merge(["LV", "HV"]), manualMap: {},
    waiting: [], history: [], opts: { price: "incl", absent: "keep", lowzero: "on", split: "equal", lowPrice: 400, lowQty: 3 }, uploaded: false, callHook: false,
  };
}
// ٥ب G-REPUB: RP بسيط published=No عاد له مخزون (9>0) ⇒ يُقلب Yes في ملف الأسعار. RY منشور أصلاً ⇒ لا قلب.
function repubCfg() {
  return {
    stData: { sheetName: "P", header: HEADER, rows: [HEADER, Z("RP", "5", "100", { pub: "No" }), Z("RY", "5", "100", { pub: "Yes" })] },
    whRows: [WH("RP", 9, 100), WH("RY", 9, 100)], lastMerge: merge(["RP", "RY"]), manualMap: {},
    waiting: [], history: [], opts: { price: "incl", absent: "keep", lowzero: "off", split: "equal" }, uploaded: false, callHook: false,
  };
}
// ٥ب G-INF: INFV كميته «infinite» مطابَقة ⇒ تُستبدَل بالعدد الحقيقي 9 (لا تبقى «infinite» ⇒ لا بيع زائد). A1 ضابط.
function infValCfg() {
  return {
    stData: { sheetName: "P", header: HEADER, rows: [HEADER, Z("A1", "5", "100"), Z("INFV", "infinite", "50")] },
    whRows: [WH("A1", 9, 100), WH("INFV", 9, 50)], lastMerge: merge(["A1", "INFV"]), manualMap: {},
    waiting: [], history: [], opts: { price: "incl", absent: "keep", lowzero: "off", split: "equal" }, uploaded: false, callHook: false,
  };
}

// G-LOWVAL2: الحكم بإجمالي الكود لا الحصة. كود «V» إجماله 8 على 4 متغيّرات منقّطة (حصة 2≤3) رخيصة (100<400)
//   ⇒ تنجو (qty=2 لكلٍّ) لأن إجمالي الكود 8>3. الضابط SGL مفرد إجماله 2 (dist=null ⇒ codeTotal=2≤3) ⇒ يُصفَّر (كما كان).
function lowVal2Cfg() {
  return {
    stData: { sheetName: "P", header: HEADER, rows: [HEADER,
      Z("V.1", "5", "100"), Z("V.2", "5", "100"), Z("V.3", "5", "100"), Z("V.4", "5", "100"), Z("SGL", "5", "100")] },
    whRows: [WH("V", 8, 100), WH("SGL", 2, 100)], lastMerge: merge(["V", "SGL"]), manualMap: {},
    waiting: [], history: [], opts: { price: "incl", absent: "keep", lowzero: "on", split: "equal", lowPrice: 400, lowQty: 3 }, uploaded: false, callHook: false,
  };
}

// G-ABSENT-ONCE: قاعدة الغائب ذاتيّة التصحيح (قياس حالة زد لا علَم محفوظ):
//   ABSA غائب زد كمية=5/منشور ⇒ يُصدَّر 0 ＋ published=No (أوّل مرّة). ABSB غائب زد كمية=0/غير منشور ⇒ **لا يُصدَّر إطلاقاً**
//   (strip يُسقط 0=0 · الإخفاء يتخطّى published≠yes). RET عاد باركوده للمخزن ⇒ مطابَق ⇒ يُصدَّر بكميته (7).
function absentOnceCfg() {
  return {
    stData: { sheetName: "P", header: HEADER, rows: [HEADER,
      Z("CTL", "5", "100"), Z("ABSA", "5", "100", { pub: "Yes" }), Z("ABSB", "0", "100", { pub: "No" }), Z("RET", "3", "100")] },
    whRows: [WH("CTL", 9, 100), WH("RET", 7, 100)],   // ABSA/ABSB غائبان عن المخزن · CTL ضابط (updated≠0) · RET عاد
    lastMerge: merge(["CTL", "RET"]), manualMap: {},
    waiting: [], history: ["ABSA", "ABSB", "RET"], opts: { price: "incl", absent: "keep", lowzero: "off", split: "equal" },
    uploaded: true, callHook: false,
  };
}

// G-EXCLUDE: استبعاد من المطابقة — قاعدة KSA تلتقط KSA.1.2.3 (بادئة) لا X-KSA-9 (وسط) · يدوي 0523 · CTL ضابط مطابَق
function excludeCfg(on) {
  const cfg = {
    stData: { sheetName: "P", header: HEADER, rows: [HEADER, Z("CTL", "5", "100"), Z("KSA.1.2.3", "5", "100"), Z("X-KSA-9", "5", "100"), Z("0523", "5", "100")] },
    whRows: [WH("CTL", 9, 100)],   // لا مخزن لغيرها ⇒ لولا الاستبعاد لظهرت في «يحتاج ربط»
    lastMerge: merge(["CTL"]), manualMap: {},
    waiting: [], history: [], opts: { price: "incl", absent: "keep", lowzero: "off", split: "equal" }, uploaded: true, callHook: false,
  };
  if (on) cfg.exclude = { skus: ["0523"], rules: ["KSA"] };
  return cfg;
}

// G-POSEXCEPT: PC أبٌ موضعيّ (has_variants=Yes) كوده في المخزن · C1 ابنٌ موضعيّ (has_variants فارغ) بلا كود خاصّ ⇒ يرث كود PC (door-4).
//   except ⇒ C1 يُحذف من parentOf ⇒ standalone ⇒ «يحتاج ربط». unlink ⇒ ينفّذ unlinkPositional (يحذف من matched_history فلا يصير «غائباً»).
function posExceptCfg(except, unlink) {
  const cfg = {
    stData: { sheetName: "P", header: HEADER, rows: [HEADER, Z("PC", "5", "100", { hv: "Yes" }), Z("C1", "5", "100", { hv: "" })] },
    whRows: [WH("PC", 9, 100)], lastMerge: merge(["PC"]), manualMap: {},
    waiting: [], history: unlink ? ["C1"] : [], opts: { price: "incl", absent: "keep", lowzero: "off", split: "equal" }, uploaded: true, callHook: false,
  };
  if (except) cfg.posExcept = ["C1"];
  if (unlink) cfg.posUnlink = unlink;
  return cfg;
}

// دالّة داخل الصفحة: تهيّئ الحالة، تستدعي الخطاف+run (＋قرار اختياري)، وتُعيد القراءات (دفاعية للنسخ القديمة)
async function inpage(cfg) {
  const mk = () => { const c = { select() { return c; }, upsert: async () => ({ error: null }), delete() { return c; }, insert: async () => ({ error: null }), eq: async () => ({ error: null }), in: async () => ({ error: null }), order() { return c; }, range: async () => ({ data: [], error: null }) }; return c; };
  try { window.confirm = () => true; } catch (e) {}   // أيّ confirm في التدفّق المُختبَر (unlinkPositional…) يُقبَل تلقائياً فلا يعلّق evaluate
  try { sb = { from: mk, auth: { getSession: async () => ({ data: { session: null } }) } }; } catch (e) {}
  try { dbOnline = true; myRole = "owner"; } catch (e) {}
  // SheetJS محجوب (CDN) — بديل وهمي فقط لتوليد Blob في wireDl (نقارن الصفوف لا البايتات؛ بدونه يرمي wireDl فيُجهِض run قبل ضبط lastUpdated/lastUnmatchedRaw)
  window.XLSX = { utils: { aoa_to_sheet: () => ({}), book_new: () => ({}), book_append_sheet: () => {}, sheet_to_json: () => [] }, write: () => new Uint8Array(0), read: () => ({}) };
  stData = cfg.stData; whRows = cfg.whRows; lastMerge = cfg.lastMerge;
  manualMap = cfg.manualMap || {};
  waitingSet = new Set((cfg.waiting || []).map(w => w.skuN));
  try { waitingMeta = new Map((cfg.waiting || []).map(w => [w.skuN, { sku: w.sku, name: "", missed: 0, lastSeen: null }])); } catch (e) {}
  matchedHistory = new Set(cfg.history || []);
  // G-EXCLUDE: طبّق الاستبعاد عبر نقطة الاختناق الحقيقية (applyExclusions) — stDataFull ثمّ stData المُصفّى
  if (cfg.exclude) { try { excludedSkus = new Set(cfg.exclude.skus || []); excludedRules = (cfg.exclude.rules || []).map(p => ({ prefix: String(p).toUpperCase() })); stDataFull = cfg.stData; applyExclusions(); } catch (e) {} }
  else { try { excludedSkus = new Set(); excludedRules = []; stDataFull = null; } catch (e) {} }
  try { posExceptions = new Set(cfg.posExcept || []); } catch (e) {}   // G-POSEXCEPT: استثناءات النسب الموضعيّ (buildFamilyIndex يقرأها)
  try { priceOffsets = cfg.priceOffsets || {}; } catch (e) {}
  try { opts = Object.assign(opts, cfg.opts || {}); } catch (e) {}
  try { whWasUploaded = cfg.uploaded === undefined ? true : cfg.uploaded; } catch (e) {}
  let err = null;
  try { if (cfg.callHook && typeof processWaitingOnUpload === "function") processWaitingOnUpload(); } catch (e) { err = "hook:" + e; }
  let snap = null;
  try { run(false); snap = { upd: (lastUpdated || []).length, unm: (lastUnmatchedRaw || []).length, reap: (typeof reappearedSet !== "undefined" && reappearedSet ? reappearedSet.size : -1) }; } catch (e) { err = (err ? err + " | " : "") + "run:" + e; }
  if (cfg.decision && cfg.decision.type === "wait") {
    try { await applyDecision(() => markWaiting(cfg.decision.raw, cfg.decision.skuN, "")); } catch (e) { err = (err ? err + " | " : "") + "dec:" + e; }
  }
  if (cfg.posUnlink) {
    try { await unlinkPositional(cfg.posUnlink); } catch (e) { err = (err ? err + " | " : "") + "posunlink:" + e; }
  }
  if (cfg.decision && cfg.decision.type === "delmap") {
    try { await delMap(cfg.decision.sku); } catch (e) { err = (err ? err + " | " : "") + "delmap:" + e; }
  }
  let countsProbe = null;
  if (cfg.countsProbe) {
    try {
      const need = () => { const el = document.querySelector(".uni-need"); return el ? el.textContent.replace(/[^\d]/g, "") : "?"; };
      const absent = () => { const e = [...document.querySelectorAll(".uni-st")].find(x => x.textContent.includes("غائب")); return e ? e.textContent.replace(/[^\d]/g, "") : "?"; };
      batchLostOnly = false; renderDetail(); const offN = need(), offA = absent();
      batchLostOnly = true; renderDetail(); const onN = need(), onA = absent();
      batchLostOnly = false; renderDetail();
      countsProbe = { offN, onN, offA, onA };
    } catch (e) { countsProbe = { err: String(e) }; }
  }
  const H = stData.header;
  const iSku = H.indexOf("sku"), iPub = H.indexOf("published"), iPrice = H.indexOf("price");
  const pr = lastPriceRows || [], qr = lastQtyRows || [];
  const qtySku = r => String(r[0]);
  return {
    err, snap, countsProbe,
    qtyRows: qr,
    qtySkus: qr.slice(1).map(qtySku),
    qtyOf: (() => { const m = {}; qr.slice(1).forEach(r => { m[String(r[0])] = r[3]; }); return m; })(),
    priceRows: pr,
    priceSkus: pr.slice(1).map(r => String(r[iSku])),
    priceOf: (() => { const m = {}; pr.slice(1).forEach(r => { m[String(r[iSku])] = r[iPrice]; }); return m; })(),   // sku ⇒ price المُصدَّر (لفحص offset)
    parentHidden: pr.slice(1).filter(r => iPub >= 0 && String(r[iPub]).toLowerCase() === "no" && (r[iPrice] === "" || r[iPrice] == null)).map(r => String(r[iSku])),
    updated: (lastUpdated || []).map(u => ({ sku: String(u.sku), newQty: u.newQty, reappeared: !!u.reappeared })),
    posOf: (() => { const m = {}; (lastUpdated || []).forEach(u => { m[String(u.sku)] = !!u.posMatched; }); return m; })(),   // G-POSEXCEPT: هل طوبِق عبر الأب الموضعيّ
    unmatched: (lastUnmatchedRaw || []).map(u => ({ sku: String(u.sku), reappeared: !!u.reappeared, waiting: !!u.waiting })),
    saleConflicts: (typeof lastSaleConflicts !== "undefined" && lastSaleConflicts ? lastSaleConflicts : []).map(s => String(s.sku)),
    reappearedSet: (typeof reappearedSet !== "undefined" && reappearedSet ? [...reappearedSet] : []),
    absent: (typeof lastAbsent !== "undefined" && lastAbsent ? lastAbsent : []).map(a => String(a.sku)),
    pubOf: (() => { const m = {}; pr.slice(1).forEach(r => { if (iPub >= 0) m[String(r[iSku])] = String(r[iPub]); }); return m; })(),
    waitingLeft: [...waitingSet],
  };
}

// ---- محرّك: يخدم html ويشغّل inpage(cfg) ----
async function bootRead(browser, html, cfg) {
  const server = createServer((req, res) => { res.setHeader("Content-Type", "text/html; charset=utf-8"); res.end(html); });
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  const page = await browser.newPage();
  const perr = [];
  page.on("pageerror", e => perr.push(String(e).slice(0, 140)));
  await page.setRequestInterception(true);
  page.on("request", req => { const u = req.url(); if (u.startsWith("http://127.0.0.1:" + port)) return req.continue(); if (/^https?:/.test(u)) return req.abort(); req.continue(); });
  await page.goto("http://127.0.0.1:" + port + "/", { waitUntil: "load" });
  let out;
  try { out = await page.evaluate(inpage, cfg); } finally { await page.close(); server.close(); }
  out._pageerrors = perr.slice(0, 4);
  return out;
}

// ---- deep-equal ----
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---- التشغيل ----
const exe = findChrome();
if (!exe) { console.error("✗ لا Chrome. اضبط CHROME_PATH."); process.exit(2); }
const browser = await puppeteer.launch({ executablePath: exe, headless: "new", args: ["--no-sandbox", "--disable-gpu"] });
const fails = [], notes = [];
try {
  // ===== المشهد الرئيسي على النسخة الحالية =====
  const M = await bootRead(browser, curHtml, masterCfg());
  if (M.err) fails.push("المشهد الرئيسي رمى: " + M.err);
  notes.push(`رئيسي: qty=[${M.qtySkus}] parentHidden=[${M.parentHidden}] reappeared=[${M.reappearedSet}] waitingLeft=[${M.waitingLeft}] saleConflicts=[${M.saleConflicts}]`);
  notes.push(`  updated: ${M.updated.map(u => u.sku + (u.reappeared ? "↩" : "")).join(", ")} · unmatched: ${M.unmatched.map(u => u.sku + (u.reappeared ? "↩" : "") + (u.waiting ? "⏳" : "")).join(", ")}`);

  // ج-١: INF1 خارج الملفّين
  if (M.qtySkus.includes("INF1")) fails.push("ج-١: INF1 دخل ملف الكميات (يجب ألا يدخل)");
  if (M.priceSkus.includes("INF1")) fails.push("ج-١: INF1 دخل ملف الأسعار");

  // صمام التخفيض
  if (!M.saleConflicts.includes("SC1")) fails.push("الصمام: SC1 ليس في lastSaleConflicts");
  if (M.priceSkus.includes("SC1")) fails.push("الصمام: SC1 تسرّب إلى ملف الأسعار (sale ≥ price)");

  // إجماع الأب
  if (!M.parentHidden.includes("P1")) fails.push("الإجماع: P1 (كل أبنائه 0) لم يُخفَ");
  if (M.parentHidden.includes("P2")) fails.push("الإجماع: P2 (ابن حيّ) أُخفي خطأً");
  // الأب has_variants=Yes ⇒ صفر صفوف في ملف الكميات (سلوكياً لا بنيوياً — الحارس البنيوي أثبت هشاشته لهذا الثابت)
  if (M.qtySkus.includes("P1")) fails.push("الأب: P1 (has_variants=Yes) دخل ملف الكميات (يجب صفر صفوف)");
  if (M.qtySkus.includes("P2")) fails.push("الأب: P2 (has_variants=Yes) دخل ملف الكميات (يجب صفر صفوف)");

  // العائد (٣+١)
  const uW1 = M.unmatched.find(u => u.sku === "W1"), upW2 = M.updated.find(u => u.sku === "W2");
  if (!(uW1 && uW1.reappeared)) fails.push("٣: W1 (غير مربوط عاد) ليس في «يحتاج قرار» بوسم reappeared");
  if (M.updated.some(u => u.sku === "W1")) fails.push("٣: W1 دخل «تم تحديثه» (يجب ألا يُطابَق تلقائياً)");
  if (!(upW2 && upW2.reappeared)) fails.push("١: W2 (مربوط عاد) ليس في «تم تحديثه» بوسم reappeared");
  if (M.unmatched.some(u => u.sku === "W2" && u.reappeared)) fails.push("١: W2 المربوط ظهر كـ«يحتاج قرار» (يجب أن يستأنف رابطه)");
  // الدفعة ١: حُذف «تجاهل» ⇒ IG1 لم يعد مستثنى من حارس العودة، فيجب أن يسلك سلوك W1 بالضبط (عاد غير مربوط ⇒ «يحتاج ربط» بوسم reappeared).
  if (!M.unmatched.some(u => u.sku === "IG1" && u.reappeared)) fails.push("الدفعة١: IG1 (عاد غير مربوط) ليس في «يحتاج ربط» بوسم reappeared — بقايا استثناء التجاهل؟");
  if (!M.waitingLeft.includes("W3")) fails.push("٢: W3 (غائب) خرج من الانتظار خطأً");
  if (M.waitingLeft.includes("W1") || M.waitingLeft.includes("W2")) fails.push("٣: العائد لم يُزَل من الانتظار");
  if (!(M.reappearedSet.includes("W1") && M.reappearedSet.includes("W2"))) fails.push("٣: reappearedSet لا يشمل W1/W2 (كشف العودة — يشمل المربوط بالكود المُحَلّ)");

  // A1 المطابَق العادي
  if (!(M.qtyOf.A1 === 9 || M.qtyOf.A1 === "9")) fails.push(`A1 المطابَق: كمية ${M.qtyOf.A1} ≠ 9`);

  // ===== الأب has_variants=Yes ⇒ صفر صفوف كميات (سلوكي معزول ذو أسنان) =====
  const PVc = await bootRead(browser, curHtml, parentQtyCfg());
  if (PVc.err) fails.push("مشهد الأب رمى: " + PVc.err);
  if (PVc.qtySkus.includes("PV")) fails.push("الأب: PV (has_variants=Yes وله كود مستودع) دخل ملف الكميات (يجب صفر صفوف)");
  if (!PVc.qtySkus.includes("A1")) fails.push("مشهد الأب: A1 الضابط غائب عن ملف الكميات (مقارنة عابثة)");
  notes.push(`الأب PV: qty=[${PVc.qtySkus}] (PV يغيب · A1 حاضر)`);
  // أسنان: الأب محميّ بدفاع عميق (continue الحلقة ＋ stripHasVar النهائية) — يجب كسر الاثنين ليتغيّر السلوك فعلاً
  const pvMut = curHtml
    .replace("if (parentRaws.has(rawKey)) { cls.parent++; continue; }", "if (parentRaws.has(rawKey)) { cls.parent++; }")
    .replace("qtyRows = stripHasVar(qtyRows); qtyCount = qtyRows.length - 1;", "qtyCount = qtyRows.length - 1;");
  if (pvMut === curHtml) fails.push("أسنان الأب: تعذّر تطبيق الطفرة (لم يُطابَق استبعاد الأب/stripHasVar)");
  else { const PT = await bootRead(browser, pvMut, parentQtyCfg()); if (!PT.qtySkus.includes("PV")) fails.push("أسنان الأب: بعد كسر الحارسين بقي PV خارج ملف الكميات — الاختبار بلا أسنان"); else notes.push(`أسنان الأب (بكسر continue ＋ stripHasVar): qty=[${PT.qtySkus}] ⇒ PV دخل (الاختبار له أسنان)`); }

  // ===== ٤: applyDecision يعكس القرار فوراً (جديد غير مطابَق ⇒ wait ⇒ يدخل ملف الكميات بـ0 فوراً) =====
  if (M.qtySkus.includes("NEW1")) fails.push("٤ (خطّ أساس): NEW1 الجديد ظهر في ملف الكميات قبل أي قرار");
  const D = await bootRead(browser, curHtml, { ...masterCfg(), decision: { type: "wait", raw: "NEW1", skuN: "NEW1" } });
  if (D.err) fails.push("مشهد القرار رمى: " + D.err);
  if (!(D.qtyOf.NEW1 === 0 || D.qtyOf.NEW1 === "0")) fails.push(`٤: بعد applyDecision(wait NEW1) NEW1 غير مصفّر في ملف الكميات (=${D.qtyOf.NEW1}) — run(true) لم يعكس القرار فوراً`);
  notes.push(`قرار: NEW1 قبل=${M.qtySkus.includes("NEW1") ? "موجود" : "غائب"} · بعد wait ⇒ كمية=${D.qtyOf.NEW1}`);
  // أسنان ٤: بحذف run(true) من applyDecision لا يعكس القرار (NEW1 يبقى خارج ملف الكميات)
  const mutated = curHtml.replace("run(true);   // يعكس القرار فوراً في الملفّين", "/*no-run*/;   // معطّل للتحقّق");
  if (mutated === curHtml) fails.push("أسنان ٤: تعذّر تطبيق الطفرة (لم يُطابَق run(true) في applyDecision)");
  else {
    const T = await bootRead(browser, mutated, { ...masterCfg(), decision: { type: "wait", raw: "NEW1", skuN: "NEW1" } });
    if (T.qtyOf.NEW1 === 0 || T.qtyOf.NEW1 === "0") fails.push("أسنان ٤: بلا run(true) بقي NEW1 مصفّراً — الاختبار بلا أسنان");
    notes.push(`أسنان ٤ (بلا run(true)): NEW1 كمية=${T.qtyOf.NEW1 === undefined ? "غائب عن الملف (صحيح)" : T.qtyOf.NEW1}`);
  }

  // ===== تشخيص عطل ١: صنف كميته 0 أصلاً في زد ⇒ wait ⇒ لا صفّ كميات (stripNoChangeQty) لكنه يُخفى إن كان منشوراً بسيطاً =====
  const Z0 = await bootRead(browser, curHtml, {
    stData: { sheetName: "P", header: HEADER, rows: [HEADER, Z("ZP", "0", "300", { pub: "Yes" })] },
    whRows: [], lastMerge: merge([]), manualMap: {}, waiting: [], history: [],
    opts: { price: "incl", absent: "keep", lowzero: "off", split: "equal" }, uploaded: false, callHook: false,
    decision: { type: "wait", raw: "ZP", skuN: "ZP" },
  });
  if (!(Z0.qtySkus.includes("ZP") && Number(Z0.qtyOf.ZP) === 0)) fails.push(`عطل١-تشخيص: ZP «غير متوفر» (زد=0) يجب أن يبقى في ملف الكميات بقيمة 0 (لا يُسقطه stripNoChangeQty — المرآة قد تكون متقادمة) — وُجد: ${Z0.qtySkus.includes("ZP") ? Z0.qtyOf.ZP : "غائب"}`);
  if (!Z0.priceSkus.includes("ZP")) fails.push("عطل١-تشخيص: ZP المنشور البسيط لم يُخفَ (published=No) — مسار الإخفاء معطّل");
  notes.push(`عطل١ تشخيص: ZP(زد qty 0، منشور بسيط) بعد wait ⇒ كميات=${Z0.qtySkus.includes("ZP") ? "موجود بـ" + Z0.qtyOf.ZP + " (صحيح — «غير متوفر» يُصدَّر دائماً)" : "غائب(خطأ)"} · أسعار=${Z0.priceSkus.includes("ZP") ? "published=No (يُخفى)" : "لا صفّ"}`);

  // ===== عطل ٢: تفعيل btFilter لا يغيّر عدّادات الشريط (المحسوب من الخام) =====
  const CC = await bootRead(browser, curHtml, countsCfg());
  const cp = CC.countsProbe || {};
  if (!(cp.offN === cp.onN && cp.offA === cp.onA)) fails.push(`عطل٢: العدّاد تغيّر بالفلتر (يحتاج قرار ${cp.offN}→${cp.onN} · غائب ${cp.offA}→${cp.onA})`);
  notes.push(`عطل٢: الفلتر مُطفأ/مُفعّل ⇒ يحتاج قرار ${cp.offN}/${cp.onN} · غائب ${cp.offA}/${cp.onA} (يجب تطابقهما)`);
  const CCold = await bootRead(browser, showAt("4f66288"), countsCfg());
  const cpo = CCold.countsProbe || {};
  if (cpo.offN === cpo.onN && cpo.offA === cpo.onA) fails.push(`أسنان عطل٢: على 4f66288 لم يتغيّر العدّاد بالفلتر (${cpo.offN}/${cpo.onN}) — بلا أسنان`);
  notes.push(`أسنان عطل٢ (4f66288 قبل الإصلاح): يحتاج قرار ${cpo.offN}→${cpo.onN} · غائب ${cpo.offA}→${cpo.onA} (يتغيّر = العطل)`);

  // ===== إصلاح البانر: حذف رابط ⇒ الملفّان يعكسانه فوراً (delMap → run(true)) =====
  const DMb = await bootRead(browser, curHtml, delmapCfg());
  const DMd = await bootRead(browser, curHtml, { ...delmapCfg(), decision: { type: "delmap", sku: "MAP1" } });
  if (!(DMb.qtyOf.MAP1 === 9 || DMb.qtyOf.MAP1 === "9")) fails.push(`delMap خطّ أساس: MAP1 المربوط ليس في الكميات (=${DMb.qtyOf.MAP1})`);
  // §إلغاء الربط = **تصحيح لا إخفاء**: الصنف يعود إلى «يحتاج ربط»، لا يُصفَّر ولا يُخفى.
  // (كان في الدفعة ٥ يُصفَّر لأن matchedHistory تراكمي؛ unlinkedSet تستثنيه الآن.)
  // الفحص ما زال يثبت الفوريّة: قبل الحذف 9 في الملف، وبعده خارجه تماماً.
  if ("MAP1" in DMd.qtyOf) fails.push(`إلغاء الربط: MAP1 ما زال في ملف الكميات (=${DMd.qtyOf.MAP1}) — يجب أن يخرج، فالتصحيح لا يُصدِّر شيئاً`);
  if (String((DMd.pubOf || {}).MAP1 || "").toLowerCase() === "no") fails.push("إلغاء الربط: MAP1 أُخفي (published=No) — التصحيح ليس إخفاءً");
  if (!DMd.unmatched.some(u => u.sku === "MAP1")) fails.push("إلغاء الربط: MAP1 لم يعد إلى «يحتاج ربط»");
  if (DMd.absent.includes("MAP1")) fails.push("إلغاء الربط: MAP1 صُنّف «غائباً عن المخزن» — الاستثناء لم يعمل");
  notes.push(`إلغاء الربط: قبل=${DMb.qtyOf.MAP1} · بعد=${"MAP1" in DMd.qtyOf ? DMd.qtyOf.MAP1 : "خارج الملف(صحيح)"} · في «يحتاج ربط»=${DMd.unmatched.some(u => u.sku === "MAP1")} · غائب=${DMd.absent.includes("MAP1")}`);
  const DMo = await bootRead(browser, showAt("831c299"), { ...delmapCfg(), decision: { type: "delmap", sku: "MAP1" } });
  if (!("MAP1" in DMo.qtyOf)) fails.push("أسنان delMap: على 831c299 اختفى MAP1 رغم markDirty (بلا run(true)) — بلا أسنان");
  notes.push(`أسنان delMap (831c299): بعد delMap MAP1=${"MAP1" in DMo.qtyOf ? DMo.qtyOf.MAP1 : "غائب"} (يبقى = العطل القديم)`);

  // ===== ج-١ حياد: before(1a036f4، فيه isInf) == after(8bb0486) =====
  const before = await bootRead(browser, showAt("8bb0486^"), infCfg());
  const after = await bootRead(browser, showAt("8bb0486"), infCfg());
  if (before.err) notes.push("before pageerr: " + (before._pageerrors || []).join(" | "));
  const b = { qty: before.qtyRows, price: before.priceRows }, a = { qty: after.qtyRows, price: after.priceRows };
  if (!eq(b, a)) fails.push("ج-١: الملفّان اختلفا قبل/بعد حذف isInf (ليسا متطابقين!)");
  if (before.qtyRows.length <= 1) fails.push("ج-١: مقارنة عابثة — ملف الكميات فارغ (A1 الضابط مفقود)");
  if (before.qtySkus.includes("INF1") || after.qtySkus.includes("INF1")) fails.push("ج-١: INF1 دخل الكميات في إحدى النسختين");
  notes.push(`ج-١ حياد: before.qty=[${before.qtySkus}] == after.qty=[${after.qtySkus}] ⇒ ${eq(b, a)}`);

  // ===== الدفعة ٥: «غائب عن المخزن» ⇒ كمية 0 ＋ published=No دائماً =====
  // المنطقة كانت بلا حارس. الـfixture تمرّر absent:"keep" عمداً — فنجاحُها يثبت أن
  // التصفير صار **قاعدة لا خياراً**، ورسوبُها على النسخة قبل التغيير يثبت الأسنان.
  const AB = await bootRead(browser, curHtml, absentCfg());
  if (AB.err) fails.push("الدفعة٥: خطأ تشغيل — " + AB.err);
  const q = AB.qtyOf || {}, p = AB.pubOf || {};
  // (أ) الضابط: المطابَق لم يتأثّر
  if (!AB.qtySkus.includes("AB0")) fails.push("الدفعة٥: AB0 المطابَق غاب عن ملف الكميات — التغيير مسّ المسار العادي");
  if (Number(q.AB0) !== 9) fails.push(`الدفعة٥: AB0 كميته ${q.AB0} لا 9 (المطابَق يجب أن يبقى على كميته)`);
  // (ب) الغائب بتاريخ مطابقة ⇒ 0 في الكميات
  if (Number(q.AB1) !== 0) fails.push(`الدفعة٥: AB1 (غائب · منشور · كمية زد 7) كميته المُصدَّرة ${q.AB1} لا 0`);
  if (Number(q.AB2) !== 0) fails.push(`الدفعة٥: AB2 (غائب · مربوط يدوياً) كميته المُصدَّرة ${q.AB2} لا 0`);
  // (ج) الغائب البسيط المنشور ⇒ published=No في الأسعار
  if (String(p.AB1 || "").toLowerCase() !== "no") fails.push(`الدفعة٥: AB1 لم يُخفَ في ملف الأسعار (published=${p.AB1})`);
  if (String(p.AB2 || "").toLowerCase() !== "no") fails.push(`الدفعة٥: AB2 لم يُخفَ في ملف الأسعار (published=${p.AB2})`);
  // (د) lastAbsent يحوي الغائبين، ولا يدخلون «يحتاج ربط»
  for (const k of ["AB1", "AB2"]) {
    if (!AB.absent.includes(k)) fails.push(`الدفعة٥: ${k} ليس في lastAbsent`);
    if (AB.unmatched.some(u => u.sku === k)) fails.push(`الدفعة٥: ${k} دخل «يحتاج ربط» (يجب أن يبقى غائباً)`);
  }
  // (هـ) المصفَّر أصلاً في زد يُسقطه stripNoChangeQty — لا استيراد عبثي
  if (AB.qtySkus.includes("ABZ")) fails.push("الدفعة٥: ABZ (كمية زد 0 أصلاً) دخل ملف الكميات — stripNoChangeQty لم يُسقطه");
  // (و) المتغيّر الغائب: يُصفَّر لكن لا published على صفّه (النشر يُدار من الأب)
  if (Number(q.ABV) !== 0) fails.push(`الدفعة٥: ABV (متغيّر غائب) كميته ${q.ABV} لا 0`);
  if (String(p.ABV || "").toLowerCase() === "yes") fails.push("الدفعة٥: ABV المتغيّر حمل published=Yes (النشر يُدار من الأب)");
  notes.push(`الدفعة٥ الغائب: qty=[${AB.qtySkus}] · AB1=${q.AB1}/pub=${p.AB1} · AB2=${q.AB2}/pub=${p.AB2} · ABV=${q.ABV} · lastAbsent=[${AB.absent}]`);

  // ===== أسنان الدفعة ٥: على النسخة قبل التغيير (absent:keep فعّال) لا تصفير =====
  const ABOLD = await bootRead(browser, showAt("079e39e"), absentCfg());
  const oldZeroed = ABOLD.qtySkus.includes("AB1");
  if (oldZeroed) fails.push("أسنان الدفعة٥: النسخة القديمة صفّرت AB1 أيضاً — الفحص بلا أسنان");
  notes.push(`أسنان الدفعة٥ (079e39e): AB1 في الكميات=${oldZeroed} (يجب false — keep كان يعمل)`);

  // ===== أسنان ج-٣: على 917989d (قبل نقل العودة) W1 يُطابَق تلقائياً ⇒ «تم تحديثه» لا «يحتاج قرار» =====
  const OLD = await bootRead(browser, showAt("917989d"), masterCfg());
  const oldW1Updated = OLD.updated.some(u => u.sku === "W1");
  const oldW1Reap = OLD.unmatched.some(u => u.sku === "W1" && u.reappeared);
  if (!oldW1Updated || oldW1Reap) fails.push(`أسنان ج-٣: على 917989d توقّعنا W1 في «تم تحديثه» بلا reappeared (السلوك القديم)، فوجدنا updated=${oldW1Updated} reappeared=${oldW1Reap} — الاختبار بلا أسنان`);
  notes.push(`أسنان ج-٣ (917989d): W1 في updated=${oldW1Updated} · unmatched-reappeared=${oldW1Reap} (يؤكّد اختلاف السلوك عن الحالي)`);

  // ===== ٥أ G-SHARE: توزيع الكمية على المتغيّرات (القيمة: 7 ⇒ 3+2+2، المجموع == 7) =====
  const SH = await bootRead(browser, curHtml, shareCfg());
  if (SH.err) fails.push("G-SHARE رمى: " + SH.err);
  const s1 = Number(SH.qtyOf["80151.1"]), s2 = Number(SH.qtyOf["80151.2"]), s3 = Number(SH.qtyOf["80151.3"]);
  if (!(s1 === 3 && s2 === 2 && s3 === 2)) fails.push(`G-SHARE: توزيع 7 على 3 = [${s1},${s2},${s3}] (متوقّع 3,2,2 — الباقي للأول)`);
  if (s1 + s2 + s3 !== 7) fails.push(`G-SHARE: مجموع الحصص ${s1 + s2 + s3} ≠ 7 (مخزون وهميّ أو مبخّر يصل زد)`);
  notes.push(`٥أ G-SHARE: [${s1},${s2},${s3}] مجموعها ${s1 + s2 + s3}`);
  // أسنان G-SHARE: إسقاط الباقي ⇒ 2+2+2=6 ≠ 7
  const shMut = curHtml.replace("shareByRaw.set(rk, base + (idx === 0 ? rem : 0))", "shareByRaw.set(rk, base)");
  if (shMut === curHtml) fails.push("أسنان G-SHARE: تعذّر تطبيق الطفرة (لم يُطابَق سطر التوزيع)");
  else { const SHT = await bootRead(browser, shMut, shareCfg()); const t = Number(SHT.qtyOf["80151.1"]) + Number(SHT.qtyOf["80151.2"]) + Number(SHT.qtyOf["80151.3"]); if (t === 7) fails.push("أسنان G-SHARE: بإسقاط الباقي بقي المجموع 7 — بلا أسنان"); else notes.push(`أسنان G-SHARE (بإسقاط الباقي): [${SHT.qtyOf["80151.1"]},${SHT.qtyOf["80151.2"]},${SHT.qtyOf["80151.3"]}] مجموعها ${t} (≠7 = العطل)`); }

  // ===== ٥أ G-OFFSET: زيادة المتغيّر في السعر (القيمة: 100 + 180 = 280) =====
  const OF = await bootRead(browser, curHtml, offsetCfg());
  if (OF.err) fails.push("G-OFFSET رمى: " + OF.err);
  if (Number(OF.priceOf["80151.1"]) !== 280) fails.push(`G-OFFSET: سعر المتغيّر المُصدَّر ${OF.priceOf["80151.1"]} (متوقّع 280 = 100 + زيادة 180)`);
  notes.push(`٥أ G-OFFSET: price(80151.1)=${OF.priceOf["80151.1"]}`);
  // أسنان G-OFFSET: إسقاط الزيادة ⇒ 100 = سعر زد ⇒ لا يدخل ملف الأسعار (أو 100)
  const ofMut = curHtml.replace("const finalP = whBase + offset;", "const finalP = whBase;");
  if (ofMut === curHtml) fails.push("أسنان G-OFFSET: تعذّر تطبيق الطفرة (لم يُطابَق سطر finalP)");
  else { const OFT = await bootRead(browser, ofMut, offsetCfg()); if (Number(OFT.priceOf["80151.1"]) === 280) fails.push("أسنان G-OFFSET: بإسقاط الزيادة بقي السعر 280 — بلا أسنان"); else notes.push(`أسنان G-OFFSET (بإسقاط الزيادة): price(80151.1)=${OFT.priceOf["80151.1"] === undefined ? "غائب عن ملف الأسعار (100=سعر زد)" : OFT.priceOf["80151.1"]} (≠280 = العطل)`); }

  // ===== ٥ب G-LOWVAL: تصفير القيمة المنخفضة (القيمة: 300/2 ⇒ qty=0 · 500/2 ⇒ qty=2) =====
  const LZ = await bootRead(browser, curHtml, lowValCfg());
  if (LZ.err) fails.push("G-LOWVAL رمى: " + LZ.err);
  if (Number(LZ.qtyOf["LV"]) !== 0) fails.push(`G-LOWVAL: LV (سعر 300<400 · كمية 2≤3) qty=${LZ.qtyOf["LV"]} (متوقّع 0)`);
  if (Number(LZ.qtyOf["HV"]) !== 2) fails.push(`G-LOWVAL: HV (سعر 500≥400) qty=${LZ.qtyOf["HV"]} (متوقّع 2 — لا يُصفَّر)`);
  notes.push(`٥ب G-LOWVAL: LV=${LZ.qtyOf["LV"]} · HV=${LZ.qtyOf["HV"]}`);
  const lzMut = curHtml.replace("valForRule < (opts.lowPrice || 400)", "valForRule < 0");   // القاعدة لا تفعّل أبداً
  if (lzMut === curHtml) fails.push("أسنان G-LOWVAL: تعذّر تطبيق الطفرة");
  else { const LZT = await bootRead(browser, lzMut, lowValCfg()); if (Number(LZT.qtyOf["LV"]) === 0) fails.push("أسنان G-LOWVAL: بتعطيل القاعدة بقي LV مصفّراً — بلا أسنان"); else notes.push(`أسنان G-LOWVAL (بتعطيل القاعدة): LV=${LZT.qtyOf["LV"]} (≠0 = العطل: الرخيص شبه الفارغ يُباع)`); }

  // ===== G-LOWVAL2: الحكم بإجمالي الكود لا الحصة (كود 8 على 4 متغيّرات حصة 2≤3 رخيصة ⇒ تنجو · مفرد 2 ⇒ يُصفَّر كما كان) =====
  const L2 = await bootRead(browser, curHtml, lowVal2Cfg());
  if (L2.err) fails.push("G-LOWVAL2 رمى: " + L2.err);
  for (const v of ["V.1", "V.2", "V.3", "V.4"]) if (Number(L2.qtyOf[v]) !== 2) fails.push(`G-LOWVAL2: ${v} (إجمالي الكود 8>3 · حصة 2) qty=${L2.qtyOf[v]} (متوقّع 2 — تنجو بالحكم على الإجمالي)`);
  if (Number(L2.qtyOf["SGL"]) !== 0) fails.push(`G-LOWVAL2: SGL (مفرد إجماله 2≤3) qty=${L2.qtyOf["SGL"]} (متوقّع 0 — المفرد كما كان)`);
  notes.push(`G-LOWVAL2: V.1..4=[${["V.1", "V.2", "V.3", "V.4"].map(v => L2.qtyOf[v]).join(",")}] · SGL=${L2.qtyOf["SGL"]}`);
  const l2Mut = curHtml.replace("codeTotalQty <= lowQtyLim", "whQtyReal <= lowQtyLim");   // العودة للحكم بالحصة = العطل قبل الإصلاح
  if (l2Mut === curHtml) fails.push("أسنان G-LOWVAL2: تعذّر تطبيق الطفرة (لم أجد codeTotalQty <= lowQtyLim)");
  else { const L2T = await bootRead(browser, l2Mut, lowVal2Cfg()); if (Number(L2T.qtyOf["V.1"]) === 2) fails.push("أسنان G-LOWVAL2: بالعودة للحصة بقيت V.1=2 — بلا أسنان"); else notes.push(`أسنان G-LOWVAL2 (بالعودة للحصة): V.1=${L2T.qtyOf["V.1"]} (≠2 = العطل: كود 8 حقيقيّ يُصفَّر لأن حصصه ≤3)`); }

  // ===== G-ABSENT-ONCE: قاعدة الغائب ذاتيّة التصحيح (قياس حالة زد) — قفل بلا تغيير منطق =====
  const AO = await bootRead(browser, curHtml, absentOnceCfg());
  if (AO.err) fails.push("G-ABSENT-ONCE رمى: " + AO.err);
  if (Number(AO.qtyOf["ABSA"]) !== 0) fails.push(`G-ABSENT-ONCE: ABSA (غائب زد كمية=5) qty=${AO.qtyOf["ABSA"]} (متوقّع 0 — أوّل مرّة)`);
  if (String(AO.pubOf["ABSA"]).toLowerCase() !== "no") fails.push(`G-ABSENT-ONCE: ABSA published=${AO.pubOf["ABSA"]} (متوقّع No — يُخفى أوّل مرّة)`);
  if ("ABSB" in AO.qtyOf) fails.push(`G-ABSENT-ONCE: ABSB (غائب زد 0/غير منشور) في ملف الكميات (=${AO.qtyOf["ABSB"]}) — يجب ألّا يُصدَّر (strip يُسقطه)`);
  if (AO.priceSkus.includes("ABSB")) fails.push("G-ABSENT-ONCE: ABSB في ملف الأسعار — يجب ألّا يُعاد إخفاؤه (published≠yes)");
  if (Number(AO.qtyOf["RET"]) !== 7) fails.push(`G-ABSENT-ONCE: RET (عاد باركوده · مخزون 7) qty=${AO.qtyOf["RET"]} (متوقّع 7 — يُصدَّر بكميته)`);
  notes.push(`G-ABSENT-ONCE: ABSA=[qty ${AO.qtyOf["ABSA"]}·pub ${AO.pubOf["ABSA"]}] · ABSB=[كميات:${"ABSB" in AO.qtyOf ? AO.qtyOf["ABSB"] : "خارج"}·أسعار:${AO.priceSkus.includes("ABSB") ? "داخل" : "خارج"}] · RET qty=${AO.qtyOf["RET"]}`);
  const aoMut = curHtml.replace("cur === newQ) { dropped++; continue; }", "cur === newQ) { dropped++; }");   // كسر strip: لا يُسقط المطابق ⇒ ABSB يدخل الملف
  if (aoMut === curHtml) fails.push("أسنان G-ABSENT-ONCE: تعذّر تطبيق الطفرة (لم أجد سطر strip)");
  else { const AOT = await bootRead(browser, aoMut, absentOnceCfg()); if (!("ABSB" in AOT.qtyOf)) fails.push("أسنان G-ABSENT-ONCE: بكسر strip بقي ABSB خارج الملف — بلا أسنان"); else notes.push(`أسنان G-ABSENT-ONCE (بكسر strip): ABSB=${AOT.qtyOf["ABSB"]} (دخل الملف = العطل: يُعاد تصدير المصفَّر أصلاً ⇒ حشو)`); }

  // ===== G-EXCLUDE: الاستبعاد من المطابقة تامّ (لا عدّاد ولا ملف ولا تصنيف) · البادئة بادئةً لا وسطاً · الإلغاء يعيده =====
  const EX = await bootRead(browser, curHtml, excludeCfg(true));
  if (EX.err) fails.push("G-EXCLUDE رمى: " + EX.err);
  const gone = s => !EX.qtySkus.includes(s) && !EX.priceSkus.includes(s) && !EX.unmatched.some(u => u.sku === s) && !EX.absent.includes(s) && !EX.updated.some(u => u.sku === s);
  if (!gone("KSA.1.2.3")) fails.push("G-EXCLUDE: KSA.1.2.3 (قاعدة) ظهر في مخرجات المطابقة — يجب أن يختفي تماماً");
  if (!gone("0523")) fails.push("G-EXCLUDE: 0523 (يدوي) ظهر في مخرجات المطابقة — يجب أن يختفي تماماً");
  if (!EX.unmatched.some(u => u.sku === "X-KSA-9")) fails.push("G-EXCLUDE: X-KSA-9 (KSA وسطاً لا بادئةً) استُبعد خطأً — يجب أن يبقى");
  if (!(EX.qtyOf["CTL"] === 9 || EX.qtyOf["CTL"] === "9")) fails.push(`G-EXCLUDE: CTL الضابط لم يُطابَق (qty=${EX.qtyOf["CTL"]})`);
  notes.push(`G-EXCLUDE: KSA.1.2.3 غائب=${gone("KSA.1.2.3")} · 0523 غائب=${gone("0523")} · X-KSA-9 حاضر=${EX.unmatched.some(u => u.sku === "X-KSA-9")} · CTL=${EX.qtyOf["CTL"]}`);
  const EXoff = await bootRead(browser, curHtml, excludeCfg(false));   // أسنان ①: بلا استبعاد ⇒ KSA.1.2.3 يظهر في «يحتاج ربط»
  if (!EXoff.unmatched.some(u => u.sku === "KSA.1.2.3")) fails.push("أسنان G-EXCLUDE①: بلا استبعاد لم يظهر KSA.1.2.3 — بلا أسنان");
  else notes.push("أسنان G-EXCLUDE① (بلا استبعاد): KSA.1.2.3 في «يحتاج ربط» (= يعود عند الإلغاء)");
  const exMut = curHtml.replace("stData = { ...stDataFull, rows: keep };", "stData = stDataFull;");   // أسنان ②: تعطيل الفلترة
  if (exMut === curHtml) fails.push("أسنان G-EXCLUDE②: تعذّر تطبيق الطفرة");
  else { const EXM = await bootRead(browser, exMut, excludeCfg(true)); if (!EXM.unmatched.some(u => u.sku === "KSA.1.2.3")) fails.push("أسنان G-EXCLUDE②: بتعطيل applyExclusions لم يظهر KSA.1.2.3 — بلا أسنان"); else notes.push("أسنان G-EXCLUDE② (بتعطيل الفلترة): KSA.1.2.3 ظهر (= العطل)"); }

  // ===== G-POSEXCEPT: فكّ النسب الموضعيّ (C1 يرث كود PC ⇒ استثناؤه ⇒ «يحتاج ربط» لا «غائب») =====
  const PB = await bootRead(browser, curHtml, posExceptCfg(false, false));   // baseline: door-4 يطابق C1
  if (PB.err) fails.push("G-POSEXCEPT رمى: " + PB.err);
  if (!PB.updated.some(u => u.sku === "C1")) fails.push("G-POSEXCEPT baseline: C1 لم يُطابَق عبر الأب (door-4)");
  if (!(PB.posOf && PB.posOf["C1"])) fails.push("G-POSEXCEPT: C1 ليس posMatched (لا يظهر زرّ الفكّ)");
  const PE = await bootRead(browser, curHtml, posExceptCfg(true, false));    // استثناء أوّليّ ⇒ standalone
  if (PE.updated.some(u => u.sku === "C1")) fails.push("G-POSEXCEPT: C1 المستثنى ما زال مطابَقاً");
  if (!PE.unmatched.some(u => u.sku === "C1")) fails.push("G-POSEXCEPT: C1 المستثنى ليس «يحتاج ربط»");
  if (PE.absent && PE.absent.includes("C1")) fails.push("G-POSEXCEPT: C1 المستثنى صار «غائباً» (خطر التصفير)");
  const PA = await bootRead(browser, curHtml, posExceptCfg(false, "C1"));    // الإجراء: history=[C1] ثمّ فكّ ⇒ يُحذف من matched_history
  if (PA.err) fails.push("G-POSEXCEPT action رمى: " + PA.err);
  if (PA.updated.some(u => u.sku === "C1")) fails.push("G-POSEXCEPT action: C1 ما زال مطابَقاً بعد الفكّ");
  if (PA.absent && PA.absent.includes("C1")) fails.push("G-POSEXCEPT action: C1 صار «غائباً» بعد الفكّ — لم يُحذف من matched_history (خطر التصفير — #4)");
  if (!PA.unmatched.some(u => u.sku === "C1")) fails.push("G-POSEXCEPT action: C1 ليس «يحتاج ربط» بعد الفكّ");
  notes.push(`G-POSEXCEPT: baseline C1 posMatched=${PB.posOf ? PB.posOf["C1"] : "?"} · استثناء⇒unmatched=${PE.unmatched.some(u => u.sku === "C1")} · فكّ⇒absent=${PA.absent && PA.absent.includes("C1")}`);
  // أسنان ①: بلا حذف من parentOf ⇒ C1 يبقى مطابَقاً رغم الاستثناء
  const p1 = curHtml.replace("if (typeof posExceptions !== \"undefined\" && posExceptions.size) for (const rk in parentOf) if (posExceptions.has(rk)) delete parentOf[rk];", "/* حذف الاستثناء مُعطّل (المعطوب) */");
  if (p1 === curHtml) fails.push("أسنان G-POSEXCEPT①: تعذّر تطبيق الطفرة");
  else { const PET = await bootRead(browser, p1, posExceptCfg(true, false)); if (!PET.updated.some(u => u.sku === "C1")) fails.push("أسنان G-POSEXCEPT①: بلا حذف من parentOf بقي C1 غير مطابَق — بلا أسنان"); else notes.push("أسنان G-POSEXCEPT① (بلا حذف parentOf): C1 ما زال يرث كود الأب"); }
  // أسنان ②: بلا حذف من matched_history في unlinkPositional ⇒ C1 يصير «غائباً» بعد الفكّ
  const p2 = curHtml.replace("  await removeFromMatchedHistory(s);   // ⚠ حاسم: وإلّا صنّفه run «غائباً» (له تاريخ) ⇒ صُفّر ＋ أُخفي", "  /* removeFromMatchedHistory مُعطّل (المعطوب) */");
  if (p2 === curHtml) fails.push("أسنان G-POSEXCEPT②: تعذّر تطبيق الطفرة");
  else { const PAT = await bootRead(browser, p2, posExceptCfg(false, "C1")); if (!(PAT.absent && PAT.absent.includes("C1"))) fails.push("أسنان G-POSEXCEPT②: بلا حذف matched_history لم يصر C1 «غائباً» — بلا أسنان"); else notes.push("أسنان G-POSEXCEPT② (بلا حذف matched_history): C1 صار «غائباً» (= خطر التصفير #4)"); }

  // ===== ٥ب G-REPUB: إعادة النشر No→Yes (القيمة: published=Yes للبسيط العائد له مخزون) =====
  const RP = await bootRead(browser, curHtml, repubCfg());
  if (RP.err) fails.push("G-REPUB رمى: " + RP.err);
  if (String(RP.pubOf["RP"]).toLowerCase() !== "yes") fails.push(`G-REPUB: RP (بسيط No + مخزون 9) published=${RP.pubOf["RP"]} (متوقّع Yes — وإلا بقي مخفيّاً)`);
  notes.push(`٥ب G-REPUB: RP published=${RP.pubOf["RP"]}`);
  const rpMut = curHtml.replace('else if (simpleRepublish) pr[iPublished] = "Yes";', 'else if (simpleRepublish) pr[iPublished] = "No";');
  if (rpMut === curHtml) fails.push("أسنان G-REPUB: تعذّر تطبيق الطفرة");
  else { const RPT = await bootRead(browser, rpMut, repubCfg()); if (String(RPT.pubOf["RP"]).toLowerCase() === "yes") fails.push("أسنان G-REPUB: بكسر القلب بقي RP=Yes — بلا أسنان"); else notes.push(`أسنان G-REPUB (بكسر القلب): RP published=${RPT.pubOf["RP"]} (≠Yes = العطل: يبقى مخفيّاً رغم المخزون)`); }

  // ===== ٥ب G-INF: تحويل غير المحدود لعدد حقيقيّ (القيمة: infinite مطابَقة ⇒ qty=9، لا «infinite») =====
  const IV = await bootRead(browser, curHtml, infValCfg());
  if (IV.err) fails.push("G-INF رمى: " + IV.err);
  if (Number(IV.qtyOf["INFV"]) !== 9) fails.push(`G-INF: INFV (زد «infinite» · مستودع 9) qty=${IV.qtyOf["INFV"]} (متوقّع 9 عدداً — لا «infinite»)`);
  notes.push(`٥ب G-INF: INFV qty=${IV.qtyOf["INFV"]}`);
  const ivMut = curHtml.replace("const newQty = lowValZero ? 0 : whQtyReal;", "const newQty = lowValZero ? 0 : (isInf ? orig[iQty] : whQtyReal);");   // يعطّل التحويل
  if (ivMut === curHtml) fails.push("أسنان G-INF: تعذّر تطبيق الطفرة");
  else { const IVT = await bootRead(browser, ivMut, infValCfg()); if (Number(IVT.qtyOf["INFV"]) === 9) fails.push("أسنان G-INF: بتعطيل التحويل بقي INFV=9 — بلا أسنان"); else notes.push(`أسنان G-INF (بتعطيل التحويل): INFV qty=${IVT.qtyOf["INFV"]} (≠9 = العطل: يبقى «غير محدود» ⇒ بيع زائد)`); }
} finally { await browser.close(); }

console.log(notes.map(n => "  · " + n).join("\n"));
if (fails.length) { console.error("\n✗ فشل المشغّل السلوكي:\n" + fails.map(f => "  ✗ " + f).join("\n")); process.exit(1); }
console.log("\n✅ المشغّل السلوكي: كل الادّعاءات (ج-١ حياد · ٤ فورية · ٥ إجماع · صمام التخفيض · ٣+١ العودة · ٥أ توزيع 3+2+2 · offset 280 · ٥ب lowVal 0 · lowVal2 إجمالي-الكود · absent-once ذاتيّ التصحيح · exclude تامّ · pos-except فكّ النسب · republish Yes · inf 9) مثبتة سلوكياً بالقيمة، وأسنان كلٍّ مؤكَّدة على الطفرة.");
