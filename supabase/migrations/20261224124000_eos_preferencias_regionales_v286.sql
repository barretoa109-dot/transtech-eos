-- v286: en qué idioma y con qué formato usa EOS cada persona.
--
-- Es de la persona, no del negocio, y vale en todos sus dispositivos. Sin fila
-- vale lo de siempre: español, números como en Paraguay y ninguna moneda extra.
--
-- `idioma` en null significa "el del dispositivo". `moneda_visual` es solo una
-- vista extra: la moneda base sigue en `eos_finanzas_politica.moneda`.
-- `version` sube con cada cambio, para que dos dispositivos no se pisen.
--
-- Cada uno ve y toca solo lo suyo, con su propia sesión.
--
-- ROLLBACK:
--   drop table public.eos_preferencias_regionales_v286;

set local lock_timeout = '5s';
set local idle_in_transaction_session_timeout = '30s';

create table if not exists public.eos_preferencias_regionales_v286 (
  usuario_id uuid primary key references auth.users(id) on delete cascade,
  idioma text check (idioma in ('es', 'en', 'pt', 'de', 'zh')),
  formato text not null default 'es-PY'
    check (formato in ('es-PY', 'en-US', 'pt-BR', 'de-DE', 'zh-CN')),
  moneda_visual text check (moneda_visual in ('PYG', 'USD', 'BRL', 'ARS', 'EUR')),
  zona_horaria text not null default 'America/Asuncion'
    check (length(zona_horaria) between 1 and 64),
  version integer not null default 1 check (version > 0),
  actualizado_en timestamptz not null default now()
);

comment on table public.eos_preferencias_regionales_v286 is
  'v286: idioma, formato de números y moneda visual de cada persona.';

alter table public.eos_preferencias_regionales_v286 enable row level security;

revoke all on table public.eos_preferencias_regionales_v286 from public, anon, authenticated;
grant select, insert, update on table public.eos_preferencias_regionales_v286 to authenticated;
grant select, insert, update, delete on table public.eos_preferencias_regionales_v286 to service_role;

drop policy if exists preferencias_regionales_select on public.eos_preferencias_regionales_v286;
create policy preferencias_regionales_select on public.eos_preferencias_regionales_v286
  for select to authenticated using (usuario_id = (select auth.uid()));

drop policy if exists preferencias_regionales_insert on public.eos_preferencias_regionales_v286;
create policy preferencias_regionales_insert on public.eos_preferencias_regionales_v286
  for insert to authenticated with check (usuario_id = (select auth.uid()));

drop policy if exists preferencias_regionales_update on public.eos_preferencias_regionales_v286;
create policy preferencias_regionales_update on public.eos_preferencias_regionales_v286
  for update to authenticated
  using (usuario_id = (select auth.uid()))
  with check (usuario_id = (select auth.uid()));
