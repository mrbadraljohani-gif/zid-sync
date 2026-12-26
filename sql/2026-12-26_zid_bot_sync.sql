-- ASJ / zid-sync — مزامنة زد ← القاعدة الآليّة (كل 6 ساعات) — ينفّذه بدر يدوياً (🚫 لا تنفيذ آليّ).
-- الفكرة: الحساب الآليّ لا يكتب في zid_products مباشرةً. يضع ما قرأه من زد في جدول استلام (zid_bot_stage)
-- ثم يستدعي دالّة واحدة (zid_bot_commit) هي التي تتحقّق وتكتب — فالحراسة داخل القاعدة لا في تعليمات تُعطى له.
-- ما تفعله الدالّة:
--   · تعدّل في الصفوف الموجودة: الكمية · السعر · النشر (النشر للأب والمستقلّ فقط). 🚫 لا تمسّ sale_price ولا شكل الصف ولا ترتيبه.
--   · تضيف المنتجات الجديدة: مستقلّ/عائلة جديدة في آخر الجدول · ابن جديد بعد آخر أبناء أبيه مباشرةً (الترتيب يحدّد العائلات).
--   · 🚫 لا تحذف شيئاً. الغائب عن زد يُذكر في التقرير فقط.
--   · تتوقّف بلا أي كتابة إن: تغيّر سعر أكثر من 20% من المرآة · أو الجديد أكثر من 10% · أو (في القراءة الكاملة فقط) المقروء أقلّ من 90%.
--   · p_dry = true (الافتراضيّ) ⇒ تقرير بلا كتابة.
--   · النسخة ٢ (قراءة جزئيّة): موصّل زد يقرأ تفاصيل ~5 منتجات في الدقيقة، فالقراءة الكاملة كل 6 ساعات متعذّرة.
--     صفّ الاستلام نوعان (src): 'list' من قائمة المنتجات (رمز · سعر · نشر — بلا كمية ولا خيارات) و'detail' من تفاصيل المنتج (كل شيء).
--     صفّ القائمة: يعدّل النشر فقط، ويدلّ على ما يحتاج قراءة تفاصيل (need_detail: جديد · أو مستقلّ اختلف سعره). لا يضيف ولا يعدّل كمية/سعراً.
--     p_full = false (الافتراضيّ) ⇒ ما لم يُقرأ يبقى كما هو. p_full = true ⇒ قراءة كاملة (يُحسب الغائب ويعمل صمّام 90%).
--     zid_bot_ids: معرّف زد لكل رمز ＋ آخر مرّة قُرئت تفاصيله — للمرور الدوريّ على الأقدم فحصاً.
-- يُنفَّذ بعد supabase_zid_products.sql و supabase_excluded.sql و supabase_activity_log.sql. آمن لإعادة التنفيذ.
begin;

-- ── دور محدود للحساب الآليّ: لا يكتب إلا في جدول الاستلام، ولا يستدعي إلا دالّة الاعتماد ──
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'zid_sync_bot') then
    create role zid_sync_bot nologin;
  end if;
end $$;
grant zid_sync_bot to postgres;          -- ليتمكّن اتصال postgres من: set local role zid_sync_bot
grant usage on schema public to zid_sync_bot;

-- ── جدول الاستلام: صفّ لكل منتج/خيار كما قُرئ من زد في تشغيلة واحدة ──
create table if not exists public.zid_bot_stage (
  run_id      text    not null,
  sku         text    not null,
  kind        text    not null check (kind in ('parent','child','simple')),
  parent_sku  text,                                -- للابن فقط: sku أبيه
  child_pos   integer,                             -- للابن فقط: ترتيبه داخل عائلته كما يصل من زد (1 = الأول)
  quantity    numeric,                             -- null إن كانت الكمية غير محدودة أو غير مقروءة
  is_infinite boolean not null default false,
  price       numeric,                             -- null = لم يُقرأ ⇒ لا يُعدَّل
  published   boolean,                             -- null = لم يُقرأ ⇒ لا يُعدَّل
  name_ar     text,
  barcode     text,
  staged_at   timestamptz not null default now(),
  primary key (run_id, sku),
  check (kind <> 'child' or parent_sku is not null)
);
alter table public.zid_bot_stage enable row level security;
drop policy if exists zid_bot_stage_bot on public.zid_bot_stage;
create policy zid_bot_stage_bot on public.zid_bot_stage for all to zid_sync_bot using (true) with check (true);
revoke all on public.zid_bot_stage from anon, public, authenticated;
grant select, insert, update, delete on public.zid_bot_stage to zid_sync_bot;

