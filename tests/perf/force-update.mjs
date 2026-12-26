// ============================================================================
// G-FORCE-UPDATE — إلزام الجميع بالتحديث (app_broadcast):
//   · token لم يتغيّر والنسخة مطابقة ⇒ لا شيء · token جديد ⇒ إعادة تحميل (مرّة، بلا حلقة)
//   · signout ⇒ خروج لغير المُصدِر فقط · أوّل مرّة على الجهاز ⇒ اعتماد بلا فعل
//   · نسخة ≠ المطلوبة ⇒ محاولتان تلقائيّتان ثم حجب بزرّ يدويّ (لا حلقة لا نهائيّة)
//   · الجدول غائب/فشل الجلب ⇒ صامت · الزرّ: المالك يكتب النسخة المنشورة، غيره لا يكتب.
// الصفحة تُخدَم على localhost (localStorage/sessionStorage حقيقيّان). الأسنان: --broken (token) · --broken-ver (النسخة) · --broken-loop (حارس الحلقة).
// ============================================================================
import { readFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const MODE = ["--broken-old", "--broken-ver", "--broken-loop", "--broken"].find(a => process.argv.includes(a)) || "";
let html = readFileSync(process.env.HTML_PATH || join(root, "index.html"), "utf8").replace(/\r\n/g, "\n");
const mutate = (from, to) => { if (!html.includes(from)) { console.error(`✗ (${MODE}) لم أجد هدف الطفرة: ${from}`); process.exit(2); } html = html.replace(from, to); };
if (MODE === "--broken") mutate("const newPush = fresh.length > 0;", "const newPush = false;");
if (MODE === "--broken-ver") mutate("stale = !!pub && pub !== APP_VERSION;", "stale = false;");
if (MODE === "--broken-old") mutate("stale = !!pub && pub !== APP_VERSION;", "stale = true;");   // يعيد عطل «أمر قديم يحجب نسخة أحدث»
if (MODE === "--broken-loop") mutate("if (tries >= FORCE_MAX_TRIES && !out) {", "if (false) {");
const VER = (html.match(/const APP_VERSION = "([^"]+)"/) || [])[1];

function findChrome(){const c=["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",process.env.CHROME_PATH||"","/usr/bin/google-chrome-stable","/usr/bin/google-chrome"];for(const x of c)if(x&&existsSync(x))return x;for(const n of ["google-chrome-stable","google-chrome","chromium"])try{return execFileSync("bash",["-lc","command -v "+n]).toString().trim();}catch{}return"";}
const srv = createServer((q, r) => { if (q.url.startsWith("/version.txt")) { r.writeHead(200, { "content-type": "text/plain" }); r.end("NEWVER\n"); } else { r.writeHead(200, { "content-type": "text/html; charset=utf-8" }); r.end(html); } });
await new Promise(r => srv.listen(0, "127.0.0.1", r));
const base = "http://localhost:" + srv.address().port + "/";
const b = await puppeteer.launch({ executablePath: findChrome(), headless: "new", args: ["--no-sandbox"] });
const p = await b.newPage();
await p.setRequestInterception(true); p.on("request", r => { const u = r.url(); if (u.startsWith(base) || u.startsWith("data:") || u.startsWith("about:")) return r.continue(); r.abort(); });
await p.goto(base, { waitUntil: "load" });
const res = await p.evaluate(async VER => {
  const out = {};
  const navs = []; forceNavigate = u => navs.push(u);
  let logouts = 0; doLogout = async () => { logouts++; };
  let row = null, getThrows = false, pushed = null; const acts = [];
  db.activity = { insert: async (t, s, d) => { acts.push({ t, d }); } };
  let extra = [];   // صفوف إضافيّة (صفّ مستخدم بعينه · صفّ مستخدم آخر)
  db.broadcast = { get: async () => { if (getThrows) throw new Error("relation app_broadcast does not exist"); return (row ? [Object.assign({ scope: "all", issued_at: "2026-01-01" }, row)] : []).concat(extra); }, push: async r => { pushed = r; } };
  db.activity.userDirectory = async () => [{ id: "me", email: "owner@x.sa", role: "owner", email_confirmed_at: "x" }, { id: "u2", email: "m@x.sa", role: "admin", email_confirmed_at: "x" }];
  sb = { from: () => ({}) }; dbOnline = true; authSession = { user: { id: "me" } };
  const ov = () => document.getElementById("forceOverlay").style.display !== "none";
  const btn = () => document.getElementById("forceReloadBtn").style.display !== "none";
  const settle = () => new Promise(r => setTimeout(r, 25));
  const scen = async (seen, r, opts) => {
    opts = opts || {};
    if (!opts.keepTries) sessionStorage.clear();
    if (seen === null) localStorage.removeItem(FORCE_SEEN_KEY); else localStorage.setItem(FORCE_SEEN_KEY, JSON.stringify(typeof seen === "string" ? { all: seen } : seen));
    row = r; navs.length = 0; logouts = 0; forcePending = false; forceChecking = false; document.getElementById("forceOverlay").style.display = "none";
    await checkForceUpdate(); await settle();
    return { navs: navs.length, url: navs[0] || "", logouts, seen: (JSON.parse(localStorage.getItem(FORCE_SEEN_KEY) || "null") || {}).all || null, seenMap: JSON.parse(localStorage.getItem(FORCE_SEEN_KEY) || "null"), overlay: ov(), button: ov() && btn(), text: document.getElementById("forceText").textContent };
  };
  out.same = await scen("T1", { token: "T1", required_version: VER, signout: false, issued_by: "x" });
  out.fresh = await scen("T1", { token: "T2", required_version: VER, signout: false, issued_by: "x" });
  out.again = await scen("T2", { token: "T2", required_version: VER, signout: false, issued_by: "x" });   // بعد إعادة التحميل: لا حلقة
  out.outOther = await scen("T1", { token: "T2", required_version: VER, signout: true, issued_by: "x" });
  out.outMine = await scen("T1", { token: "T2", required_version: VER, signout: true, issued_by: "me" });
  out.first = await scen(null, { token: "T9", required_version: VER, signout: true, issued_by: "x" });
  // مستخدم بعينه: صفّي أنا جديد ⇒ تحديث ＋ خروج · صفّ مستخدم آخر ⇒ لا شيء
  const base1 = { token: "T1", required_version: VER, signout: false, issued_by: "x" };
  extra = [{ scope: "me", token: "U1", required_version: VER, signout: true, issued_by: "x", issued_at: "2026-02-01" }];
  out.mineRow = await scen({ all: "T1" }, base1);
  out.mineAgain = await scen({ all: "T1", me: "U1" }, base1);
  extra = [{ scope: "u2", token: "U9", required_version: VER, signout: true, issued_by: "x", issued_at: "2026-02-01" }];
  out.otherRow = await scen({ all: "T1" }, base1);
  extra = [];
  // نسخة قديمة: token نفسه لكن المطلوبة مختلفة ⇒ محاولة ١ · محاولة ٢ · ثم حجب
  const old = { token: "T1", required_version: "ZZZ", signout: false, issued_by: "x" };
  out.v1 = await scen("T1", old);
  out.v2 = await scen("T1", old, { keepTries: true });
  out.v3 = await scen("T1", old, { keepTries: true });
  // أمر قديم (نسخة مطلوبة أقدم) والصفحة هي المنشورة فعلاً ⇒ لا تحديث ولا حجب، مهما تكرّر الفحص
  const _fetch = window.fetch; let pubVer = null;
  window.fetch = async (u, o) => (pubVer !== null && String(u).startsWith("version.txt")) ? { ok: true, text: async () => pubVer } : _fetch(u, o);
  pubVer = VER;
  out.o1 = await scen("T1", old); out.o2 = await scen("T1", old, { keepTries: true }); out.o3 = await scen("T1", old, { keepTries: true });
  pubVer = "";   // تعذّر معرفة المنشورة ⇒ لا حجب بلا دليل
  out.oUnknown = await scen("T1", old);
  pubVer = null;
  // «حدّث الآن» يصفّر العدّاد ويتنقّل
  navs.length = 0; forceReloadNow(); out.manual = { navs: navs.length, tries: sessionStorage.getItem(FORCE_TRY_KEY) };
  // فشل الجلب/الجدول غائب ⇒ صامت
  getThrows = true; out.missing = await scen("T1", null); getThrows = false;
  out.noRow = await scen("T1", null);
  // بلا جلسة ⇒ لا فحص
  authSession = null; out.noSession = await scen("T1", { token: "T2", required_version: VER, signout: false, issued_by: "x" }); authSession = { user: { id: "me" } };
  // الزرّ
  window.confirm = () => true; forcePending = true;   // (نمنع فحص المالك الذاتيّ من التنقّل في الاختبار)
  localStorage.setItem(FORCE_SEEN_KEY, JSON.stringify({ all: "T1" }));
  myRole = "admin"; pushed = null; await pushForceUpdate(); out.btnAdmin = { pushed: !!pushed };
  myRole = "owner"; pushed = null; acts.length = 0; await pushForceUpdate(); await settle();
  out.btnOwner = { pushed, seen: (JSON.parse(localStorage.getItem(FORCE_SEEN_KEY)) || {}).all, log: acts.find(a => a.t === "force_update") || null };
  // مستخدم بعينه: النطاق = معرّفه، وtoken «الجميع» المحفوظ لا يُمَسّ
  const allTok = out.btnOwner.seen; pushed = null; acts.length = 0; await pushForceUpdate("u2", "m@x.sa"); await settle();
  out.btnUser = { pushed, allKept: (JSON.parse(localStorage.getItem(FORCE_SEEN_KEY)) || {}).all === allTok, log: acts.find(a => a.t === "force_update") || null };
  window.confirm = () => false; pushed = null; await pushForceUpdate(); out.btnCancel = { pushed: !!pushed };
  // الجدول: الأزرار في بطاقة «المستخدمون الحاليون» — للمالك فقط، وصفّ المالك نفسه بلا زرَّي الإلزام
  const usersHtml = async role => { myRole = role; await renderUsers(); await settle(); const c = document.getElementById("usersCard"); return { html: c.innerHTML, n: c.querySelectorAll('[onclick^="pushForceUpdate"]').length, rowsWith: [...c.querySelectorAll("tbody tr")].map(tr => tr.querySelectorAll('[onclick^="pushForceUpdate"]').length), msg: (document.getElementById("forceMsg") || {}).textContent || "" }; };
  out.tblOwner = await usersHtml("owner");
  out.tblAdmin = await usersHtml("admin");
  return out;
}, VER);
await b.close(); srv.close();

const F = { tok: [], ver: [], loop: [], old: [], misc: [] };
const t = (g, ok, m) => { if (!ok) F[g].push(m); };
t("misc", res.same.navs === 0 && !res.same.overlay, "token نفسه ونسخة مطابقة ⇒ أعاد التحميل");
t("tok", res.fresh.navs === 1 && res.fresh.seen === "T2", "token جديد ⇒ لم يُعِد التحميل/لم يحفظه");
t("tok", /\?v=\d+/.test(res.fresh.url), "إعادة التحميل بلا استعلام يتجاوز المخبّأ");
t("tok", res.fresh.logouts === 0, "بلا signout ⇒ سجّل الخروج");
t("tok", !res.fresh.overlay && !res.outOther.overlay, "أمر الخروج أظهر رسالة (المطلوب: بلا رسالة، خروج مباشر)");
t("misc", res.again.navs === 0, "بعد إعادة التحميل أعاد ثانيةً (حلقة)");
t("tok", res.outOther.logouts === 1 && res.outOther.navs === 1, "signout لغير المُصدِر لم يُسجّل الخروج ثم يُحدّث");
t("tok", res.outMine.logouts === 0 && res.outMine.navs === 1, "المُصدِر نفسه سُجّل خروجه");
t("misc", res.first.navs === 0 && res.first.logouts === 0 && res.first.seen === "T9", "أوّل مرّة على الجهاز ⇒ فعلٌ بدل اعتماد صامت");
t("ver", res.v1.navs === 1 && res.v2.navs === 1, "نسخة قديمة ⇒ لم تُحاوَل إعادة التحميل مرّتين");
t("loop", res.v3.navs === 0 && res.v3.overlay && res.v3.button, "بعد محاولتين: لم يُحجَب بزرّ يدويّ (حلقة لا نهائيّة)");
t("loop", res.v3.text.includes("ZZZ") && res.v3.text.includes(VER), "رسالة الحجب بلا النسختين");
t("old", [res.o1, res.o2, res.o3].every(x => x.navs === 0 && !x.overlay), "أمر قديم حجب/أعاد تحميل صفحة هي آخر نسخة منشورة");
t("misc", res.oUnknown.navs === 0 && !res.oUnknown.overlay, "تعذّر جلب النسخة المنشورة ⇒ حُكم بالقِدم بلا دليل");
t("misc", res.manual.navs === 1 && res.manual.tries === null, "«حدّث الآن» لم يصفّر العدّاد ويتنقّل");
t("misc", res.missing.navs === 0 && !res.missing.overlay, "الجدول غائب ⇒ لم يكن صامتاً");
t("misc", res.noRow.navs === 0, "لا صفّ ⇒ فعلٌ");
t("misc", res.noSession.navs === 0 && res.noSession.seen === "T1", "بلا جلسة ⇒ فُحص");
t("misc", !res.btnAdmin.pushed, "غير المالك كتب أمر التحديث");
t("misc", res.btnOwner.pushed && res.btnOwner.pushed.scope === "all" && res.btnOwner.pushed.required_version === "NEWVER" && res.btnOwner.pushed.signout === true, "زرّ المالك لم يكتب النطاق all/النسخة المنشورة/علَم الخروج");
t("tok", res.mineRow.navs === 1 && res.mineRow.logouts === 1 && res.mineRow.seenMap.me === "U1", "أمر موجَّه لهذا المستخدم لم يُحدّث/يُخرج/يُحفَظ");
t("misc", res.mineAgain.navs === 0, "أمر المستخدم تكرّر بعد إعادة التحميل (حلقة)");
t("misc", res.otherRow.navs === 0 && res.otherRow.logouts === 0, "أمر موجَّه لمستخدم آخر أثّر على هذا المستخدم");
t("misc", res.btnUser.pushed && res.btnUser.pushed.scope === "u2" && res.btnUser.pushed.signout === true && res.btnUser.allKept, "زرّ الصفّ لم يكتب نطاق المستخدم أو مسّ token «الجميع»");
t("misc", res.btnUser.log && res.btnUser.log.d.target === "m@x.sa", "أمر المستخدم لم يُسجَّل بهدفه");
t("misc", res.tblOwner.n === 2 && res.tblOwner.rowsWith.join(",") === "0,1", "جدول المالك: ليس (زرّ للجميع ＋ زرّ لصفّ غير المالك · صفّ المالك بلا زرّ) — " + res.tblOwner.n + " / " + res.tblOwner.rowsWith.join(","));
t("misc", res.tblOwner.msg.includes("m@x.sa"), "رسالة آخر إرسال لم تبقَ بعد إعادة رسم الجدول");
t("misc", res.tblAdmin.n === 0 && res.tblAdmin.html === "", "غير المالك يرى أزرار الإلزام");
t("misc", res.btnOwner.pushed && res.btnOwner.seen === res.btnOwner.pushed.token, "المُصدِر لم يحفظ token (سيُعامَل الأمر جديداً عليه)");
t("misc", res.btnOwner.log && res.btnOwner.log.d.version === "NEWVER", "الضغطة لم تُسجَّل في النشاط");
t("misc", !res.btnCancel.pushed, "إلغاء التأكيد كتب");

const all = Object.values(F).flat();
if (MODE) {
  const g = { "--broken": "tok", "--broken-ver": "ver", "--broken-loop": "loop", "--broken-old": "old" }[MODE];
  if (F[g].length) { console.log(`✅ (${MODE}) الحارس مسك العطل: ${F[g][0]}`); process.exit(0); }
  console.error(`✗ (${MODE}) لم يرسب — لا أسنان.`); process.exit(1);
}
if (all.length) { console.error("✗ G-FORCE-UPDATE:\n  " + all.join("\n  ")); process.exit(1); }
console.log("✅ G-FORCE-UPDATE: token جديد ⇒ تحديث مرّة بلا حلقة · خروج لغير المُصدِر · نسخة قديمة ⇒ محاولتان ثم حجب · الجدول غائب صامت · الزرّ للمالك فقط ويكتب النسخة المنشورة.");
