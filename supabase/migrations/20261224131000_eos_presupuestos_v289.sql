-- v289: presupuestos por mes, en Personal y en Negocio.
--
--   1. `eos_presupuestos_v289`: la cabecera. Uno por mes y por dueño.
--   2. `eos_presupuesto_partidas_v289`: cuánto se prevé en cada categoría.
--
-- Lo real no se guarda: se calcula al leer, en `lib/finanzas/presupuestosMensuales.ts`.
--
-- Quién los ve:
--   · Personal: solo su dueño.
--   · Negocio: propietario y administrador editan; contabilidad y solo lectura
--     miran; ventas, compras, depósito y caja no los ven.
--
-- Las tablas no se escriben directo: todo cambio pasa por las funciones de
-- abajo, que suben la versión y guardan el lote entero o nada.
--
-- ROLLBACK:
--   drop function public.eos_presupuesto_crear_v289(text, uuid, text, date, text, jsonb);
--   drop function public.eos_presupuesto_cambiar_v289(uuid, integer, text, jsonb);
--   drop function public.eos_presupuesto_acceso_v289(uuid);
--   drop table public.eos_presupuesto_partidas_v289;
--   drop table public.eos_presupuestos_v289;
--   drop function public.eos_presupuestos_permiso_v289(uuid);

-- Referenciar auth.users frena los ingresos mientras dura la migración (ver el
-- control 7 de scripts/migraciones-sanas.mjs).
set local lock_timeout = '5s';
set local idle_in_transaction_session_timeout = '60s';

-- Qué puede hacer con los presupuestos de esa empresa quien pregunta:
-- 'editar', 'ver' o null.
create or replace function public.eos_presupuestos_permiso_v289(p_empresa_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when m.rol in ('propietario', 'administrador') then 'editar'
    when m.rol in ('contabilidad', 'solo_lectura') then 'ver'
  end
  from public.eos_empresa_miembros m
  where m.empresa_id = p_empresa_id and m.usuario_id = (select auth.uid());
$$;

revoke all on function public.eos_presupuestos_permiso_v289(uuid) from public, anon;
grant execute on function public.eos_presupuestos_permiso_v289(uuid) to authenticated, service_role;

create table if not exists public.eos_presupuestos_v289 (
  id uuid primary key default gen_random_uuid(),
  ambito text not null check (ambito in ('personal', 'negocio')),
  -- El dueño: la persona o la empresa, nunca las dos.
  usuario_id uuid references auth.users(id) on delete cascade,
  empresa_id uuid references public.eos_empresas(id) on delete cascade,

  nombre text not null check (char_length(btrim(nombre)) between 1 and 120),
  moneda text not null check (char_length(moneda) = 3),
  tipo text not null default 'mensual' check (tipo in ('mensual', 'proyecto')),
  desde date not null,
  hasta date not null,
  estado text not null check (estado in ('borrador', 'activo', 'cerrado')),

  version integer not null default 1,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),

  constraint eos_presupuestos_v289_duenio check (
    (ambito = 'personal' and usuario_id is not null and empresa_id is null)
    or (ambito = 'negocio' and empresa_id is not null and usuario_id is null)
  ),
  constraint eos_presupuestos_v289_fechas check (hasta >= desde)
);

comment on table public.eos_presupuestos_v289 is
  'v289: presupuestos de la persona o de la empresa. Lo real se calcula al leer, no se guarda.';

create unique index if not exists eos_presupuestos_v289_mes_personal
  on public.eos_presupuestos_v289 (usuario_id, desde) where tipo = 'mensual' and usuario_id is not null;
create unique index if not exists eos_presupuestos_v289_mes_negocio
  on public.eos_presupuestos_v289 (empresa_id, desde) where tipo = 'mensual' and empresa_id is not null;

create table if not exists public.eos_presupuesto_partidas_v289 (
  id uuid primary key default gen_random_uuid(),
  presupuesto_id uuid not null references public.eos_presupuestos_v289(id) on delete cascade,
  orden integer not null default 0,
  clase text not null check (clase in ('ingreso', 'gasto')),
  nombre text not null check (char_length(btrim(nombre)) between 1 and 60),
  -- Clave de DESTINOS (lib/finanzas/destinos.ts) o propia. Sin categoría, los
  -- movimientos se reconocen por el nombre.
  categoria text check (char_length(categoria) between 1 and 40),
  cantidad numeric(14, 3) not null default 1 check (cantidad > 0),
  costo_unitario numeric(16, 2) not null check (costo_unitario >= 0),
  origen text not null default 'persona' check (origen in ('propuesto', 'persona')),
  aviso_pct integer not null default 80 check (aviso_pct between 1 and 100)
);

