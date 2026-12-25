-- v287: ofertas de préstamo guardadas y topes de tasa del BCP.
--
--   1. `eos_prestamo_ofertas_v287`: lo que la persona copió de cada oferta. El
--      resultado (cuotas, costo total) no se guarda: lo calcula siempre
--      `lib/finanzas/prestamos.ts`. EOS no manda nada a ningún banco.
--   2. `eos_tasas_tope_v287`: el tope de tasa que publica el BCP cada mes. Lo
--      carga el dueño; nadie más lo escribe. Nace vacía, y sin dato no hay aviso.
--
-- Quién ve las ofertas:
--   · Personal: solo su dueño.
--   · Negocio: propietario y administrador editan, contabilidad mira y el resto
--     del equipo no las ve. La regla vive acá, no en la pantalla.
--
-- ROLLBACK:
--   drop table public.eos_prestamo_ofertas_v287;
--   drop table public.eos_tasas_tope_v287;
--   drop function public.eos_prestamos_permiso_v287(uuid);
--   drop function public.eos_prestamo_oferta_version_v287();

-- Referenciar auth.users frena los ingresos mientras dura la migración (ver el
-- control 7 de scripts/migraciones-sanas.mjs).
set local lock_timeout = '5s';
set local idle_in_transaction_session_timeout = '60s';

-- Qué puede hacer con los préstamos de esa empresa quien pregunta:
-- 'editar', 'ver' o null.
create or replace function public.eos_prestamos_permiso_v287(p_empresa_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when m.rol in ('propietario', 'administrador') then 'editar'
    when m.rol = 'contabilidad' then 'ver'
  end
  from public.eos_empresa_miembros m
  where m.empresa_id = p_empresa_id and m.usuario_id = (select auth.uid());
$$;

revoke all on function public.eos_prestamos_permiso_v287(uuid) from public, anon;
grant execute on function public.eos_prestamos_permiso_v287(uuid) to authenticated, service_role;

create table if not exists public.eos_prestamo_ofertas_v287 (
  id uuid primary key default gen_random_uuid(),
  ambito text not null check (ambito in ('personal', 'negocio')),
  -- El dueño: la persona o la empresa, nunca las dos.
  usuario_id uuid references auth.users(id) on delete cascade,
  empresa_id uuid references public.eos_empresas(id) on delete cascade,
  -- Quién la cargó. Si se va del equipo, la oferta sigue siendo del negocio.
  creado_por uuid default auth.uid() references auth.users(id) on delete set null,

  entidad text not null check (char_length(btrim(entidad)) between 1 and 120),
  moneda text not null check (char_length(moneda) = 3),
  capital numeric(16, 2) not null check (capital > 0),
  tasa_valor numeric(9, 4) not null check (tasa_valor between 0 and 500),
  tasa_tipo text not null check (tasa_tipo in ('TNA', 'TEA')),
  plazo_meses integer not null check (plazo_meses between 1 and 360),
  sistema text not null check (sistema in ('frances', 'aleman')),
  cargos jsonb not null default '[]'::jsonb
    check (jsonb_typeof(cargos) = 'array' and pg_column_size(cargos) <= 8192),
  iva_interes_pct numeric(5, 2) check (iva_interes_pct between 0 and 100),
  primera_cuota date not null,

  version integer not null default 1,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),

  constraint eos_prestamo_ofertas_v287_duenio check (
    (ambito = 'personal' and usuario_id is not null and empresa_id is null)
    or (ambito = 'negocio' and empresa_id is not null and usuario_id is null)
  )
);

comment on table public.eos_prestamo_ofertas_v287 is
  'v287: ofertas de préstamo que cargó la persona. El resultado se recalcula, no se guarda.';

create index if not exists eos_prestamo_ofertas_v287_usuario_idx
  on public.eos_prestamo_ofertas_v287 (usuario_id) where usuario_id is not null;
create index if not exists eos_prestamo_ofertas_v287_empresa_idx
  on public.eos_prestamo_ofertas_v287 (empresa_id) where empresa_id is not null;

-- La versión la sube la base: dos ediciones a la vez no se pisan sin aviso.
create or replace function public.eos_prestamo_oferta_version_v287()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.version := old.version + 1;
  new.actualizado_en := now();
  return new;
