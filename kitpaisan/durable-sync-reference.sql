create schema if not exists pos_recovery;
revoke all on schema pos_recovery from public, anon, authenticated;
create table pos_recovery.kitpaisan_backup as select clock_timestamp() as backed_up_at,to_jsonb(p) as data from public.products p where shop_key='kitpaisan';
create table pos_recovery.kitpaisan_product_history (
 id bigint generated always as identity primary key,
 changed_at timestamptz not null default clock_timestamp(),
 actor uuid, operation text not null, product_id text not null,
 before_data jsonb, after_data jsonb
);
alter table public.products add column if not exists sync_revision bigint not null default 0;
create function pos_recovery.guard_kitpaisan_products() returns trigger
language plpgsql security definer set search_path=pg_catalog as $$
begin
 if (case when TG_OP='DELETE' then OLD.shop_key else NEW.shop_key end) <> 'kitpaisan'
    and (TG_OP='INSERT' or OLD.shop_key <> 'kitpaisan') then
   if TG_OP='DELETE' then return OLD; else return NEW; end if;
 end if;
 if current_setting('role',true) in ('authenticated','anon') then
   if auth.uid() is null or coalesce(current_setting('request.headers',true),'{}')::jsonb->>'x-pos-write-mode' is distinct from 'kitpaisan-v2' then
     raise exception 'เปิดเว็บกิจไพศาลใหม่เพื่ออัปเดตระบบบันทึกสินค้า' using errcode='42501';
   end if;
 end if;
 if TG_OP='UPDATE' then NEW.sync_revision=OLD.sync_revision+1; NEW.updated_at=clock_timestamp(); end if;
 insert into pos_recovery.kitpaisan_product_history(actor,operation,product_id,before_data,after_data)
 values(auth.uid(),TG_OP,case when TG_OP='DELETE' then OLD.id else NEW.id end,
 case when TG_OP<>'INSERT' then to_jsonb(OLD) end,case when TG_OP<>'DELETE' then to_jsonb(NEW) end);
 if TG_OP='DELETE' then return OLD; else return NEW; end if;
end $$;
revoke all on function pos_recovery.guard_kitpaisan_products() from public,anon,authenticated;
create trigger guard_kitpaisan_products before insert or update or delete on public.products for each row execute function pos_recovery.guard_kitpaisan_products();
create function public.save_kitpaisan_product(p_product jsonb,p_expected_revision bigint) returns jsonb
language plpgsql security invoker set search_path=pg_catalog as $$
declare existing public.products; saved public.products; product_id text := p_product->>'id';
begin
 if auth.uid() is null then raise exception 'ต้องเข้าสู่ระบบก่อนบันทึก'; end if;
 if product_id is null or left(product_id,10)<>'kitpaisan:' then raise exception 'Invalid shop'; end if;
 select * into existing from public.products where id=product_id for update;
 if found then
   if existing.shop_key<>'kitpaisan' then raise exception 'Invalid shop'; end if;
   if p_expected_revision is null or existing.sync_revision<>p_expected_revision then
     raise exception 'POS_CONFLICT ข้อมูลสินค้าถูกแก้ไขจากเครื่องอื่น กรุณาตรวจสอบก่อนบันทึก';
   end if;
   update public.products set
    name=case when p_product?'name' then p_product->>'name' else name end,
    sku=case when p_product?'sku' then p_product->>'sku' else sku end,
    category=case when p_product?'category' then p_product->>'category' else category end,
    price=case when p_product?'price' then (p_product->>'price')::numeric else price end,
    stock=case when p_product?'stock' then (p_product->>'stock')::integer else stock end,
    unit=case when p_product?'unit' then p_product->>'unit' else unit end,
    icon=case when p_product?'icon' then p_product->>'icon' else icon end,
    deleted_at=case when p_product?'deleted_at' then (p_product->>'deleted_at')::timestamptz else deleted_at end
   where id=product_id returning * into saved;
 else
   if p_expected_revision is distinct from -1 then raise exception 'POS_CONFLICT ไม่พบสินค้าต้นฉบับ'; end if;
   insert into public.products(id,shop_key,owner_id,name,sku,category,price,stock,unit,icon,updated_at)
   values(product_id,'kitpaisan',auth.uid(),p_product->>'name',p_product->>'sku',p_product->>'category',
   (p_product->>'price')::numeric,coalesce((p_product->>'stock')::integer,0),coalesce(p_product->>'unit','ชิ้น'),coalesce(p_product->>'icon','📦'),clock_timestamp())
   returning * into saved;
 end if;
 return to_jsonb(saved);
end $$;
revoke all on function public.save_kitpaisan_product(jsonb,bigint) from public,anon;
grant execute on function public.save_kitpaisan_product(jsonb,bigint) to authenticated;
create table pos_recovery.kitpaisan_receipt_candidates as
select distinct on (item->>'id') s.sale_date,item as receipt_item
from public.sales s cross join lateral jsonb_array_elements(s.data::jsonb->'items') item
where s.shop_key='kitpaisan' order by item->>'id',s.sale_date desc;

alter table public.products add column if not exists is_hidden boolean not null default false;
create or replace function public.save_kitpaisan_product(p_product jsonb,p_expected_revision bigint) returns jsonb
language plpgsql security invoker set search_path=pg_catalog as $$
declare existing public.products; saved public.products; product_id text := p_product->>'id';
begin
 if auth.uid() is null then raise exception 'ต้องเข้าสู่ระบบก่อนบันทึก'; end if;
 if product_id is null or left(product_id,10)<>'kitpaisan:' then raise exception 'Invalid shop'; end if;
 select * into existing from public.products where id=product_id for update;
 if found then
   if existing.shop_key<>'kitpaisan' then raise exception 'Invalid shop'; end if;
   if p_expected_revision is null or existing.sync_revision<>p_expected_revision then
     raise exception 'POS_CONFLICT ข้อมูลสินค้าถูกแก้ไขจากเครื่องอื่น กรุณาตรวจสอบก่อนบันทึก';
   end if;
   update public.products set
    name=case when p_product?'name' then p_product->>'name' else name end,
    sku=case when p_product?'sku' then p_product->>'sku' else sku end,
    category=case when p_product?'category' then p_product->>'category' else category end,
    price=case when p_product?'price' then (p_product->>'price')::numeric else price end,
    stock=case when p_product?'stock' then (p_product->>'stock')::integer else stock end,
    unit=case when p_product?'unit' then p_product->>'unit' else unit end,
    icon=case when p_product?'icon' then p_product->>'icon' else icon end,
    is_hidden=case when p_product?'hidden' then (p_product->>'hidden')::boolean else is_hidden end,
    deleted_at=case when p_product?'deleted_at' then (p_product->>'deleted_at')::timestamptz else deleted_at end
   where id=product_id returning * into saved;
 else
   if p_expected_revision is distinct from -1 then raise exception 'POS_CONFLICT ไม่พบสินค้าต้นฉบับ'; end if;
   insert into public.products(id,shop_key,owner_id,name,sku,category,price,stock,unit,icon,is_hidden,updated_at)
   values(product_id,'kitpaisan',auth.uid(),p_product->>'name',p_product->>'sku',p_product->>'category',
   (p_product->>'price')::numeric,coalesce((p_product->>'stock')::integer,0),coalesce(p_product->>'unit','ชิ้น'),coalesce(p_product->>'icon','📦'),coalesce((p_product->>'hidden')::boolean,false),clock_timestamp())
   returning * into saved;
 end if;
 return to_jsonb(saved);
end $$;
