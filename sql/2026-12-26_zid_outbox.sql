-- ASJ / zid-sync — صندوق الإرسال إلى زد (القاعدة ← زد) — ينفّذه بدر يدوياً (🚫 لا تنفيذ آليّ).
-- الكميات/الأسعار/النشر المحسوبة تعيش في متصفّح الأداة فقط. زرّ «اعتمد للإرسال إلى زد» يكتبها هنا دفعةً واحدة
-- (بعد صمّامات الأداة نفسها)، والحساب الآليّ يقرؤها وينفّذها في زد صنفاً صنفاً ثم يحدّث المرآة.
--   · الكتابة من الأداة عبر دالّة واحدة zid_outbox_submit (owner+admin) — ذرّية: تُلغي أي دفعة معلّقة أقدم وتُنشئ الجديدة.
--   · الحساب الآليّ (الدور zid_sync_bot) لا يلمس الجدولين مباشرةً: zid_out_claim · zid_out_mark · zid_out_finish فقط.
--   · دفعة أقدم من 24 ساعة لا تُنفَّذ (تنتهي صلاحيتها) — كميات أمس لا تُكتب في زد غداً.
--   · 🚫 لا كمية لأب (has_variants=Yes) · 🚫 رمز ليس في المرآة · 🚫 sale_price لا يُذكر أصلاً.
-- يُنفَّذ بعد sql/2026-12-26_zid_bot_sync.sql و supabase_user_roles.sql. آمن لإعادة التنفيذ.
begin;

create table if not exists public.zid_outbox_batches (
  id            uuid primary key default gen_random_uuid(),
  status        text not null default 'pending' check (status in ('pending','running','done','failed','cancelled','expired')),
  item_count    integer not null default 0,
  qty_count     integer not null default 0,
  price_count   integer not null default 0,
  publish_count integer not null default 0,
  note          text,
  created_at    timestamptz not null default now(),
  created_by    uuid,
  started_at    timestamptz,
  finished_at   timestamptz,
  done_count    integer,
  failed_count  integer
);
create table if not exists public.zid_outbox_items (
  batch_id      uuid not null references public.zid_outbox_batches(id) on delete cascade,
  sku           text not null,
  set_qty       numeric check (set_qty is null or (set_qty >= 0 and set_qty = trunc(set_qty))),
  set_price     numeric check (set_price is null or set_price > 0),
  set_published boolean,
  status        text not null default 'pending' check (status in ('pending','done','failed')),
  error         text,
  done_at       timestamptz,
  primary key (batch_id, sku),
  check (set_qty is not null or set_price is not null or set_published is not null)
);
create index if not exists zid_outbox_batches_created_idx on public.zid_outbox_batches (created_at desc);

alter table public.zid_outbox_batches enable row level security;
alter table public.zid_outbox_items   enable row level security;
drop policy if exists zid_outbox_batches_sel on public.zid_outbox_batches;
drop policy if exists zid_outbox_items_sel   on public.zid_outbox_items;
create policy zid_outbox_batches_sel on public.zid_outbox_batches for select to authenticated using (get_my_role() in ('owner','admin'));
create policy zid_outbox_items_sel   on public.zid_outbox_items   for select to authenticated using (get_my_role() in ('owner','admin'));
revoke all on public.zid_outbox_batches, public.zid_outbox_items from anon, public, authenticated;
grant select on public.zid_outbox_batches, public.zid_outbox_items to authenticated;   -- القراءة فقط؛ الكتابة عبر الدوالّ