end;
$$;

revoke all on function public.eos_prestamo_oferta_version_v287() from public, anon, authenticated;

drop trigger if exists eos_prestamo_oferta_version on public.eos_prestamo_ofertas_v287;
create trigger eos_prestamo_oferta_version
  before update on public.eos_prestamo_ofertas_v287
  for each row execute function public.eos_prestamo_oferta_version_v287();

alter table public.eos_prestamo_ofertas_v287 enable row level security;

revoke all on table public.eos_prestamo_ofertas_v287 from public, anon, authenticated;
grant select, delete on table public.eos_prestamo_ofertas_v287 to authenticated;
grant insert (
  ambito, usuario_id, empresa_id, entidad, moneda, capital, tasa_valor, tasa_tipo,
  plazo_meses, sistema, cargos, iva_interes_pct, primera_cuota
) on table public.eos_prestamo_ofertas_v287 to authenticated;
-- Sin dueño ni ámbito: una oferta no se puede pasar a otra persona ni empresa.
grant update (
  entidad, moneda, capital, tasa_valor, tasa_tipo,
  plazo_meses, sistema, cargos, iva_interes_pct, primera_cuota
) on table public.eos_prestamo_ofertas_v287 to authenticated;
grant select, insert, update, delete on table public.eos_prestamo_ofertas_v287 to service_role;

drop policy if exists prestamo_ofertas_select on public.eos_prestamo_ofertas_v287;
create policy prestamo_ofertas_select on public.eos_prestamo_ofertas_v287
  for select to authenticated using (
    usuario_id = (select auth.uid())
    or (ambito = 'negocio' and public.eos_prestamos_permiso_v287(empresa_id) is not null)
  );

drop policy if exists prestamo_ofertas_insert on public.eos_prestamo_ofertas_v287;
create policy prestamo_ofertas_insert on public.eos_prestamo_ofertas_v287
  for insert to authenticated with check (
    usuario_id = (select auth.uid())
    or (ambito = 'negocio' and public.eos_prestamos_permiso_v287(empresa_id) = 'editar')
  );

drop policy if exists prestamo_ofertas_update on public.eos_prestamo_ofertas_v287;
create policy prestamo_ofertas_update on public.eos_prestamo_ofertas_v287
  for update to authenticated using (
    usuario_id = (select auth.uid())
    or (ambito = 'negocio' and public.eos_prestamos_permiso_v287(empresa_id) = 'editar')
  );

drop policy if exists prestamo_ofertas_delete on public.eos_prestamo_ofertas_v287;
create policy prestamo_ofertas_delete on public.eos_prestamo_ofertas_v287
  for delete to authenticated using (
    usuario_id = (select auth.uid())
    or (ambito = 'negocio' and public.eos_prestamos_permiso_v287(empresa_id) = 'editar')
  );

create table if not exists public.eos_tasas_tope_v287 (
  -- Primer día del mes para el que vale.
  mes date not null check (extract(day from mes) = 1),
  moneda text not null check (char_length(moneda) = 3),
  plazo_desde integer not null default 1 check (plazo_desde >= 1),
  plazo_hasta integer not null default 360,
  -- En %, efectiva anual.
  tope_anual numeric(7, 2) not null check (tope_anual > 0),
  fuente text not null check (char_length(btrim(fuente)) between 3 and 500),
  creado_en timestamptz not null default now(),
  primary key (mes, moneda, plazo_desde),
  check (plazo_hasta >= plazo_desde)
);

comment on table public.eos_tasas_tope_v287 is
  'v287: tope de tasa efectiva anual que publica el BCP, por mes, moneda y plazo. Lo carga el dueño.';

alter table public.eos_tasas_tope_v287 enable row level security;

revoke all on table public.eos_tasas_tope_v287 from public, anon, authenticated;
grant select on table public.eos_tasas_tope_v287 to authenticated;
grant select, insert, update, delete on table public.eos_tasas_tope_v287 to service_role;

drop policy if exists tasas_tope_select on public.eos_tasas_tope_v287;
create policy tasas_tope_select on public.eos_tasas_tope_v287
  for select to authenticated using (true);