-- النسخة ٢: مصدر الصفّ ＋ معرّف زد · صفّ القائمة بلا نوع (القائمة لا تقول أهو أب أم مستقلّ)
alter table public.zid_bot_stage add column if not exists src text not null default 'detail';
alter table public.zid_bot_stage add column if not exists zid_id text;
alter table public.zid_bot_stage alter column kind drop not null;
alter table public.zid_bot_stage drop constraint if exists zid_bot_stage_src_chk;
alter table public.zid_bot_stage add constraint zid_bot_stage_src_chk check (src in ('list','detail') and (src = 'list' or kind is not null));

-- معرّف زد لكل رمز ＋ آخر قراءة تفاصيل (تكتبه الدالّة فقط؛ الحساب الآليّ يقرؤه)
create table if not exists public.zid_bot_ids (
  sku        text primary key,
  zid_id     text,
  checked_at timestamptz
);
alter table public.zid_bot_ids enable row level security;
drop policy if exists zid_bot_ids_bot_read on public.zid_bot_ids;
create policy zid_bot_ids_bot_read on public.zid_bot_ids for select to zid_sync_bot using (true);
revoke all on public.zid_bot_ids from anon, public, authenticated;
grant select on public.zid_bot_ids to zid_sync_bot;

-- قراءة فقط لما يحتاجه للمقارنة (لا كتابة مباشرة في أيٍّ منها)
grant select on public.zid_products, public.zid_sync_meta, public.excluded_skus, public.excluded_rules to zid_sync_bot;
drop policy if exists zid_products_bot_read   on public.zid_products;
drop policy if exists zid_sync_meta_bot_read  on public.zid_sync_meta;
drop policy if exists excluded_skus_bot_read  on public.excluded_skus;
drop policy if exists excluded_rules_bot_read on public.excluded_rules;
create policy zid_products_bot_read   on public.zid_products   for select to zid_sync_bot using (true);
create policy zid_sync_meta_bot_read  on public.zid_sync_meta  for select to zid_sync_bot using (true);
create policy excluded_skus_bot_read  on public.excluded_skus  for select to zid_sync_bot using (true);
create policy excluded_rules_bot_read on public.excluded_rules for select to zid_sync_bot using (true);

