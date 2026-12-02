-- Integration check. Runs against a populated distributor catalog; all fixtures roll back.
begin;
do $test$
declare
 d public.distributors%rowtype; ids uuid[]; cid uuid; sid uuid;
 req uuid:=gen_random_uuid(); details jsonb:='{"name":"QA sample visit"}'; lines jsonb;
begin
 select * into strict d from public.distributors where active and user_id is not null order by id limit 1;
 select array_agg(id order by id) into ids from (select id from public.products where active order by id limit 2) p;
 assert cardinality(ids)=2;
 perform set_config('request.jwt.claim.sub',d.user_id::text,true);
 insert into public.sample_stock_balances(distributor_id,product_id,quantity,bag_counts)
 select d.id,id,0.4,'{"100":4}'::jsonb from unnest(ids) id
 on conflict(distributor_id,product_id) where distributor_id is not null do update set quantity=excluded.quantity,bag_counts=excluded.bag_counts;
 lines:=jsonb_build_array(jsonb_build_object('product_id',ids[1],'bags','{"100":2}'::jsonb),
                          jsonb_build_object('product_id',ids[2],'bags','{"100":1}'::jsonb));
 cid:=public.save_cafe_sample_visit(req,details,null,lines,'QA');
 assert cid=public.save_cafe_sample_visit(req,details,null,lines,'QA');
 select id into strict sid from public.samples where cafe_id=cid;
 assert (select count(*)=2 and sum(quantity)=0.3 from public.sample_items where sample_id=sid);
 assert (select count(*)=1 from public.distributor_expenses where reference_id=sid);
 assert (select count(*)=2 from public.sample_stock_movements where reference_id=sid);
 perform public.edit_assigned_cafe(cid,'{"name":"QA updated","notes":"updated"}');
 assert (select name='QA updated' and notes='updated' and distributor_id=d.id from public.cafes where id=cid);
 update public.cafes set status='active' where id=cid;
 begin
   perform public.save_cafe_sample_visit(gen_random_uuid(),null,cid,jsonb_set(lines,'{1,bags,100}','9'),'QA');
   raise exception 'Expected insufficient stock';
 exception when others then
   if sqlerrm not like 'Insufficient stock%' then raise; end if;
 end;
 assert (select quantity=0.2 and (bag_counts->>'100')::int=2 from public.sample_stock_balances where distributor_id=d.id and product_id=ids[1]);
 assert (select count(*)=1 from public.samples where cafe_id=cid);
 perform public.save_cafe_sample_visit(gen_random_uuid(),null,cid,lines,'QA');
 assert (select count(*)=2 from public.samples where cafe_id=cid);
 perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
 begin
   perform public.edit_assigned_cafe(cid,'{"name":"Wrong account"}');
   raise exception 'Expected edit denial';
 exception when others then
   if sqlerrm<>'Cafe not found' then raise; end if;
 end;
end;
$test$;
rollback;