comment on table public.eos_presupuesto_partidas_v289 is
  'v289: lo previsto por categoría. Lo previsto es cantidad por costo_unitario, en la moneda del presupuesto.';

-- Dos partidas iguales se disputarían los mismos gastos.
create unique index if not exists eos_presupuesto_partidas_v289_nombre
  on public.eos_presupuesto_partidas_v289 (presupuesto_id, clase, lower(btrim(nombre)));
create unique index if not exists eos_presupuesto_partidas_v289_categoria
  on public.eos_presupuesto_partidas_v289 (presupuesto_id, clase, categoria) where categoria is not null;

alter table public.eos_presupuestos_v289 enable row level security;
alter table public.eos_presupuesto_partidas_v289 enable row level security;

revoke all on table public.eos_presupuestos_v289 from public, anon, authenticated;
revoke all on table public.eos_presupuesto_partidas_v289 from public, anon, authenticated;
grant select, delete on table public.eos_presupuestos_v289 to authenticated;
grant select on table public.eos_presupuesto_partidas_v289 to authenticated;
grant select, insert, update, delete on table public.eos_presupuestos_v289 to service_role;
grant select, insert, update, delete on table public.eos_presupuesto_partidas_v289 to service_role;

drop policy if exists presupuestos_select on public.eos_presupuestos_v289;
create policy presupuestos_select on public.eos_presupuestos_v289
  for select to authenticated using (
    usuario_id = (select auth.uid())
    or (ambito = 'negocio' and public.eos_presupuestos_permiso_v289(empresa_id) is not null)
  );

drop policy if exists presupuestos_delete on public.eos_presupuestos_v289;
create policy presupuestos_delete on public.eos_presupuestos_v289
  for delete to authenticated using (
    usuario_id = (select auth.uid())
    or (ambito = 'negocio' and public.eos_presupuestos_permiso_v289(empresa_id) = 'editar')
  );

-- La subconsulta pasa por la política de arriba: se ven las partidas de los
-- presupuestos que se pueden ver.
drop policy if exists presupuesto_partidas_select on public.eos_presupuesto_partidas_v289;
create policy presupuesto_partidas_select on public.eos_presupuesto_partidas_v289
  for select to authenticated using (
    exists (select 1 from public.eos_presupuestos_v289 p where p.id = presupuesto_id)
  );

-- De quién es un presupuesto y qué puede hacer con él quien pregunta. Sin
-- filas si no existe o si no lo puede ver.
create or replace function public.eos_presupuesto_acceso_v289(p_id uuid)
returns table (ambito text, permiso text)
language sql
stable
security definer
set search_path = ''
as $$
  select a.ambito, a.permiso
  from (
    select p.ambito,
      case
        when p.usuario_id = (select auth.uid()) then 'editar'
        when p.ambito = 'negocio' then public.eos_presupuestos_permiso_v289(p.empresa_id)
      end as permiso
    from public.eos_presupuestos_v289 p
    where p.id = p_id
  ) a
  where a.permiso is not null;
$$;

revoke all on function public.eos_presupuesto_acceso_v289(uuid) from public, anon;
grant execute on function public.eos_presupuesto_acceso_v289(uuid) to authenticated, service_role;

