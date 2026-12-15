-- ASJ / zid-sync — إعدادات المطابقة المشتركة (app_settings) — ينفّذه بدر يدوياً (🚫 لا تنفيذ آليّ).
-- السبب: إعدادات قاعدة «قيمة منخفضة» والتوزيع وأساس السعر كانت في localStorage لكل جهاز، فشغّل
-- حسابان الأداة نفسها بحدّين مختلفين (الدربيل 460038: جهاز يُخفيه وآخر يعيد نشره). الآن مصدر واحد.
-- يُنفَّذ بعد supabase_user_roles.sql و supabase_marketing_role.sql. آمن لإعادة التنفيذ.
-- القراءة: كل موثّق عدا marketing · الكتابة: owner فقط · anon: لا شيء · backup_ro: لا يُلمس (يُتحقَّق فقط).
-- ⚠ الترتيب: نفّذ هذا قبل دفع إضافة app_settings إلى backup.yml (وإلا فشل pg_dump وتوقّف النسخ كلّه).
begin;

create table if not exists public.app_settings (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid
);

-- قيد شكل القيمة لكل مفتاح (لا قيمة شاذّة تصل run())؛ مفتاح غير معروف ⇒ مرفوض
alter table public.app_settings drop constraint if exists app_settings_value_chk;
alter table public.app_settings add constraint app_settings_value_chk check (
  case key
    when 'low_price'   then jsonb_typeof(value->'v') = 'number' and (value->>'v')::numeric > 0
    when 'low_qty'     then jsonb_typeof(value->'v') = 'number' and (value->>'v')::numeric >= 0
                            and (value->>'v')::numeric = trunc((value->>'v')::numeric)
    when 'price_basis' then value->>'v' in ('incl','excl','none')
    when 'lowzero'     then value->>'v' in ('on','off')
    when 'split'       then value->>'v' in ('equal','full')
    else false
  end
);

-- ختم updated_at/updated_by من الخادم (لا يُزوَّر من العميل)
create or replace function public.app_settings_stamp()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end $$;
revoke execute on function public.app_settings_stamp() from public, anon;

drop trigger if exists app_settings_stamp on public.app_settings;
create trigger app_settings_stamp before insert or update on public.app_settings
  for each row execute function public.app_settings_stamp();

alter table public.app_settings enable row level security;

drop policy if exists app_settings_read         on public.app_settings;
drop policy if exists app_settings_owner_write  on public.app_settings;
drop policy if exists app_settings_insert_owner on public.app_settings;
drop policy if exists app_settings_update_owner on public.app_settings;
drop policy if exists app_settings_delete_owner on public.app_settings;
drop policy if exists app_settings_nomkt_sel    on public.app_settings;

create policy app_settings_read on public.app_settings
  for select to authenticated using (true);
create policy app_settings_insert_owner on public.app_settings
  for insert to authenticated with check (public.get_my_role() = 'owner');
create policy app_settings_update_owner on public.app_settings
  for update to authenticated using (public.get_my_role() = 'owner') with check (public.get_my_role() = 'owner');
create policy app_settings_delete_owner on public.app_settings
  for delete to authenticated using (public.get_my_role() = 'owner');
-- عزل marketing (نفس نمط supabase_marketing_role.sql: restrictive تُدمَج AND)
create policy app_settings_nomkt_sel on public.app_settings as restrictive
  for select to authenticated using (public.get_my_role() is distinct from 'marketing');

-- صلاحيات صريحة: لا شيء لـanon
revoke all on public.app_settings from anon, public;
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.app_settings to authenticated;

-- 🚫 لا نلمس صلاحية backup_ro — نمط المشروع: لا سكربت في الريبو يمنحه شيئاً؛ قراءته تأتي من إعداده خارج الريبو
-- (الجداول المُنشأة بعده — excluded_* · positional_exceptions · ai_usage · sales_branch_items — تُنسخ بلا منح صريح).
-- التحقّق أدناه (backup_read = true) إلزاميّ قبل دفع إضافة الجدول إلى backup.yml.

-- القيم المعتمدة (قرار بدر ٢٠٢٦-١٢-١٥): 400 · 3 · شامل · مفعّلة · بالتساوي — لا تُدهَس عند إعادة التشغيل
insert into public.app_settings (key, value) values
  ('low_price',   '{"v": 400}'),
  ('low_qty',     '{"v": 3}'),
  ('price_basis', '{"v": "incl"}'),
  ('lowzero',     '{"v": "on"}'),
  ('split',       '{"v": "equal"}')
on conflict (key) do nothing;

commit;

-- تحقّق (شغّله منفصلاً):
-- select key, value, updated_at, updated_by from public.app_settings order by key;   -- 5 صفوف
-- select has_table_privilege('anon','public.app_settings','SELECT') as anon_read;    -- false
-- select has_table_privilege('backup_ro','public.app_settings','SELECT') as backup_read; -- true (إن جاء false فلا تدفع backup.yml — بلّغ أولاً)
