-- حالة الناقل المُتحقَّق منها يدوياً على zid_orders — ينفّذه بدر يدوياً (🚫 لا تنفيذ آليّ).
-- العمودان لا تكتبهما المزامنة أبداً: upsert بقائمة أعمدة صريحة لا تذكرهما ⇒ PostgREST يحدّث المذكور فقط
-- ويُبقي carrier_status/carrier_checked_at كما هما عند كل مزامنة.
begin;

alter table public.zid_orders
  add column if not exists carrier_status     text,
  add column if not exists carrier_checked_at timestamptz;

comment on column public.zid_orders.carrier_status     is 'حالة الشحنة من تتبع الناقل مباشرةً (يدوي) — تتقدّم على shipment_status في صفحة الطلبات. لا تكتبها المزامنة.';
comment on column public.zid_orders.carrier_checked_at is 'وقت التحقّق من carrier_status لدى الناقل. لا تكتبه المزامنة.';

-- الطلب 55034953691: تتبع Aramex — سُلِّم 12 ديسمبر 2026، الرياض.
update public.zid_orders
   set carrier_status = 'delivered',
       carrier_checked_at = now()
 where order_number::text = '55034953691' or order_id::text = '55034953691';

-- تحقّق: يجب أن يعيد صفّاً واحداً بالقيمة delivered.
select order_number, zid_status, shipment_status, carrier_status, carrier_checked_at
  from public.zid_orders
 where order_number::text = '55034953691' or order_id::text = '55034953691';

commit;
