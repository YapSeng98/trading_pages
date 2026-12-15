-- 3D Investment Office · 010 check. READ-ONLY, one row. Expect: my_sg_caps 0 (after the undo: 2).
-- (If 007 hasn't run, the table is missing and the answer is null: run this check again after 007.)
select case when to_regclass('public.inv_limits') is null then null
            else (xpath('/row/n/text()', query_to_xml(
                   'select count(*) as n from public.inv_limits where market in (''MY'', ''SG'')', false, true, '')))[1]::text::int
       end as my_sg_caps;   -- 0
