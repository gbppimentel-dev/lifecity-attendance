begin;
do $$
declare item record; target oid; body text; original_meta jsonb; updated_meta jsonb;
begin
  for item in select * from (values
    ('public.attendance_catalog_v4(text,text,timestamp with time zone,integer,integer)','27793a4cfbdbb3a7183f7169e09bff6a','6b861956061cde48576649073189377a','service_date+interval ''3 hours''','coalesce(service_end,service_date+interval ''3 hours'')',1),
    ('public.attendance_report_v4(jsonb,text,boolean,integer,integer,timestamp with time zone)','e328d7df053e2b6d079c205bea52d6ae','eee5a203fac64ac5efcdd0a2832466c4','service_date+interval ''3 hours''','coalesce(service_end,service_date+interval ''3 hours'')',1),
    ('public.lc_dashboard_snapshot(text,uuid)','44292037ef851c3af1791ddf392851ae','aaf70de399764db38d9223c362732d05','e.starts_at+interval ''3 hours''','coalesce(e.ends_at,e.starts_at+interval ''3 hours'')',1),
    ('public.lc_export_services_v2(text,integer,integer,text,boolean,text)','58310ac32a683b81a0967ecae1349266','6f85dda60a84747db1b55c79b48824cc','e.starts_at+interval ''3 hours''','coalesce(e.ends_at,e.starts_at+interval ''3 hours'')',1),
    ('public.lc_guest_services(integer)','bef16cbb04a34297f5b3ce206baaf152','72a0b17a7fc6a825334458fa4c1f8bec','e.starts_at>clock_value-interval ''3 hours''','coalesce(e.ends_at,e.starts_at+interval ''3 hours'')>clock_value',2),
    ('public.lc_my_member_portal(integer)','c52dd7417bf8c73d104db25224137320','bf189f9e9e3871f17ca7fda3cf86fdb0','e.starts_at+interval ''3 hours''','coalesce(e.ends_at,e.starts_at+interval ''3 hours'')',3),
    ('public.lc_scanner_services()','fa11ab69d0c0f4fa22cf26a9f394913f','665167bed190bfe9990e9ec866cd1f20','e.starts_at+interval ''3 hours''','coalesce(e.ends_at,e.starts_at+interval ''3 hours'')',1)
  ) as v(signature,before_hash,after_hash,old_expression,new_expression,expected_count)
  loop
    target := to_regprocedure(item.signature);
    if target is null then raise exception 'Required service function missing: %',item.signature; end if;
    select prosrc,jsonb_build_object('owner',proowner,'acl',proacl,'definer',prosecdef,'config',proconfig,'volatility',provolatile)
      into body,original_meta from pg_proc where oid=target;
    if md5(body)=item.after_hash then continue; end if;
    if md5(body)<>item.before_hash then raise exception 'Service function changed; review before updating: %',item.signature; end if;
    if (length(body)-length(replace(body,item.old_expression,'')))/length(item.old_expression)<>item.expected_count then
      raise exception 'Unexpected service cutoff expression: %',item.signature;
    end if;
    execute replace(pg_get_functiondef(target),item.old_expression,item.new_expression);
    select jsonb_build_object('owner',proowner,'acl',proacl,'definer',prosecdef,'config',proconfig,'volatility',provolatile)
      into updated_meta from pg_proc where oid=target;
    if original_meta is distinct from updated_meta or (select md5(prosrc) from pg_proc where oid=target)<>item.after_hash then
      raise exception 'Service function verification failed: %',item.signature;
    end if;
  end loop;
end $$;
notify pgrst, 'reload schema';
commit;