-- Un cambio: 'activar', 'sumar', 'cambiar' o 'quitar'. Devuelve la versión
-- nueva. En 'cambiar', lo que no viene en la partida queda como estaba.
create or replace function public.eos_presupuesto_cambiar_v289(
  p_id uuid,
  p_version integer,
  p_accion text,
  p_partidas jsonb default '[]'::jsonb
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_version integer;
  v_pedidas integer := jsonb_array_length(p_partidas);
  v_tocadas integer;
begin
  if not exists (
    select 1 from public.eos_presupuesto_acceso_v289(p_id) a where a.permiso = 'editar'
  ) then
    raise exception 'sin_permiso';
  end if;

  -- Frena la fila: dos lotes a la vez van uno detrás del otro, y el segundo
  -- encuentra la versión cambiada.
  update public.eos_presupuestos_v289 p
  set version = p.version + 1,
      actualizado_en = now(),
      estado = case when p_accion = 'activar' then 'activo' else p.estado end
  where p.id = p_id and p.version = p_version
  returning p.version into v_version;
  if v_version is null then
    raise exception 'version_vieja';
  end if;

  if p_accion = 'activar' then
    return v_version;

  elsif p_accion = 'sumar' then
    insert into public.eos_presupuesto_partidas_v289 (
      presupuesto_id, orden, clase, nombre, categoria, cantidad, costo_unitario, origen, aviso_pct
    )
    select p_id,
      coalesce((select max(q.orden) from public.eos_presupuesto_partidas_v289 q where q.presupuesto_id = p_id), 0)
        + x.n::integer,
      x.v->>'clase', x.v->>'nombre', x.v->>'categoria',
      coalesce((x.v->>'cantidad')::numeric, 1), (x.v->>'costo_unitario')::numeric,
      coalesce(x.v->>'origen', 'persona'), coalesce((x.v->>'aviso_pct')::integer, 80)
    from jsonb_array_elements(p_partidas) with ordinality as x(v, n);

    if (select count(*) from public.eos_presupuesto_partidas_v289 q where q.presupuesto_id = p_id) > 200 then
      raise exception 'demasiadas_partidas';
    end if;
    return v_version;

  elsif p_accion = 'cambiar' then
    update public.eos_presupuesto_partidas_v289 q
    set orden = coalesce((x.v->>'orden')::integer, q.orden),
        clase = coalesce(x.v->>'clase', q.clase),
        nombre = coalesce(x.v->>'nombre', q.nombre),
        categoria = case when x.v ? 'categoria' then x.v->>'categoria' else q.categoria end,
        cantidad = coalesce((x.v->>'cantidad')::numeric, q.cantidad),
        costo_unitario = coalesce((x.v->>'costo_unitario')::numeric, q.costo_unitario),
        aviso_pct = coalesce((x.v->>'aviso_pct')::integer, q.aviso_pct),
        origen = 'persona'
    from jsonb_array_elements(p_partidas) as x(v)
    where q.presupuesto_id = p_id and q.id = (x.v->>'id')::uuid;

  elsif p_accion = 'quitar' then
    delete from public.eos_presupuesto_partidas_v289 q
    using jsonb_array_elements(p_partidas) as x(v)
    where q.presupuesto_id = p_id and q.id = (x.v->>'id')::uuid;

  else
    raise exception 'accion_invalida';
  end if;

  get diagnostics v_tocadas = row_count;
  if v_tocadas <> v_pedidas then
    raise exception 'partida_no_encontrada';
  end if;
  return v_version;
end;
$$;

revoke all on function public.eos_presupuesto_cambiar_v289(uuid, integer, text, jsonb) from public, anon;
grant execute on function public.eos_presupuesto_cambiar_v289(uuid, integer, text, jsonb) to authenticated, service_role;

-- Un presupuesto mensual con sus partidas, todo junto o nada. Sin
-- `p_empresa_id` es de la persona que lo pide.
create or replace function public.eos_presupuesto_crear_v289(
  p_nombre text,
  p_empresa_id uuid,
  p_moneda text,
  p_mes date,
  p_estado text,
  p_partidas jsonb default '[]'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_usuario uuid := auth.uid();
  v_id uuid;
begin
  if v_usuario is null
    or (p_empresa_id is not null
        and public.eos_presupuestos_permiso_v289(p_empresa_id) is distinct from 'editar')
  then
    raise exception 'sin_permiso';
  end if;

  insert into public.eos_presupuestos_v289 (ambito, usuario_id, empresa_id, nombre, moneda, desde, hasta, estado)
  values (
    case when p_empresa_id is null then 'personal' else 'negocio' end,
    case when p_empresa_id is null then v_usuario end,
    p_empresa_id,
    p_nombre,
    p_moneda,
    date_trunc('month', p_mes)::date,
    (date_trunc('month', p_mes) + interval '1 month - 1 day')::date,
    p_estado
  )
  returning id into v_id;

  if jsonb_array_length(p_partidas) > 0 then
    perform public.eos_presupuesto_cambiar_v289(v_id, 1, 'sumar', p_partidas);
  end if;
  return v_id;
end;
$$;

revoke all on function public.eos_presupuesto_crear_v289(text, uuid, text, date, text, jsonb) from public, anon;
grant execute on function public.eos_presupuesto_crear_v289(text, uuid, text, date, text, jsonb) to authenticated, service_role;
