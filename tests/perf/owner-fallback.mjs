// ============================================================================
// G-OWNER-FALLBACK — مسار الإكسل الاحتياطيّ (رفع تصدير زد ＋ ملفّا الكميات/الأسعار) للمالك فقط.
//   ① المالك: بطاقة رفع زد #stCard وبطاقتا التنزيل #dlQty/#dlPrice مرئيّة
//   ② admin / viewer / الدور غير المحمَّل (null): الثلاث غير مرئيّة (قائمة مسموح)
//   ③ admin: «اعتمد للإرسال إلى زد» ولوحة «استخدمها للمطابقة» غير متأثّرتين بالإخفاء (ليستا .owner-fallback)
//   ④ onStore لغير المالك: يُرفَض بتوست ولا يُقرأ الملف
// --broken: يُظهر .owner-fallback للجميع ⇒ admin يرى ⇒ يرسب.
// ============================================================================
import { readFileSync, existsSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const BROKEN = process.argv.includes("--broken");
let html = readFileSync(process.env.HTML_PATH || join(root, "index.html"), "utf8").replace(/\r\n/g, "\n");
if (BROKEN) {
  const A = "body:not(.is-owner) .owner-fallback { display: none !important; }";
  if (!html.includes(A)) { console.error("✗ (--broken) لم أجد قاعدة الإخفاء"); process.exit(2); }
  html = html.replace(A, "");
}
function findChrome() { const c = [process.env.CHROME_PATH || "", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome-stable", "/usr/bin/google-chrome"]; for (const x of c) if (x && existsSync(x)) return x; throw new Error("Chrome غير موجود — اضبط CHROME_PATH"); }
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
  const toasts = []; const _st = showToast; showToast = m => { toasts.push(String(m)); try { _st(m); } catch (e) {} };
  // إظهار الحاويات كي يُقاس أثر القاعدة وحدها (لا إخفاء الصفحة/النتيجة)
  const show = () => { document.querySelectorAll(".page").forEach(x => x.classList.add("active")); document.getElementById("result").style.display = "block"; };
  const vis = id => { const e = document.getElementById(id); return !!e && getComputedStyle(e).display !== "none" && e.getClientRects().length > 0; };
  const snap = () => ({ st: vis("stCard"), q: vis("dlQty"), pr: vis("dlPrice") });
  for (const role of ["owner", "admin", "viewer", null]) {
    myRole = role; applyRoleUI(); show();
    out[String(role)] = snap();
  }
  // ③ عناصر غير احتياطيّة لا تحمل الصنف
  out.pushIsFallback = !!document.getElementById("zidPushBox").closest(".owner-fallback");
  out.dbPanelIsFallback = !!document.getElementById("zidDbPanel").closest(".owner-fallback");
  out.noteExists = !!document.getElementById("zidAutoNote");
  // ⑤ عناصر المسار اليدويّ المخفيّة للجميع (حتى المالك) ＋ بطاقة زد بلا رابط ＋ موعد الإرسال القادم
  myRole = "owner"; applyRoleUI(); show();
  out.zfbVisible = vis("zfbChk");
  invMeta = { wh_count: 5, wh_synced_at: new Date().toISOString(), branch_count: 5, branch_synced_at: new Date().toISOString() };
  zidDbMeta = { product_count: 9, synced_at: new Date().toISOString() };
  renderReadiness();
  const rb = document.getElementById("readyBar");
  out.ready = { links: rb.querySelectorAll(".zid-mini-link").length, auto: rb.querySelectorAll(".rc-auto").length, cards: rb.querySelectorAll(".ready-card").length };
  out.slots = [zidPushNextSlot(Date.UTC(2026, 11, 26, 18, 0)), zidPushNextSlot(Date.UTC(2026, 11, 26, 1, 0)), zidPushNextSlot(Date.UTC(2026, 11, 26, 9, 30))];
  // ④ onStore لغير المالك
  myRole = "admin"; applyRoleUI();
  let read = 0; const fake = { files: [{ name: "x.xlsx", arrayBuffer: async () => { read++; return new ArrayBuffer(0); } }], value: "x" };
  const before = toasts.length;
  try { await onStore(fake); } catch (e) { out.storeErr = String(e); }
  out.adminStore = { read, toast: toasts.slice(before).join("|"), cleared: fake.value === "" };
  return out;
});
await b.close(); server.close();

const fails = [];
const ok = (c, m) => { if (!c) fails.push(m); };
ok(res.owner.st && res.owner.q && res.owner.pr, "① المالك يجب أن يرى بطاقة رفع زد وبطاقتَي التنزيل: " + JSON.stringify(res.owner));
for (const r of ["admin", "viewer", "null"]) ok(!res[r].st && !res[r].q && !res[r].pr, `② الدور ${r} يجب ألّا يرى الثلاث: ` + JSON.stringify(res[r]));
ok(!res.pushIsFallback, "③ صندوق «اعتمد للإرسال» يجب ألّا يكون ضمن الاحتياطيّ");
ok(!res.dbPanelIsFallback, "③ لوحة «استخدمها للمطابقة» يجب ألّا تكون ضمن الاحتياطيّ");
ok(res.noteExists, "③ سطر «تُحدَّث آلياً» موجود");
ok(res.adminStore.read === 0 && /للمالك فقط/.test(res.adminStore.toast) && res.adminStore.cleared, "④ onStore لـadmin يُرفَض بلا قراءة: " + JSON.stringify(res.adminStore));
ok(!res.zfbVisible, "⑤ خيار «دفعة تصفير أولى» يجب أن يكون مخفيّاً حتى للمالك");
ok(res.ready.cards === 3 && res.ready.links === 2 && res.ready.auto === 1, "⑤ بطاقة زد بلا رابط «تحديث» وبسطر «يتحدّث آلياً»: " + JSON.stringify(res.ready));
ok(res.slots[0] === "12:30 ص (غداً)" && res.slots[1] === "6:30 ص" && res.slots[2] === "6:30 م", "⑤ موعد الإرسال القادم: " + JSON.stringify(res.slots));
ok(/class="mini-btn legacy-hide" onclick="downloadOne\(/.test(html) && /class="btn-run sm legacy-hide" onclick="downloadSelected\(\)"/.test(html), "⑤ زرّا التجربة يجب أن يحملا legacy-hide");
ok(!pageErrors.length, "أخطاء صفحة: " + pageErrors.join(" | "));
if (BROKEN) {
  if (fails.some(x => x.startsWith("② الدور admin"))) { console.log("✅ (--broken) G-OWNER-FALLBACK مسك ظهور المسار الاحتياطيّ لغير المالك."); process.exit(0); }
  console.error("✗ (--broken) لم يرسب — لا أسنان.\n  " + fails.join("\n  ")); process.exit(1);
}
if (fails.length) { console.error("✗ G-OWNER-FALLBACK:\n  - " + fails.join("\n  - ")); process.exit(1); }
console.log("✅ G-OWNER-FALLBACK: مسار الإكسل الاحتياطيّ للمالك فقط (admin/viewer/null لا يرونه · onStore مرفوض لغير المالك).");
