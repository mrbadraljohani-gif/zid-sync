-- ASJ / zid-sync — إلزام التحديث للجميع أو لمستخدم بعينه (app_broadcast) — ينفّذه بدر يدوياً (🚫 لا تنفيذ آليّ).
-- صفّ لكل نطاق: scope = 'all' (الجميع) أو معرّف مستخدم. يكتبه المالك من جدول «المستخدمون الحاليون»؛ كل جلسة
-- مفتوحة تقرأ صفّ 'all' وصفّها دوريّاً فتُعيد التحميل (وتسجّل الخروج إن طُلب) حين يتغيّر token أو تخالف نسختُها required_version.
-- يُنفَّذ بعد supabase_user_roles.sql. آمن لإعادة التنفيذ.
-- القراءة: كل موثّق يقرأ صفّ 'all' وصفّه فقط (ومنهم marketing — يلزمه التحديث أيضاً) والمالك يقرأ الكل · الكتابة: owner فقط · anon: لا شيء.
-- بيانات تحكّم عابرة لا بيانات أعمال ⇒ خارج النسخ الاحتياطيّ عمداً.
begin;

create table if not exists public.app_broadcast (
  scope            text primary key,              -- 'all' أو معرّف المستخدم (uuid نصّاً)
  token            text not null,                 -- يتغيّر مع كل ضغطة
  required_version text,                          -- آخر نسخة منشورة وقت الضغط (version.txt)
  signout          boolean not null default false,
  issued_at        timestamptz not null default now(),
  issued_by        uuid
);

-- ختم issued_at/issued_by من الخادم (لا يُزوَّر من العميل)
create or replace function public.app_broadcast_stamp()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  new.issued_at := now();
  new.issued_by := auth.uid();
  return new;
end $$;
revoke execute on function public.app_broadcast_stamp() from public, anon;

drop trigger if exists app_broadcast_stamp on public.app_broadcast;
create trigger app_broadcast_stamp before insert or update on public.app_broadcast
  for each row execute function public.app_broadcast_stamp();

alter table public.app_broadcast enable row level security;

drop policy if exists app_broadcast_read         on public.app_broadcast;
drop policy if exists app_broadcast_insert_owner on public.app_broadcast;
drop policy if exists app_broadcast_update_owner on public.app_broadcast;

create policy app_broadcast_read on public.app_broadcast
  for select to authenticated using (scope = 'all' or scope = auth.uid()::text or public.get_my_role() = 'owner');
create policy app_broadcast_insert_owner on public.app_broadcast
  for insert to authenticated with check (public.get_my_role() = 'owner');
create policy app_broadcast_update_owner on public.app_broadcast
  for update to authenticated using (public.get_my_role() = 'owner') with check (public.get_my_role() = 'owner');

revoke all on public.app_broadcast from anon, public;
grant usage on schema public to authenticated;
grant select, insert, update on public.app_broadcast to authenticated;

commit;

-- تحقّق (قراءة):
-- select * from public.app_broadcast;   -- فارغ حتى أوّل ضغطة
