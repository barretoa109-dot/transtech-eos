-- v283: a qué espacio (Personal o Negocio) va cada movimiento, por reglas.
--
-- Tres clases: por comercio (la descripción entera, normalizada), por palabra
-- (que aparece en la descripción) y por horario. Las de comercio se aprenden
-- solas cuando la persona corrige o confirma; las otras las escribe ella.
--
-- Una regla aprendida solo se aplica sola desde la segunda vez que la persona
-- dice lo mismo. Si después dice lo contrario, vuelve a uno: un comercio donde
-- a veces compra para la casa y a veces para el negocio nunca se etiqueta solo.
--
-- Cada uno ve y toca solo lo suyo, con su propia sesión.
--
-- ROLLBACK:
--   drop function public.eos_aprender_ambito_v283(jsonb);
--   drop table public.eos_reglas_ambito_v283;

-- Referenciar auth.users frena los ingresos mientras dura la migración: si no
-- consigue el lugar en 5 s, falla y se repite; si se corta la conexión, la base
-- la cierra al minuto (ver el control 7 de scripts/migraciones-sanas.mjs).
set local lock_timeout = '5s';
set local idle_in_transaction_session_timeout = '60s';

create table if not exists public.eos_reglas_ambito_v283 (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null references auth.users(id) on delete cascade,
  clase text not null check (clase in ('comercio', 'palabra', 'horario')),
  -- En las de horario es el propio horario escrito ("1,2,3,4,5 08:00-18:00"), para que no se repita.
  patron text not null check (char_length(patron) between 2 and 120),
  ambito text not null check (ambito in ('personal', 'negocio')),
  origen text not null default 'persona' check (origen in ('persona', 'aprendida')),
  veces integer not null default 1 check (veces >= 1),
  dias smallint[] check (dias is null or (cardinality(dias) between 1 and 7 and dias <@ array[0,1,2,3,4,5,6]::smallint[])),
  desde time,
  hasta time,
  actualizada_en timestamptz not null default now(),
  unique (usuario_id, clase, patron),
  check ((clase = 'horario') = (dias is not null)),
  check ((desde is null) = (hasta is null)),
  check (clase = 'horario' or desde is null)
);

comment on table public.eos_reglas_ambito_v283 is
  'v283: reglas para saber si un movimiento es Personal o del Negocio (comercio, palabra u horario).';

alter table public.eos_reglas_ambito_v283 enable row level security;

revoke all on table public.eos_reglas_ambito_v283 from public, anon, authenticated;
grant select, insert, update, delete on table public.eos_reglas_ambito_v283 to authenticated;
grant select, insert, update, delete on table public.eos_reglas_ambito_v283 to service_role;

drop policy if exists reglas_ambito_select on public.eos_reglas_ambito_v283;
create policy reglas_ambito_select on public.eos_reglas_ambito_v283
  for select to authenticated using (usuario_id = (select auth.uid()));

drop policy if exists reglas_ambito_insert on public.eos_reglas_ambito_v283;
create policy reglas_ambito_insert on public.eos_reglas_ambito_v283
  for insert to authenticated with check (usuario_id = (select auth.uid()));

drop policy if exists reglas_ambito_update on public.eos_reglas_ambito_v283;
create policy reglas_ambito_update on public.eos_reglas_ambito_v283
  for update to authenticated
  using (usuario_id = (select auth.uid()))
  with check (usuario_id = (select auth.uid()));

drop policy if exists reglas_ambito_delete on public.eos_reglas_ambito_v283;
create policy reglas_ambito_delete on public.eos_reglas_ambito_v283
  for delete to authenticated using (usuario_id = (select auth.uid()));

-- Anotar lo que la persona dijo de uno o varios comercios. `[{patron, ambito}]`,
-- sin patrones repetidos. Con permisos de quien llama: la RLS sigue valiendo.
create or replace function public.eos_aprender_ambito_v283(p_items jsonb)
returns void
language sql
security invoker
set search_path = ''
as $$
  insert into public.eos_reglas_ambito_v283 as r (usuario_id, clase, patron, ambito, origen)
  select (select auth.uid()), 'comercio', i.patron, i.ambito, 'aprendida'
  from jsonb_to_recordset(p_items) as i(patron text, ambito text)
  on conflict (usuario_id, clase, patron) do update set
    veces = case when r.ambito = excluded.ambito then r.veces + 1 else 1 end,
    -- Una regla que escribió la persona sigue siendo suya mientras no la contradiga.
    origen = case when r.ambito = excluded.ambito then r.origen else 'aprendida' end,
    ambito = excluded.ambito,
    actualizada_en = now();
$$;

comment on function public.eos_aprender_ambito_v283(jsonb) is
  'v283: suma lo que la persona confirmó o corrigió a sus reglas de Personal o Negocio por comercio.';

revoke all on function public.eos_aprender_ambito_v283(jsonb) from public, anon;
grant execute on function public.eos_aprender_ambito_v283(jsonb) to authenticated;
