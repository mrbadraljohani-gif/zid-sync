# استعادة نسخة Supabase الاحتياطية

> نسخة لا تعرف استعادتها بلا قيمة. هذه الخطوات مختبَرة ومختصرة.

## ما في النسخة
مجلّد `backup-YYYY-MM-DD/` فيه ملفّ مضغوط لكل جدول (`<table>.json.gz`) ＋ `_summary.json` (التاريخ والأعداد).
الجداول: `mappings · waiting_items · matched_history · aliases · price_offsets · zid_products · zid_sync_meta · warehouse_items · branch_items · branches · inventory_sync_meta · activity_log · user_roles`.

## تنزيل النسخة
GitHub → الريبو الخاصّ → تبويب **Actions** → آخر تشغيل ناجح لـ«نسخة Supabase الاحتياطية» → قسم **Artifacts** → نزّل `supabase-backup-…` (zip). فُكّه، ثم لكل جدول: `gunzip <table>.json.gz` ⇒ `<table>.json` (مصفوفة صفوف JSON).

## الاستعادة إلى Supabase (اختر جدولاً واحداً أو الكلّ)
**الطريقة (أ) — REST بحساب مالك (owner) عبر توكن مؤقّت** (لجدول صغير/متوسط):
```bash
# 1) سجّل دخول المالك واحصل على توكن:
TOKEN=$(curl -s -X POST "$SUPABASE_URL/auth/v1/token?grant_type=password" \
  -H "apikey: $PUBLISHABLE_KEY" -H "Content-Type: application/json" \
  -d '{"email":"OWNER_EMAIL","password":"OWNER_PASS"}' | jq -r .access_token)

# 2) ادفع الصفوف (upsert؛ يستبدل المتصادم بالمفتاح الفريد):
curl -s -X POST "$SUPABASE_URL/rest/v1/matched_history" \
  -H "apikey: $PUBLISHABLE_KEY" -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" -H "Prefer: resolution=merge-duplicates" \
  --data-binary @matched_history.json
```
كرّرها لكل جدول. **الترتيب مهمّ للـFK:** `branches` قبل `branch_items` · الجداول المرجعية قبل التابعة.

**الطريقة (ب) — SQL Editor** (لاستعادة كاملة/كبيرة): في Supabase → SQL Editor، لكل جدول:
```sql
-- مثال: أفرِغ ثم أدرِج (احذر: يمسح الحاليّ)
-- truncate public.matched_history;
insert into public.matched_history (zid_sku)
select value->>'zid_sku' from json_array_elements(:rows::json)
on conflict (zid_sku) do nothing;
```
(الصِق محتوى `<table>.json` مكان `:rows`، أو استعمل `COPY`/أداة استيراد.)

## تحقّق بعد الاستعادة
```sql
select count(*) from public.zid_products;      -- طابق _summary.json
select count(*) from public.mappings;
select count(*) from public.matched_history;
```
ثمّ افتح الأداة ⇒ «طابق وأنشئ» ⇒ يجب أن تعود الأرقام كما كانت يوم النسخة.

## استعادة جدول مخزن بعد رفعة خاطئة — الجدول وحده لا يكفي
رفعة خاطئة (مثلاً ملف زد في خانة المستودع) تكتب في **أربعة مواضع**، وكلّها يُستعاد معاً في معاملة واحدة:

| الموضع | ما تتركه الرفعة الخاطئة | لماذا يُصلَح |
|---|---|---|
| `warehouse_items` / `branch_items` | صفوف الملف الخاطئ | مصدر الكميات والأسعار |
| `inventory_sync_meta` (`wh_count` · `wh_file_name` · `wh_synced_at` · `wh_header`) أو صفّ الفرع في `branches` (`item_count` · `file_name` · `synced_at`) | عدد الملف الخاطئ واسمه وتاريخه | البطاقة تعرضه، و**بوّابة الانكماش تقارن به** — عدد خاطئ ⇒ إنذار كاذب أو تجاوز صامت عند الرفعة التالية |
| `waiting_items` | حذف جماعيّ لمن «عاد كوده» | تعود الأصناف إلى «يحتاج ربط» وتُفقد قرارات «غير متوفر» |
| `sales_uploads` (＋`sales_movements` إن سُجّلت) و`activity_log` (`*_sync_full` · `price_changed` · `returned_stock` · `unpublished` · `republished` في دقيقة الرفعة) | رأس رفعة وأحداث وهميّة | «آخر رفعة» و«حركة الصنف» وشاشة المبيعات تقرؤها |

**القاعدة:** ابدأ المعاملة بفحوص أعداد (`raise exception` عند أي اختلاف)، وأنهِها بفحوص أعداد، ثم `commit`. بعدها حدّث الأداة في كل تبويب وجهاز **قبل** «طابق وأنشئ».
`matched_history` لا يُستعاد عادةً: صفوفه الزائدة تخصّ أكواداً موجودة في المخزن الحقيقيّ فهي صحيحة.

## ملاحظات
- `zid_products.raw` (jsonb) هو مصدر إعادة بناء `stData` — لا تُسقطه.
- `auth.users` (البُرد/كلمات المرور) **ليست** في النسخة (لا تُقرأ عبر REST) — تُدار من Supabase Auth مباشرةً.
- استعادة `user_roles` تعيد الأدوار؛ تأكّد أنّ صفّ المالك موجود بعدها.
