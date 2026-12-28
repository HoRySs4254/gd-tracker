-- Apply after supabase.sql. Only the public summary is exposed through gd_read.
begin;
alter table gd_private.players add column if not exists revision bigint not null default 0;
alter table gd_private.players add column if not exists recovery jsonb;
create table if not exists gd_private.backups(
  slug text references gd_private.players(slug) on delete cascade,
  revision bigint not null, saved_at timestamptz not null default clock_timestamp(),
  snapshot jsonb not null, recovery jsonb, reason text not null,
  primary key(slug,revision)
);
alter table gd_private.backups enable row level security;
revoke all on gd_private.backups from public,anon,authenticated;

create or replace function gd_private.regresses(a jsonb,b jsonb)
returns boolean language sql immutable set search_path='' as $$
 select b is null or exists (
   select 1 from unnest(array['attempts','playtimeNs','deadNs','datedAttempts']) f
   where coalesce((a->'totals'->>f)::numeric,0)>coalesce((b->'totals'->>f)::numeric,0)
 ) or exists (
   select 1 from jsonb_array_elements(a->'days') d
   where not exists (select 1 from jsonb_array_elements(b->'days') e
    where e->>'dayKey'=d->>'dayKey' and coalesce((e->>'attempts')::bigint,0)>=coalesce((d->>'attempts')::bigint,0)
    and coalesce((e->>'playtimeNs')::bigint,0)>=coalesce((d->>'playtimeNs')::bigint,0))
 )
$$;

create or replace function gd_private.before_sync() returns trigger
language plpgsql security definer set search_path='' as $$
declare action text:=coalesce(nullif(current_setting('gd.action',true),''),'legacy');
  target text:=current_setting('gd.target',true); a jsonb; b jsonb;
begin
 if new.snapshot is not distinct from old.snapshot and new.recovery is not distinct from old.recovery then
   new.updated:=old.updated; return new;
 end if;
 if old.recovery is not null and action='legacy' then raise exception 'Update GD tracker'; end if;
 if action<>'restore' then
   for a in select value from jsonb_array_elements(old.snapshot->'levels') loop
     if action in ('reset','remove') and a->>'key'=target then continue; end if;
     select value into b from jsonb_array_elements(new.snapshot->'levels') where value->>'key'=a->>'key';
     if gd_private.regresses(a,b) then raise exception 'History protected'; end if;
   end loop;
 end if;
 if old.snapshot is not null then
   -- One daily checkpoint plus a checkpoint before each destructive operation.
   if action in ('reset','remove','restore','continue') or not exists(
     select from gd_private.backups where slug=old.slug and saved_at>=date_trunc('day',now())
   ) then
     insert into gd_private.backups(slug,revision,snapshot,recovery,reason)
     values(old.slug,old.revision,old.snapshot,old.recovery,action);
     delete from gd_private.backups where slug=old.slug and revision in
       (select revision from gd_private.backups where slug=old.slug order by revision desc offset 7);
   end if;
 end if;
 new.revision:=old.revision+1;
 new.updated:=clock_timestamp();
 return new;
end $$;
drop trigger if exists protect_history on gd_private.players;
create trigger protect_history before update of snapshot,recovery on gd_private.players
for each row execute function gd_private.before_sync();

create or replace function public.gd_history(nick_input text,personal_key text,request jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare p gd_private.players%rowtype; action text:=request->>'action'; target text:=request->>'target';
  stats jsonb:=request->'stats'; meta jsonb:=request->'recovery'; backup gd_private.backups%rowtype;
begin
 select * into p from gd_private.players where slug=lower(nick_input)
 and verifier=sha256(convert_to(personal_key,'UTF8')) for update;
 if not found then raise exception 'Profile not available'; end if;
 if action='read' then
   return jsonb_build_object('revision',p.revision,'stats',p.snapshot,'recovery',p.recovery,
     'updated',floor(extract(epoch from p.updated)),
     'backups',coalesce((select jsonb_agg(jsonb_build_object('revision',revision,'date',saved_at,'reason',reason)
       order by revision desc) from gd_private.backups where slug=p.slug),'[]'::jsonb));
 end if;
 if (request->>'revision')::bigint is distinct from p.revision then raise exception 'Stale revision'; end if;
 if action in ('reset','remove','continue','restore') then
   if target is null or target !~ '^level:[0-9]+(-local|-editor)?$' or request->>'confirm' is distinct from action||':'||target
     then raise exception 'Confirmation required'; end if;
 elsif action is distinct from 'save' then raise exception 'Invalid action'; end if;
 if action='restore' then
   select * into backup from gd_private.backups b where slug=p.slug
     and (request->>'backup' is null or revision=(request->>'backup')::bigint)
     and exists(select from jsonb_array_elements(b.snapshot->'levels') l where l->>'key'=target)
     order by revision desc limit 1;
   if not found then raise exception 'Backup not found'; end if;
   if not exists(select 1 from jsonb_array_elements(backup.snapshot->'levels') l where l->>'key'=target)
     then raise exception 'Level not found'; end if;
   stats:=jsonb_set(p.snapshot,'{levels}',
     coalesce((select jsonb_agg(l) from jsonb_array_elements(p.snapshot->'levels') l where l->>'key'<>target),'[]')
     || (select jsonb_agg(l) from jsonb_array_elements(backup.snapshot->'levels') l where l->>'key'=target));
   meta:=coalesce(p.recovery,'{}')-target;
   if jsonb_typeof(request->'checkpoint')='object' then
     meta:=meta||jsonb_build_object(target,(request->'checkpoint')||jsonb_build_object('base',
       (select l from jsonb_array_elements(backup.snapshot->'levels') l where l->>'key'=target)));
   elsif backup.recovery ? target then meta:=meta||jsonb_build_object(target,backup.recovery->target);end if;
 end if;
 if stats->'format' is distinct from '2'::jsonb or jsonb_typeof(stats->'levels') is distinct from 'array'
    or jsonb_array_length(stats->'levels')>500 or jsonb_array_length(coalesce(stats->'goals','[]'))>5
    or octet_length(stats::text)>2097152 or jsonb_typeof(meta) is distinct from 'object'
    or octet_length(meta::text)>3145728
    or stats-array['levels','goals','format','homeVideos','dayMinutes','gdl'] <> '{}'::jsonb
    or (select count(distinct l->>'key') from jsonb_array_elements(stats->'levels') l)<>jsonb_array_length(stats->'levels')
    then raise exception 'Invalid summary'; end if;
 perform set_config('gd.action',action,true);
 perform set_config('gd.target',coalesce(target,''),true);
 update gd_private.players set snapshot=stats,recovery=meta where slug=p.slug returning revision into p.revision;
 perform set_config('gd.action','',true);
 perform set_config('gd.target','',true);
 return jsonb_build_object('revision',p.revision);
end $$;
revoke execute on function public.gd_history(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.gd_history(text,text,jsonb) to anon;
commit;
