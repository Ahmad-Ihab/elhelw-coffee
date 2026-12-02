-- One receipt per submission so a retry cannot create another cafe or charge stock twice.
create table public.cafe_sample_receipts (
 actor uuid not null, request_id uuid not null, fingerprint bytea not null, cafe_id uuid,
 primary key(actor,request_id)
);
alter table public.cafe_sample_receipts enable row level security;
revoke all on public.cafe_sample_receipts from public,anon,authenticated;

create function public.save_cafe_sample_visit(p_request uuid,p_new_cafe jsonb,p_cafe_id uuid,p_lines jsonb,p_feedback text)
returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare
 actor_id uuid:=auth.uid(); did uuid; cid uuid; sid uuid; fingerprint_value bytea;
 previous public.cafe_sample_receipts%rowtype; line record; stock jsonb; remaining jsonb;
 kg numeric; cost numeric; total numeric:=0;
begin
 if actor_id is null or p_request is null or (p_new_cafe is null)=(p_cafe_id is null)
    or jsonb_typeof(p_lines) is distinct from 'array' then raise exception 'Invalid request'; end if;
 if not public.is_admin() and public.current_distributor_id() is null then raise exception 'Distributor account required'; end if;
 fingerprint_value:=sha256(convert_to(jsonb_build_array(p_new_cafe,p_cafe_id,p_lines,p_feedback)::text,'UTF8'));
 insert into public.cafe_sample_receipts(actor,request_id,fingerprint) values(actor_id,p_request,fingerprint_value)
 on conflict do nothing;
 if not found then
   select * into strict previous from public.cafe_sample_receipts where actor=actor_id and request_id=p_request;
   if previous.fingerprint<>fingerprint_value then raise exception 'Request ID already used'; end if;
   return previous.cafe_id;
 end if;
 if p_new_cafe is not null then
   cid:=public.create_cafe_with_optional_sample(p_new_cafe,null,null,null);
 else
   cid:=p_cafe_id;
   if jsonb_array_length(p_lines)=0 then raise exception 'At least one bag is required'; end if;
 end if;
 select distributor_id into did from public.cafes where id=cid and (p_new_cafe is not null or active) and
   (distributor_id=public.current_distributor_id() or public.is_admin()) for share;
 if not found then raise exception 'Invalid or inactive cafe'; end if;
 if jsonb_array_length(p_lines)>0 then
   insert into public.samples(distributor_id,cafe_id,sample_date,feedback,marketing_cost,created_by)
     values(did,cid,current_date,p_feedback,0,actor_id) returning id into sid;
   for line in select * from jsonb_to_recordset(p_lines) as l(product_id uuid,bags jsonb) order by product_id loop
     if jsonb_typeof(line.bags) is distinct from 'object' then raise exception 'Invalid quantity'; end if;
     kg:=public.bags_to_kg(line.bags);
     if kg is null or kg<=0 then raise exception 'At least one bag is required'; end if;
     select cost_per_unit into cost from public.products where id=line.product_id and active;
     if not found then raise exception 'Invalid active product'; end if;
     cost:=coalesce(cost,0);
     select bag_counts into stock from public.sample_stock_balances
       where distributor_id=did and product_id=line.product_id for update;
     if stock is null then raise exception 'No sample stock for this product'; end if;
     remaining:=public.bags_subtract(stock,line.bags);
     update public.sample_stock_balances set bag_counts=remaining,quantity=quantity-kg,updated_at=now()
       where distributor_id=did and product_id=line.product_id;
     insert into public.sample_items(sample_id,product_id,quantity,unit_cost,total_cost,bag_counts)
       values(sid,line.product_id,kg,cost,kg*cost,line.bags);
     insert into public.sample_stock_movements(distributor_id,product_id,movement_type,quantity,bag_counts,reference_id,notes,created_by)
       values(did,line.product_id,'distributed_to_cafe',kg,line.bags,sid,p_feedback,actor_id);
     total:=total+kg*cost;
   end loop;
   update public.samples set marketing_cost=total where id=sid;
   insert into public.distributor_expenses(distributor_id,expense_type,amount,reference_id,notes)
     values(did,'sample',total,sid,coalesce(p_feedback,'Coffee samples'));
 end if;
 update public.cafe_sample_receipts set cafe_id=cid where actor=actor_id and request_id=p_request;
 return cid;
end; $$;

create function public.edit_assigned_cafe(p_cafe_id uuid,p_details jsonb) returns void
language plpgsql security definer set search_path=pg_catalog,public as $$
declare lat double precision:=nullif(p_details->>'latitude','')::double precision;
 lng double precision:=nullif(p_details->>'longitude','')::double precision;
begin
 if auth.uid() is null then raise exception 'Sign in required'; end if;
 if coalesce(trim(p_details->>'name'),'')='' then raise exception 'Cafe name is required'; end if;
 if (lat is null)<>(lng is null) or lat not between -90 and 90 or lng not between -180 and 180 then raise exception 'Invalid location'; end if;
 update public.cafes set name=trim(p_details->>'name'),contact_name=nullif(trim(p_details->>'contact_name'),''),
 phone=nullif(trim(p_details->>'phone'),''),address=nullif(trim(p_details->>'address'),''),
 notes=nullif(trim(p_details->>'notes'),''),latitude=lat,longitude=lng
 where id=p_cafe_id and (distributor_id=public.current_distributor_id() or public.is_admin());
 if not found then raise exception 'Cafe not found'; end if;
end; $$;
revoke all on function public.edit_assigned_cafe(uuid,jsonb),public.save_cafe_sample_visit(uuid,jsonb,uuid,jsonb,text) from public,anon;
grant execute on function public.edit_assigned_cafe(uuid,jsonb),public.save_cafe_sample_visit(uuid,jsonb,uuid,jsonb,text) to authenticated;
