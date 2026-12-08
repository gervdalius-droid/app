-- swood_names(p_solids): the label codes and part names SWOOD gave the model's solids (SOLIDNAME → DETALĖS KODAS, DETALĖ),
-- as imported in ShopFlow (orders[].parts) and Nesting (fabflow_projects parts). Used by the Offer / Brėžiniai drawings of a STEP
-- model so the drawings name every part as the labels, CNC programs and reportlist do. security invoker: the caller's own access
-- (RLS on workspaces / fabflow_projects) decides what it sees.
create or replace function public.swood_names(p_solids text[])
returns table(src text, project text, at text, solid text, code text, name text)
language sql stable security invoker set search_path = public as $$
  select 'shopflow', trim(coalesce(o->>'num', '') || ' ' || coalesce(o->>'product', o->>'client', '')), coalesce(o->>'createdAt', ''),
         p->>'solid', coalesce(p->>'code', ''), coalesce(p->>'name', '')
  from workspaces w,
       jsonb_array_elements(case when jsonb_typeof(w.data->'orders') = 'array' then w.data->'orders' else '[]'::jsonb end) o,
       jsonb_array_elements(case when jsonb_typeof(o->'parts') = 'array' then o->'parts' else '[]'::jsonb end) p
  where p->>'solid' = any(p_solids)
  union all
  select 'nesting', f.name, coalesce(f.updated_at::text, ''), p->>'origName', coalesce(p->>'layoutName', ''), coalesce(p->>'name', '')
  from fabflow_projects f,
       jsonb_array_elements(case when jsonb_typeof(f.data->'parts') = 'array' then f.data->'parts' else '[]'::jsonb end) p
  where p->>'origName' = any(p_solids)
$$;
revoke all on function public.swood_names(text[]) from public, anon;
grant execute on function public.swood_names(text[]) to authenticated;