-- ── دالّة الاعتماد ──
drop function if exists public.zid_bot_commit(text, boolean);
create or replace function public.zid_bot_commit(p_run text, p_dry boolean default true, p_full boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  PRICE_PCT  constant numeric := 20;   -- تغيّر سعر أكثر من هذه النسبة من المرآة ⇒ توقّف
  READ_PCT   constant numeric := 90;   -- (p_full فقط) المقروء المطابق أقلّ من هذه النسبة من المرآة ⇒ قراءة ناقصة ⇒ توقّف
  NEW_PCT    constant numeric := 10;   -- الجديد أكثر من هذه النسبة من المرآة ⇒ توقّف
  v_header jsonb;
  i_sku int; i_qty int; i_price int; i_pub int; i_hv int; i_name int; i_bar int;
  v_len int;
  v_mirror int; v_staged int; v_matched int; v_excluded int;
  n_qty int; n_price int; n_pub int; n_new int; n_missing int; n_kind int; n_orphan int;
  n_list int; n_detail int; n_need int;
  v_stop text := null;
  v_blank jsonb;
  v_max int;
  r record; c record;
  v_anchor int; v_cnt int;
  v_summary jsonb;
begin
  if p_run is null or btrim(p_run) = '' then raise exception 'run_id فارغ'; end if;

  select header into v_header from public.zid_sync_meta where id = 1;
  if v_header is null or jsonb_typeof(v_header) <> 'array' then raise exception 'لا رأس أعمدة في zid_sync_meta — ارفع ملف تصدير زد من الأداة أولاً'; end if;
  v_len := jsonb_array_length(v_header);
  select max(case when btrim(e.value) = 'sku'          then e.ord - 1 end),
         max(case when btrim(e.value) = 'quantity'     then e.ord - 1 end),
         max(case when btrim(e.value) = 'price'        then e.ord - 1 end),
         max(case when btrim(e.value) = 'published'    then e.ord - 1 end),
         max(case when btrim(e.value) = 'has_variants' then e.ord - 1 end),
         max(case when btrim(e.value) = 'name_ar'      then e.ord - 1 end),
         max(case when btrim(e.value) = 'barcode'      then e.ord - 1 end)
    into i_sku, i_qty, i_price, i_pub, i_hv, i_name, i_bar
    from jsonb_array_elements_text(v_header) with ordinality as e(value, ord);
  if i_sku is null or i_qty is null or i_price is null or i_pub is null or i_hv is null then
    raise exception 'رأس الأعمدة ينقصه أحد: sku · quantity · price · published · has_variants';
  end if;

  -- المقروء من زد بعد إسقاط المستبعَد (excluded_skus ＋ بادئات excluded_rules) — المستبعَد لا يدخل المرآة أصلاً
  create temp table _st on commit drop as
    select s.* from public.zid_bot_stage s
     where s.run_id = p_run
       and not exists (select 1 from public.excluded_skus x where x.sku = s.sku)
       and not exists (select 1 from public.excluded_rules x where upper(s.sku) like upper(x.prefix) || '%');
  select count(*) into v_staged from _st;
  select count(*) - v_staged into v_excluded from public.zid_bot_stage where run_id = p_run;
  if v_staged = 0 then raise exception 'لا صفوف في جدول الاستلام لهذه التشغيلة: %', p_run; end if;
  select count(*) filter (where src = 'list'), count(*) filter (where src = 'detail') into n_list, n_detail from _st;
  select count(*) into v_mirror from public.zid_products;

  -- الفروق في الصفوف الموجودة
  create temp table _df on commit drop as
    select m.sku, s.kind, s.src, s.zid_id,
           m.quantity as q_before, s.quantity as q_after,
           (coalesce(m.raw ->> i_qty, '') ilike 'infinite') as inf_before, s.is_infinite as inf_after,
           m.price as p_before, s.price as p_after,
           (lower(coalesce(m.published, '')) = 'yes') as pub_before, s.published as pub_after,
           case when lower(coalesce(m.has_variants, '')) = 'yes' then 'parent'
                when coalesce(m.has_variants, '') = '' then 'child' else 'simple' end as kind_before,
           false as d_qty, false as d_price, false as d_pub, false as h_price
      from public.zid_products m join _st s on s.sku = m.sku;
  update _df set
    d_qty   = src = 'detail' and ((inf_after <> inf_before) or (not inf_after and q_after is not null and q_before is distinct from q_after)),
    d_price = src = 'detail' and (p_after is not null and p_before is distinct from p_after),
    d_pub   = (coalesce(kind, 'x') <> 'child' and kind_before <> 'child' and pub_after is not null and pub_before <> pub_after),   -- نشر الابن لا يُعدَّل (النشر خاصيّة الأب)
    h_price = src = 'list' and kind_before = 'simple' and p_after is not null and p_before is distinct from p_after;           -- القائمة تدلّ ولا تعدّل السعر
  select count(*), count(*) filter (where d_qty), count(*) filter (where d_price), count(*) filter (where d_pub),
         count(*) filter (where src = 'detail' and kind <> kind_before)
    into v_matched, n_qty, n_price, n_pub, n_kind from _df;

  -- الجديد (في زد وليس في المرآة) — ابن بلا أب معروف لا يُضاف
  create temp table _nw on commit drop as
    select s.*,
           (s.kind = 'child' and not exists (select 1 from public.zid_products m where m.sku = s.parent_sku and lower(coalesce(m.has_variants, '')) = 'yes')
                             and not exists (select 1 from _st p where p.sku = s.parent_sku and p.kind = 'parent' and not exists (select 1 from public.zid_products m where m.sku = p.sku))) as orphan
      from _st s where s.src = 'detail' and not exists (select 1 from public.zid_products m where m.sku = s.sku);
  select count(*) filter (where not orphan), count(*) filter (where orphan) into n_new, n_orphan from _nw;
  if p_full then
    select count(*) into n_missing from public.zid_products m where not exists (select 1 from _st s where s.sku = m.sku);
  end if;
  -- ما يحتاج قراءة تفاصيل: رمز في القائمة ليس في المرآة · أو مستقلّ اختلف سعره في القائمة
  create temp table _need on commit drop as
    select s.sku, s.zid_id, 'new'::text as why from _st s where s.src = 'list' and not exists (select 1 from public.zid_products m where m.sku = s.sku)
    union all
    select d.sku, d.zid_id, 'price' from _df d where d.h_price;
  select count(*) into n_need from _need;

  -- الصمّامات (على القيمة الدقيقة، بلا تدوير)
  if p_full and v_mirror > 0 and (v_matched::numeric / v_mirror) * 100 < READ_PCT then
    v_stop := format('قراءة ناقصة: طابقتُ %s من %s في المرآة (أقلّ من %s%%)', v_matched, v_mirror, READ_PCT);
  elsif v_mirror > 0 and (n_price::numeric / v_mirror) * 100 > PRICE_PCT then
    v_stop := format('تغيّر سعر %s من %s منتجاً في المرآة (أكثر من %s%%)', n_price, v_mirror, PRICE_PCT);
  elsif v_mirror > 0 and (n_new::numeric / v_mirror) * 100 > NEW_PCT then
    v_stop := format('منتجات جديدة %s مقابل %s في المرآة (أكثر من %s%%)', n_new, v_mirror, NEW_PCT);
  end if;

  v_summary := jsonb_build_object(
    'run_id', p_run, 'dry_run', p_dry, 'full', p_full, 'stopped', v_stop is not null, 'stop_reason', v_stop,
    'mirror_count', v_mirror, 'staged', v_staged, 'list_rows', n_list, 'detail_rows', n_detail, 'need_detail_count', n_need, 'excluded_skipped', v_excluded, 'matched', v_matched,
    'qty_changes', n_qty, 'price_changes', n_price, 'publish_changes', n_pub,
    'new_products', n_new, 'new_skipped_no_parent', n_orphan, 'missing_in_zid', n_missing, 'kind_mismatch', n_kind,
    'sample_qty',     (select coalesce(jsonb_agg(x), '[]'::jsonb) from (select sku, q_before as before, case when inf_after then null else q_after end as after, inf_after as infinite from _df where d_qty order by sku limit 30) x),
    'sample_price',   (select coalesce(jsonb_agg(x), '[]'::jsonb) from (select sku, p_before as before, p_after as after from _df where d_price order by sku limit 30) x),
    'sample_publish', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (select sku, pub_before as before, pub_after as after from _df where d_pub order by sku limit 30) x),
    'sample_new',     (select coalesce(jsonb_agg(x), '[]'::jsonb) from (select sku, kind, parent_sku, orphan as skipped_no_parent from _nw order by sku limit 50) x),
    'need_detail',    (select coalesce(jsonb_agg(x), '[]'::jsonb) from (select sku, zid_id, why from _need order by why, sku limit 300) x),
    'sample_missing', case when p_full then (select coalesce(jsonb_agg(m.sku order by m.sku), '[]'::jsonb) from (select sku from public.zid_products m where not exists (select 1 from _st s where s.sku = m.sku) order by sku limit 50) m) else '[]'::jsonb end,
    'sample_kind',    (select coalesce(jsonb_agg(x), '[]'::jsonb) from (select sku, kind_before as mirror, kind as zid from _df where kind <> kind_before order by sku limit 30) x)
  );

  if p_dry or v_stop is not null then
    if v_stop is not null and not p_dry then
      insert into public.activity_log (event_type, zid_sku, details) values ('zid_auto_sync_stopped', null, v_summary - 'sample_qty' - 'sample_price' - 'sample_publish' - 'sample_new' - 'sample_missing' - 'sample_kind' - 'need_detail');
    end if;
    return v_summary;
  end if;

  -- ── الكتابة ──
  -- ١) تعديل القيم في الصفوف الموجودة (الأعمدة المفهرسة ＋ الخانة نفسها داخل raw). sale_price لا يُمَسّ.
  update public.zid_products m set
      quantity = case when d.d_qty then (case when d.inf_after then null else d.q_after end) else m.quantity end,
      price    = case when d.d_price then d.p_after else m.price end,
      published = case when d.d_pub then (case when d.pub_after then 'Yes' else 'No' end) else m.published end,
      raw = jsonb_set(jsonb_set(jsonb_set(m.raw,
              array[i_qty::text],   case when d.d_qty   then (case when d.inf_after then '"Infinite"'::jsonb else to_jsonb(d.q_after) end) else m.raw -> i_qty end),
              array[i_price::text], case when d.d_price then to_jsonb(d.p_after) else m.raw -> i_price end),
              array[i_pub::text],   case when d.d_pub   then to_jsonb(case when d.pub_after then 'Yes' else 'No' end) else m.raw -> i_pub end),
      imported_at = now()
    from _df d
   where d.sku = m.sku and (d.d_qty or d.d_price or d.d_pub)
     and jsonb_typeof(m.raw) = 'array' and jsonb_array_length(m.raw) > greatest(i_qty, i_price, i_pub);

  -- ٢) الجديد: صفّ بطول الرأس، الخانات غير المتاحة فارغة. has_variants: الأب Yes · المستقلّ No · الابن فارغ (الفراغ هو ما يعرّف الابن).
  select coalesce(jsonb_agg(''::text), '[]'::jsonb) into v_blank from generate_series(1, v_len);

  -- ٢-أ) أبناء جدد لآباء موجودين: يُدرَجون بعد آخر أبناء الأب (نزحزح ما بعدهم)
  for r in select parent_sku, count(*) as n from _nw
            where not orphan and kind = 'child' and exists (select 1 from public.zid_products m where m.sku = _nw.parent_sku)
            group by parent_sku order by parent_sku
  loop
    select row_order into v_anchor from public.zid_products where sku = r.parent_sku;
    -- نهاية العائلة: آخر صفّ متتالٍ بعد الأب خانة has_variants فيه فارغة
    select coalesce(max(z.row_order), v_anchor) into v_anchor
      from public.zid_products z
     where z.row_order > v_anchor and coalesce(z.has_variants, '') = ''
       and not exists (select 1 from public.zid_products b where b.row_order > v_anchor and b.row_order < z.row_order and coalesce(b.has_variants, '') <> '');
    update public.zid_products set row_order = row_order + r.n where row_order > v_anchor;
    v_cnt := 0;
    for c in select * from _nw where not orphan and kind = 'child' and parent_sku = r.parent_sku order by child_pos nulls last, sku loop
      v_cnt := v_cnt + 1;
      insert into public.zid_products (sku, barcode, name_ar, price, quantity, published, has_variants, raw, row_order, imported_at)
      values (c.sku, c.barcode, c.name_ar, c.price, case when c.is_infinite then null else c.quantity end,
              case when c.published is null then null when c.published then 'Yes' else 'No' end, null,
              jsonb_set(jsonb_set(jsonb_set(jsonb_set(jsonb_set(v_blank,
                array[i_sku::text], to_jsonb(c.sku)),
                array[i_qty::text], case when c.is_infinite then '"Infinite"'::jsonb when c.quantity is null then '""'::jsonb else to_jsonb(c.quantity) end),
                array[i_price::text], case when c.price is null then '""'::jsonb else to_jsonb(c.price) end),
                array[i_pub::text], case when c.published is null then '""'::jsonb else to_jsonb(case when c.published then 'Yes' else 'No' end) end),
                array[coalesce(i_name, i_sku)::text], case when i_name is null then to_jsonb(c.sku) else to_jsonb(coalesce(c.name_ar, '')) end),
              v_anchor + v_cnt, now());
      if i_bar is not null and c.barcode is not null then
        update public.zid_products set raw = jsonb_set(raw, array[i_bar::text], to_jsonb(c.barcode)) where sku = c.sku;
      end if;
    end loop;
  end loop;

  -- ٢-ب) مستقلّون جدد وعائلات جديدة كاملة: في آخر الجدول (الأب ثم أبناؤه بترتيبهم)
  select coalesce(max(row_order), 0) into v_max from public.zid_products;
  v_cnt := 0;
  -- (تُثبَّت القائمة في جدول مؤقّت قبل الإدراج — فلا يرى الاستعلام ما يُدرَج أثناء الحلقة)
  create temp table _tail on commit drop as
    select n.*, case when n.kind = 'child' then n.parent_sku else n.sku end as fam,
           case when n.kind = 'child' then 1 else 0 end as lvl
      from _nw n
     where not n.orphan and (n.kind <> 'child' or not exists (select 1 from public.zid_products m where m.sku = n.parent_sku));
  for c in select * from _tail order by fam, lvl, child_pos nulls last, sku
  loop
    v_cnt := v_cnt + 1;
    insert into public.zid_products (sku, barcode, name_ar, price, quantity, published, has_variants, raw, row_order, imported_at)
    values (c.sku, c.barcode, c.name_ar, c.price, case when c.is_infinite then null else c.quantity end,
            case when c.published is null then null when c.published then 'Yes' else 'No' end,
            case c.kind when 'parent' then 'Yes' when 'simple' then 'No' else null end,
            jsonb_set(jsonb_set(jsonb_set(jsonb_set(jsonb_set(jsonb_set(v_blank,
              array[i_sku::text], to_jsonb(c.sku)),
              array[i_qty::text], case when c.is_infinite then '"Infinite"'::jsonb when c.quantity is null then '""'::jsonb else to_jsonb(c.quantity) end),
              array[i_price::text], case when c.price is null then '""'::jsonb else to_jsonb(c.price) end),
              array[i_pub::text], case when c.published is null then '""'::jsonb else to_jsonb(case when c.published then 'Yes' else 'No' end) end),
              array[i_hv::text], to_jsonb(case c.kind when 'parent' then 'Yes' when 'simple' then 'No' else '' end)),
              array[coalesce(i_name, i_sku)::text], case when i_name is null then to_jsonb(c.sku) else to_jsonb(coalesce(c.name_ar, '')) end),
            v_max + v_cnt, now());
    if i_bar is not null and c.barcode is not null then
      update public.zid_products set raw = jsonb_set(raw, array[i_bar::text], to_jsonb(c.barcode)) where sku = c.sku;
    end if;
  end loop;

  -- ٣) معرّفات زد ＋ طابع آخر قراءة تفاصيل (لما هو في المرآة فقط)
  insert into public.zid_bot_ids as t (sku, zid_id, checked_at)
    select s.sku, s.zid_id, case when s.src = 'detail' then now() end
      from _st s
     where (s.zid_id is not null or s.src = 'detail') and exists (select 1 from public.zid_products m where m.sku = s.sku)
  on conflict (sku) do update set zid_id = coalesce(excluded.zid_id, t.zid_id), checked_at = coalesce(excluded.checked_at, t.checked_at);

  -- ٤) الميتا ＋ السجلّ ＋ تنظيف الاستلام
  update public.zid_sync_meta set synced_at = now(), product_count = (select count(*) from public.zid_products) where id = 1;
  insert into public.activity_log (event_type, zid_sku, details)
  values ('zid_auto_sync', null, v_summary - 'sample_qty' - 'sample_price' - 'sample_publish' - 'sample_new' - 'sample_missing' - 'sample_kind' - 'need_detail');
  delete from public.zid_bot_stage where run_id = p_run or staged_at < now() - interval '3 days';
  return v_summary || jsonb_build_object('applied', true);
end $$;

revoke all on function public.zid_bot_commit(text, boolean, boolean) from public, anon, authenticated;
grant execute on function public.zid_bot_commit(text, boolean, boolean) to zid_sync_bot;

commit;

-- تحقّق (قراءة):
-- select rolname, rolcanlogin, rolbypassrls from pg_roles where rolname = 'zid_sync_bot';   -- zid_sync_bot · false · false
-- select count(*) from public.zid_bot_stage;                                              -- 0
