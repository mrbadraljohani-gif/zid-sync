// ============================================================================
// G-APP-SETTINGS — إعدادات المطابقة المشتركة مصدرها القاعدة (app_settings) لا localStorage الجهاز.
//   الحادثة: الدربيل 460038 (490 ر.س · كمية 1) — جهاز بحدّ سعر أعلى يُخفيه «قيمة منخفضة» وجهاز بالحدّ 400
//   يعيد نشره، فتبادل الحسابان الإخفاء والنشر أسابيع. السبب: opts.lowPrice في localStorage لكل جهاز.
//   يشغّل الدوال الحقيقية (loadAppSettingsFromDB · setOpt · setLowThreshold) على خادم localhost:
//     ① قيم القاعدة تُطبَّق (420 — مختلفة عن الافتراضيّ 400 عمداً) وتُزال المفاتيح المشتركة من localStorage
//     ② غير المالك: «الخيارات» غير مركّبة · نداء الكتابة المباشر مرفوض بلا كتابة
//     ③ المالك: القاعدة أوّلاً ثم الذاكرة ＋ إعادة بناء الملفّين (ومنها price — كان لا يعيد البناء)
//     ④ فشل الكتابة ⇒ الذاكرة والواجهة بلا تغيير
//     ⑤ الجدول غير منشأ ⇒ توقّف كامل (settingsIncomplete) ＋ تحذير صريح ＋ الكتابة مرفوضة (لا رجوع لإعدادات الجهاز)
//     ⑥ قيمة شاذّة في القاعدة ⇒ توقّف كامل (لا تصل run ولا تُستبدَل بقيمة أخرى)
//   ＋ إعادة التحميل: عودة التبويب (visibilitychange) وقبل كل run ⇒ قيمة جديدة من حساب آخر تُطبَّق ＋ إعادة بناء الملفّين
//   ＋ setLowThreshold بنجاح جزئيّ ⇒ رسالة بما حُفظ وما لم يُحفظ ＋ الحقلان بالقيم الفعليّة
//   ＋ الإقلاع لا يأخذ قيم الجهاز (600/excl في localStorage لا تصل opts) · التعافي: تحميل سليم بعد الفشل يرفع التوقّف
//   (إثبات أنّ الفشل يوقف run والملفّين فعلاً: tests/perf/settings-stop.mjs — G-SETTINGS-STOP)
// --broken: loadAppSettingsFromDB لا يطبّق قيم القاعدة ⇒ يبقى الافتراضيّ 400 لا 420 ⇒ يرسب.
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
  const ANCHOR = "opts[optKey] = v; settingsMeta[r.key]";
  if (!html.includes(ANCHOR)) { console.error("✗ (--broken) لم أجد سطر تطبيق قيم القاعدة في loadAppSettingsFromDB"); process.exit(2); }
  html = html.replace(ANCHOR, "settingsMeta[r.key]");
}
function findChrome(){const c=[process.env.CHROME_PATH||"","/Applications/Google Chrome.app/Contents/MacOS/Google Chrome","/usr/bin/google-chrome-stable","/usr/bin/google-chrome"];for(const x of c)if(x&&existsSync(x))return x;for(const n of ["google-chrome-stable","google-chrome","chromium"])try{return execFileSync("bash",["-lc","command -v "+n]).toString().trim();}catch{}return"";}
const server = createServer((req, res) => {
  const u = (req.url || "/").split("?")[0];
  if (u === "/version.txt") { res.setHeader("Content-Type", "text/plain"); return res.end("test"); }
  res.setHeader("Content-Type", "text/html; charset=utf-8"); res.end(html);
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
const port = server.address().port;
const b = await puppeteer.launch({ executablePath: findChrome(), headless: "new", args: ["--no-sandbox"] });
const p = await b.newPage();
const pageErrors = [];
p.on("pageerror", e => pageErrors.push(String(e && e.message || e)));
// إعدادات «جهاز بدر» القديمة في localStorage قبل الإقلاع (حدّ أعلى من 490 ⇒ يُخفي الدربيل)
await p.evaluateOnNewDocument(() => { try { localStorage.setItem("zid-options-v1", JSON.stringify({ lowPrice: 600, lowQty: 3, price: "excl", lowzero: "on", split: "equal", inf: "skip" })); } catch {} });
await p.setRequestInterception(true);
p.on("request", r => { const u = r.url(); if (u.startsWith("http://127.0.0.1:" + port)) return r.continue(); if (/^https?:/.test(u)) return r.abort(); r.continue(); });
await p.goto("http://127.0.0.1:" + port + "/", { waitUntil: "load" });

const res = await p.evaluate(async () => {
  const out = {};
  out.boot = { lowPrice: opts.lowPrice, price: opts.price, stop: settingsIncomplete };   // يجب ألّا يكون 600/excl (الجهاز لا يُقرأ)
  const DBROWS = [
    { key: "low_price", value: { v: 420 }, updated_at: "2026-12-15T10:00:00Z", updated_by: "u-owner" },
    { key: "low_qty", value: { v: 3 } }, { key: "price_basis", value: { v: "incl" } },
    { key: "lowzero", value: { v: "on" } }, { key: "split", value: { v: "equal" } },
  ];
  const calls = [];
  sb = {}; dbOnline = true;
  db.activity = { async insert(t, s, d) { calls.push({ log: t, d }); } };
  db.settings = { async getAll() { return DBROWS.map(r => ({ ...r })); }, async set(k, v) { calls.push({ set: k, v, memAtWrite: opts[SHARED_SETTINGS[k]] }); } };
  let runs = 0; const realRun = run; run = () => { runs++; };
  const resEl = document.getElementById("result");

  // ① القاعدة تطغى على localStorage
  myRole = "admin"; mountOwnerOnly();   // غير المالك: «الخيارات» غير مركّبة في الـDOM أصلاً
  await loadAppSettingsFromDB();
  const loc = JSON.parse(localStorage.getItem(OPT_KEY) || "{}");
  out.afterLoad = { lowPrice: opts.lowPrice, lowQty: opts.lowQty, price: opts.price, src: settingsSource, locHasShared: ["lowPrice", "lowQty", "price", "lowzero", "split"].some(k => k in loc) };

  // ② غير المالك (admin): الصفحة غير مركّبة (لا أدوات أصلاً) · ونداء الكتابة المباشر مرفوض بلا كتابة (دفاع ثانٍ)
  const notMounted = !document.getElementById("lowPriceInp") && !document.getElementById("page-options");
  const refused = await saveSharedSetting("lowPrice", 600);
  out.nonOwner = { lowPrice: opts.lowPrice, refused: refused === false, sets: calls.filter(c => c.set).length, notMounted };

  // ③ المالك: القاعدة أوّلاً ثم الذاكرة ＋ إعادة البناء (price يعيد البناء الآن)
  myRole = "owner"; mountOwnerOnly(); renderSettingsNote();
  const inp = document.getElementById("lowPriceInp");
  out.ownerNote = (document.getElementById("settingsNote") || {}).textContent || "";
  resEl.style.display = "block"; stData = stData || [["sku"]]; whRows = whRows || [];
  calls.length = 0; runs = 0;
  inp.value = "450"; await setLowThreshold();
  const setCall = calls.find(c => c.set === "low_price");
  out.owner = { lowPrice: opts.lowPrice, wroteDb: !!setCall, memAtWrite: setCall ? setCall.memAtWrite : null, logged: calls.some(c => c.log === "setting_changed"), runs, disabled: inp.disabled };
  runs = 0;
  await setOpt(document.querySelector('.chip[data-group="price"][data-v="excl"]'));
  out.ownerPrice = { price: opts.price, runs, wrote: calls.some(c => c.set === "price_basis" && c.v === "excl"), aria: document.querySelector('.chip[data-group="price"][data-v="excl"]').getAttribute("aria-checked") };

  // ④ فشل الكتابة ⇒ لا تغيير
  db.settings.set = async () => { throw new Error("rls denied"); };
  runs = 0;
  await setOpt(document.querySelector('.chip[data-group="split"][data-v="full"]'));
  out.writeFail = { split: opts.split, runs, chipOn: document.querySelector('.chip[data-group="split"][data-v="full"]').classList.contains("on") };

  // ⑦ نجاح جزئيّ في setLowThreshold: السعر يُحفظ والكمية تفشل ⇒ رسالة بالاثنين ＋ الحقلان بالقيم الفعليّة
  const toasts = []; const realToast = showToast; showToast = m => { toasts.push(String(m)); };
  db.settings.set = async (k, v) => { if (k === "low_qty") throw new Error("rls denied"); calls.push({ set: k, v }); };
  runs = 0;
  document.getElementById("lowPriceInp").value = "455"; document.getElementById("lowQtyInp").value = "5";
  await setLowThreshold();
  const lastToast = toasts[toasts.length - 1] || "";
  out.partial = { lowPrice: opts.lowPrice, lowQty: opts.lowQty, inpP: document.getElementById("lowPriceInp").value, inpQ: document.getElementById("lowQtyInp").value, runs,
    msgOk: /حُفظ حدّ السعر \(455\)/.test(lastToast) && /لم يُحفظ حدّ الكمية \(بقي 3 لا 5\)/.test(lastToast), lastToast };
  showToast = realToast;
  db.settings.set = async (k, v) => { calls.push({ set: k, v }); };

  // ⑧ عودة التبويب: قيمة غيّرها حساب آخر تُطبَّق ＋ إعادة بناء
  db.settings.getAll = async () => DBROWS.map(r => r.key === "low_price" ? { ...r, value: { v: 470 } } : { ...r });
  runs = 0; whRows = whRows || [];
  document.dispatchEvent(new Event("visibilitychange"));
  await (settingsLoading || Promise.resolve());
  out.visible = { state: document.visibilityState, lowPrice: opts.lowPrice, runs };

  // ⑨ قبل كل run: run الحقيقيّ يعيد القراءة (480 من القاعدة) ＋ إعادة بناء عند التغيّر
  db.settings.getAll = async () => DBROWS.map(r => r.key === "low_price" ? { ...r, value: { v: 480 } } : { ...r });
  runs = 0; const stSave = stData; stData = null;
  try { realRun(true); } catch (e) {}
  await (settingsLoading || Promise.resolve());
  stData = stSave;
  out.beforeRun = { lowPrice: opts.lowPrice };
  db.settings.getAll = async () => DBROWS.map(r => ({ ...r }));
  await loadAppSettingsFromDB();   // عودة إلى 420 للمشاهد التالية

  // ⑥ قيمة شاذّة في القاعدة ⇒ توقّف كامل
  db.settings.getAll = async () => DBROWS.map(r => r.key === "low_price" ? { key: "low_price", value: { v: "abc" } } : { ...r });
  await loadAppSettingsFromDB();
  out.badValue = { lowPrice: opts.lowPrice, stop: settingsIncomplete, src: settingsSource };

  // التعافي: تحميل سليم بعد الفشل يرفع التوقّف
  db.settings.getAll = async () => DBROWS.map(r => ({ ...r }));
  await loadAppSettingsFromDB();
  out.recover = { stop: settingsIncomplete, src: settingsSource, lowPrice: opts.lowPrice };

  // ⑤ الجدول غير منشأ ⇒ توقّف ＋ تحذير ＋ الكتابة مرفوضة (لا رجوع لإعدادات الجهاز)
  db.settings.getAll = async () => { const e = new Error('relation "public.app_settings" does not exist'); e.code = "42P01"; throw e; };
  await loadAppSettingsFromDB();
  const note5 = document.getElementById("settingsNote");
  calls.length = 0; runs = 0;
  await setOpt(document.querySelector('.chip[data-group="lowzero"][data-v="off"]'));
  const loc5 = JSON.parse(localStorage.getItem(OPT_KEY) || "{}");
  out.missing = { src: settingsSource, stop: settingsIncomplete, warn: note5.classList.contains("warn") && /تعذّر تحميل الإعدادات المشتركة/.test(note5.textContent) && /موقوفان/.test(note5.textContent), lowzero: opts.lowzero, sets: calls.filter(c => c.set).length, runs, locWrote: "lowzero" in loc5 };

  run = realRun;
  return out;
});
await b.close(); server.close();

const fails = [];
if (res.boot.lowPrice === 600 || res.boot.price === "excl") fails.push("الإقلاع أخذ قيم الجهاز من localStorage (" + JSON.stringify(res.boot) + ")");
if (res.afterLoad.lowPrice !== 420 || res.afterLoad.price !== "incl") fails.push("① قيم القاعدة لم تُطبَّق: lowPrice=" + res.afterLoad.lowPrice + " price=" + res.afterLoad.price + " (يجب 420/incl — 420 ≠ الافتراضيّ 400 فلا يمرّ بالمصادفة)");
if (res.afterLoad.src !== "db") fails.push("① settingsSource=" + res.afterLoad.src + " (يجب db)");
if (res.afterLoad.locHasShared) fails.push("① المفاتيح المشتركة باقية في localStorage بعد التحميل من القاعدة");
if (res.nonOwner.sets !== 0 || !res.nonOwner.refused) fails.push("② غير المالك كتب في القاعدة/لم يُرفض (" + JSON.stringify(res.nonOwner) + ")");
if (res.nonOwner.lowPrice !== 420) fails.push("② غير المالك غيّر القيمة: " + res.nonOwner.lowPrice);
if (!res.nonOwner.notMounted) fails.push("② «الخيارات» مركّبة في الـDOM لغير المالك");
if (!/بقيّة الأجهزة عند تحديث الصفحة أو العودة إلى التبويب/.test(res.ownerNote)) fails.push("③ سطر المصدر للمالك لا يطابق السلوك (يصل عند التحديث/عودة التبويب): " + res.ownerNote);
if (!res.owner.wroteDb || res.owner.memAtWrite !== 420 || res.owner.lowPrice !== 450) fails.push("③ المالك: ترتيب القاعدة-ثم-الذاكرة مكسور (كتب=" + res.owner.wroteDb + " ذاكرة عند الكتابة=" + res.owner.memAtWrite + " بعدها=" + res.owner.lowPrice + ")");
if (!res.owner.logged) fails.push("③ لم يُسجَّل setting_changed في سجل النشاط");
if (res.owner.runs !== 1) fails.push("③ تغيير الحدّ لم يُعِد بناء الملفّين (run=" + res.owner.runs + ")");
if (res.owner.disabled) fails.push("③ الأدوات مقفلة للمالك");
if (!(res.ownerPrice.price === "excl" && res.ownerPrice.wrote && res.ownerPrice.runs === 1 && res.ownerPrice.aria === "true")) fails.push("③ تغيير أساس السعر: " + JSON.stringify(res.ownerPrice) + " (يجب excl · كتب · run=1 · aria=true)");
if (!(res.writeFail.split === "equal" && res.writeFail.runs === 0 && !res.writeFail.chipOn)) fails.push("④ فشل الكتابة غيّر الحالة: " + JSON.stringify(res.writeFail));
if (!(res.partial.lowPrice === 455 && res.partial.lowQty === 3 && res.partial.inpP === "455" && res.partial.inpQ === "3" && res.partial.msgOk && res.partial.runs === 1)) fails.push("⑦ النجاح الجزئيّ في setLowThreshold: " + JSON.stringify(res.partial));
if (!(res.visible.state === "visible" && res.visible.lowPrice === 470 && res.visible.runs >= 1)) fails.push("⑧ عودة التبويب لم تُعِد تحميل الإعدادات/بناء الملفّين: " + JSON.stringify(res.visible));
if (res.beforeRun.lowPrice !== 480) fails.push("⑨ run لم يُعِد قراءة الإعدادات المشتركة قبل التشغيل: " + JSON.stringify(res.beforeRun));
if (!(res.badValue.stop === true && res.badValue.src === "missing" && res.badValue.lowPrice !== "abc")) fails.push("⑥ القيمة الشاذّة لم توقف الأداة: " + JSON.stringify(res.badValue));
if (!(res.recover.stop === false && res.recover.src === "db" && res.recover.lowPrice === 420)) fails.push("التعافي: تحميل سليم بعد الفشل لم يرفع التوقّف: " + JSON.stringify(res.recover));
if (!(res.missing.src === "missing" && res.missing.stop === true && res.missing.warn)) fails.push("⑤ الجدول غير منشأ بلا توقّف/تحذير صريح: " + JSON.stringify(res.missing));
if (!(res.missing.lowzero === "on" && res.missing.sets === 0 && res.missing.runs === 0 && !res.missing.locWrote)) fails.push("⑤ الجدول غير منشأ: الكتابة لم تُرفض (رجعت لإعدادات الجهاز): " + JSON.stringify(res.missing));
if (pageErrors.length) fails.push("أخطاء JS: " + pageErrors.slice(0, 3).join(" | "));

if (BROKEN) {
  if (fails.length) { console.log("✅ (--broken) G-APP-SETTINGS مسك الطغيان المكسور: " + fails[0]); process.exit(0); }
  console.error("✗ (--broken) لم يرسب رغم أن القاعدة لا تطغى على الجهاز — لا أسنان."); process.exit(1);
}
if (fails.length) { console.error("✗ G-APP-SETTINGS:\n  " + fails.join("\n  ")); process.exit(1); }
console.log("✅ G-APP-SETTINGS: القاعدة تطغى على localStorage (600/excl محلياً لا تُقرأ · 420 من القاعدة) · غير المالك بلا صفحة ولا كتابة · المالك قاعدة-ثم-ذاكرة ＋ إعادة بناء (ومنها أساس السعر) · فشل الكتابة بلا أثر · نجاح جزئيّ ⇒ رسالة بالحدّين · عودة التبويب وقبل كل run ⇒ إعادة تحميل ＋ بناء · قيمة شاذّة ⇒ توقّف · الجدول غير منشأ ⇒ توقّف ＋ تحذير ＋ الكتابة مرفوضة · الإقلاع لا يأخذ قيم الجهاز · التعافي يرفع التوقّف.");
