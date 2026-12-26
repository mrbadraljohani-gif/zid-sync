-- ASJ / zid-sync — دور محدود لمهمة «مزامنة طلبات زد» (كل ساعة) ＋ سحب صلاحيات زائدة — ينفّذه بدر يدوياً (🚫 لا تنفيذ آليّ).
-- المهمة تتصل اليوم بالدور postgres (كل الصلاحيات، يتجاوز RLS) وهي لا تحتاج إلا القراءة والكتابة في جدولَي الطلبات.
-- بعد هذا السكربت يُضاف إلى نص المهمة: «كل أمر SQL داخل معاملة تبدأ بـ: set local role zid_orders_bot;»
-- 🚫 بلا DELETE ولا TRUNCATE للدور: المهمة لا تحذف طلباً. آمن لإعادة التنفيذ.
begin;

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'zid_orders_bot') then
    create role zid_orders_bot nologin;
  end if;
end $$;
grant zid_orders_bot to postgres;          -- ليتمكّن اتصال postgres من: set local role zid_orders_bot
grant usage on schema public to zid_orders_bot;

grant select, insert, update on public.zid_orders, public.zid_orders_sync_meta to zid_orders_bot;

drop policy if exists zid_orders_bot_all      on public.zid_orders;
drop policy if exists zid_orders_meta_bot_all on public.zid_orders_sync_meta;
create policy zid_orders_bot_all      on public.zid_orders           for all to zid_orders_bot using (true) with check (true);
create policy zid_orders_meta_bot_all on public.zid_orders_sync_meta for all to zid_orders_bot using (true) with check (true);

-- صلاحيات افتراضيّة جاءت عند إنشاء الجدولين ولا حاجة لها (TRUNCATE لا يخضع لـRLS)
revoke truncate, trigger, references on public.zid_orders, public.zid_orders_sync_meta from anon, authenticated;

commit;

-- تحقّق (قراءة):
-- select rolname, rolcanlogin, rolbypassrls from pg_roles where rolname = 'zid_orders_bot';      -- zid_orders_bot · false · false
-- select table_name, grantee, privilege_type from information_schema.role_table_grants
--  where table_schema = 'public' and table_name in ('zid_orders','zid_orders_sync_meta')
--    and grantee in ('anon','authenticated') order by 1, 2, 3;                                 -- authenticated · SELECT فقط (صفّان)
-- للنسخ الاحتياطيّ — يجب أن يعيد true قبل إضافة الجدولين إلى النسخ:
-- select has_table_privilege('backup_ro', 'public.zid_orders', 'select'), has_table_privilege('backup_ro', 'public.zid_orders_sync_meta', 'select');
