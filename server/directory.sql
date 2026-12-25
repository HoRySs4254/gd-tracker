-- Existing installations: apply independently of history.sql before enabling the directory.
begin;
create or replace function public.gd_list()
returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(nick order by updated desc,slug),'[]') from
 (select nick,updated,slug from gd_private.players
  where snapshot #> '{homeVideos,$listed}' = 'true'::jsonb
  order by updated desc,slug limit 100) q
$$;
revoke execute on function public.gd_list() from public,anon,authenticated;
grant execute on function public.gd_list() to anon;
commit;