-- ── الأداة: اعتماد دفعة ── p_items = [{ "sku": "...", "qty": 5, "price": 120, "published": true }, ...] (الحقل الغائب = لا يُعدَّل)
create or replace function public.zid_outbox_submit(p_items jsonb, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id uuid; v_n int; v_bad text; v_cancelled int;
begin
  if coalesce(get_my_role(), '') not in ('owner','admin') then raise exception 'اعتماد الإرسال للمالك والمشرف فقط'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'دفعة فارغة'; end if;

  create temp table _in on commit drop as
    select btrim(e ->> 'sku') as sku,
           case when e ? 'qty'       and e ->> 'qty'       is not null then (e ->> 'qty')::numeric end       as set_qty,
           case when e ? 'price'     and e ->> 'price'     is not null then (e ->> 'price')::numeric end     as set_price,
           case when e ? 'published' and e ->> 'published' is not null then (e ->> 'published')::boolean end as set_published
      from jsonb_array_elements(p_items) e;
  select count(*) into v_n from _in;
  if exists (select 1 from _in where sku is null or sku = '') then raise exception 'صفّ بلا رمز'; end if;
  if (select count(distinct sku) from _in) <> v_n then raise exception 'رمز مكرّر في الدفعة'; end if;
  select string_agg(i.sku, ' · ') into v_bad from (select sku from _in i where not exists (select 1 from public.zid_products m where m.sku = i.sku) order by sku limit 10) i;
  if v_bad is not null then raise exception 'رموز ليست في مرآة زد: %', v_bad; end if;
  select string_agg(i.sku, ' · ') into v_bad from (select i.sku from _in i join public.zid_products m on m.sku = i.sku where i.set_qty is not null and lower(coalesce(m.has_variants, '')) = 'yes' order by 1 limit 10) i;
  if v_bad is not null then raise exception 'كمية لمنتج أب (لا تُكتب كمية للأب): %', v_bad; end if;

  update public.zid_outbox_batches set status = 'cancelled', finished_at = now() where status = 'pending';
  get diagnostics v_cancelled = row_count;
  insert into public.zid_outbox_batches (item_count, qty_count, price_count, publish_count, note, created_by)
    select count(*), count(set_qty), count(set_price), count(set_published), p_note, auth.uid() from _in
  returning id into v_id;
  insert into public.zid_outbox_items (batch_id, sku, set_qty, set_price, set_published)
    select v_id, sku, set_qty, set_price, set_published from _in;
  insert into public.activity_log (event_type, zid_sku, details, created_by)
  values ('zid_push_approved', null, jsonb_build_object('batch', v_id, 'items', v_n,
          'qty', (select count(set_qty) from _in), 'price', (select count(set_price) from _in), 'publish', (select count(set_published) from _in),
          'replaced_pending', v_cancelled), auth.uid());
  return jsonb_build_object('batch_id', v_id, 'items', v_n, 'replaced_pending', v_cancelled);
end $$;
revoke all on function public.zid_outbox_submit(jsonb, text) from public, anon;
grant execute on function public.zid_outbox_submit(jsonb, text) to authenticated;

-- ── الحساب الآليّ: استلام الدفعة ── يعيد الأصناف المعلّقة مع معرّفات زد (ومعرّف الأب للخيار) والقيمة الحالية في المرآة
create or replace function public.zid_out_claim()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  MAX_AGE constant interval := interval '24 hours';
  b public.zid_outbox_batches%rowtype;
  v_items jsonb; v_exp int;
begin
  update public.zid_outbox_batches set status = 'expired', finished_at = now()
   where status in ('pending','running') and created_at < now() - MAX_AGE;
  get diagnostics v_exp = row_count;
  if v_exp > 0 then
    insert into public.activity_log (event_type, zid_sku, details) values ('zid_push_expired', null, jsonb_build_object('batches', v_exp));
  end if;
  select * into b from public.zid_outbox_batches where status in ('pending','running') order by created_at limit 1;
  if not found then return jsonb_build_object('batch_id', null, 'expired', v_exp); end if;
  if b.status = 'pending' then
    update public.zid_outbox_batches set status = 'running', started_at = now() where id = b.id;
  end if;
  select coalesce(jsonb_agg(x order by x.row_order), '[]'::jsonb) into v_items from (
    select i.sku, m.row_order,
           case when lower(coalesce(m.has_variants, '')) = 'yes' then 'parent' when coalesce(m.has_variants, '') = '' then 'child' else 'simple' end as kind,
           d.zid_id,
           case when coalesce(m.has_variants, '') = '' and lower(coalesce(p.has_variants, '')) = 'yes' then p.sku end as parent_sku,
           case when coalesce(m.has_variants, '') = '' and lower(coalesce(p.has_variants, '')) = 'yes' then pd.zid_id end as parent_zid_id,
           i.set_qty, i.set_price, i.set_published,
           m.quantity as mirror_qty, m.price as mirror_price, m.published as mirror_published
      from public.zid_outbox_items i
      join public.zid_products m on m.sku = i.sku
      left join public.zid_bot_ids d on d.sku = i.sku
      left join lateral (select z.sku, z.has_variants from public.zid_products z
                          where z.row_order < m.row_order and coalesce(z.has_variants, '') <> ''
                          order by z.row_order desc limit 1) p on true
      left join public.zid_bot_ids pd on pd.sku = p.sku
     where i.batch_id = b.id and i.status = 'pending') x;
  return jsonb_build_object('batch_id', b.id, 'created_at', b.created_at, 'item_count', b.item_count,
                            'pending', jsonb_array_length(v_items), 'expired', v_exp, 'items', v_items);
end $$;

create or replace function public.zid_out_mark(p_batch uuid, p_sku text, p_ok boolean, p_error text default null)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.zid_outbox_items i set status = case when p_ok then 'done' else 'failed' end, error = case when p_ok then null else left(coalesce(p_error, ''), 500) end, done_at = now()
   where i.batch_id = p_batch and i.sku = p_sku
     and exists (select 1 from public.zid_outbox_batches b where b.id = p_batch and b.status = 'running');
  return found;
end $$;

create or replace function public.zid_out_finish(p_batch uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_p int; v_d int; v_f int; v_s jsonb;
begin
  select count(*) filter (where status = 'pending'), count(*) filter (where status = 'done'), count(*) filter (where status = 'failed')
    into v_p, v_d, v_f from public.zid_outbox_items where batch_id = p_batch;
  v_s := jsonb_build_object('batch', p_batch, 'done', v_d, 'failed', v_f, 'pending', v_p);
  if v_p > 0 then return v_s || jsonb_build_object('closed', false); end if;
  update public.zid_outbox_batches set status = case when v_f = 0 then 'done' else 'failed' end, finished_at = now(), done_count = v_d, failed_count = v_f
   where id = p_batch and status = 'running';
  if not found then return v_s || jsonb_build_object('closed', false); end if;
  insert into public.activity_log (event_type, zid_sku, details)
  values ('zid_push_done', null, v_s || jsonb_build_object('failed_skus', (select coalesce(jsonb_agg(sku order by sku), '[]'::jsonb) from (select sku from public.zid_outbox_items where batch_id = p_batch and status = 'failed' order by sku limit 30) f)));
  return v_s || jsonb_build_object('closed', true);
end $$;

revoke all on function public.zid_out_claim(), public.zid_out_mark(uuid, text, boolean, text), public.zid_out_finish(uuid) from public, anon, authenticated;
grant execute on function public.zid_out_claim(), public.zid_out_mark(uuid, text, boolean, text), public.zid_out_finish(uuid) to zid_sync_bot;

commit;

-- تحقّق (قراءة):
-- select count(*) from public.zid_outbox_batches;    -- 0
