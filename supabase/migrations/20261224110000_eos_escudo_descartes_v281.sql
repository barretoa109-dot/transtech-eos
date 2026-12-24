-- v281: los cobros que la persona ya miró en el Escudo Anti-Comisiones.
--
-- El Escudo se calcula en el momento, sobre los gastos ya cargados: no se guarda
-- ningún hallazgo. Lo único que hay que recordar es a cuáles la persona ya les
-- dijo "está bien", para no volver a mostrárselos.
--
-- Cada uno ve y toca solo lo suyo, con su propia sesión.
--
-- ROLLBACK:
--   drop table public.eos_escudo_descartes_v281;

create table if not exists public.eos_escudo_descartes_v281 (
  usuario_id uuid not null references auth.users(id) on delete cascade,
  ambito text not null check (ambito in ('personal', 'negocio')),
  clave text not null check (length(clave) between 1 and 400),
  creado_en timestamptz not null default now(),
  primary key (usuario_id, ambito, clave)
);

comment on table public.eos_escudo_descartes_v281 is
  'v281: hallazgos del Escudo Anti-Comisiones que la persona ya reconoció.';

alter table public.eos_escudo_descartes_v281 enable row level security;

revoke all on table public.eos_escudo_descartes_v281 from public, anon, authenticated;
grant select, insert, delete on table public.eos_escudo_descartes_v281 to authenticated;
grant select, insert, update, delete on table public.eos_escudo_descartes_v281 to service_role;

drop policy if exists escudo_descartes_select on public.eos_escudo_descartes_v281;
create policy escudo_descartes_select on public.eos_escudo_descartes_v281
  for select to authenticated using (usuario_id = (select auth.uid()));

drop policy if exists escudo_descartes_insert on public.eos_escudo_descartes_v281;
create policy escudo_descartes_insert on public.eos_escudo_descartes_v281
  for insert to authenticated with check (usuario_id = (select auth.uid()));

drop policy if exists escudo_descartes_delete on public.eos_escudo_descartes_v281;
create policy escudo_descartes_delete on public.eos_escudo_descartes_v281
  for delete to authenticated using (usuario_id = (select auth.uid()));
