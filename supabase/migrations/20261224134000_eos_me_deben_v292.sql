-- v292: lo que le deben a la persona en Personal (le prestó a un amigo, a un hermano).
--
-- Lo que deben los clientes del negocio sigue en la cartera del ERP.
--
-- La plata prestada no cuenta como disponible hasta que vuelve: estas tablas no
-- entran en el Saldo Libre. Al cobrar, si la persona quiere, se anota el ingreso
-- en la misma transacción que el pago.
--
-- ROLLBACK:
--   drop function public.eos_me_deben_cobrar_v292(uuid, uuid, numeric, date, boolean);
--   drop function public.eos_me_deben_deshacer_v292(uuid);
--   drop table public.eos_me_deben_pagos_v292;
--   drop table public.eos_me_deben_v292;
--   drop function public.eos_me_deben_control_v292();

-- Referenciar auth.users frena los ingresos mientras dura la migración (ver el
-- control 7 de scripts/migraciones-sanas.mjs).
set local lock_timeout = '5s';
set local idle_in_transaction_session_timeout = '60s';

create table if not exists public.eos_me_deben_v292 (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  nombre text not null check (char_length(btrim(nombre)) between 1 and 80),
  telefono text check (char_length(telefono) <= 30),
  moneda text not null default 'PYG' check (char_length(moneda) = 3),
  monto numeric(16, 2) not null check (monto > 0),
  fecha date not null,
  vence_el date,
  nota text check (char_length(nota) <= 300),
  -- La última vez que la persona marcó que le escribió. EOS no manda nada.
  recordado_en timestamptz,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  check (vence_el is null or vence_el >= fecha)
);

create index if not exists eos_me_deben_v292_usuario_idx on public.eos_me_deben_v292 (usuario_id);

comment on table public.eos_me_deben_v292 is
  'v292: a quién le prestó la persona. No cuenta como disponible hasta que se cobra.';

create table if not exists public.eos_me_deben_pagos_v292 (
  id uuid primary key,
  deuda_id uuid not null references public.eos_me_deben_v292(id) on delete cascade,
  usuario_id uuid not null references auth.users(id) on delete cascade,
  monto numeric(16, 2) not null check (monto > 0),
  fecha date not null,
  -- El ingreso que se anotó con este pago, si la persona quiso.
  movimiento_id uuid references public.eos_movimientos_financieros(id) on delete set null,
  creado_en timestamptz not null default now()
);

create index if not exists eos_me_deben_pagos_v292_deuda_idx on public.eos_me_deben_pagos_v292 (deuda_id);
create index if not exists eos_me_deben_pagos_v292_usuario_idx on public.eos_me_deben_pagos_v292 (usuario_id);
create index if not exists eos_me_deben_pagos_v292_movimiento_idx on public.eos_me_deben_pagos_v292 (movimiento_id);

comment on table public.eos_me_deben_pagos_v292 is
  'v292: lo que ya devolvieron. Se escribe solo con las funciones de la v292, que controlan el saldo.';

-- Corregir el monto no puede dejar cobrado más de lo que se debe, y una moneda
-- distinta cambiaría el valor de lo ya cobrado.
create or replace function public.eos_me_deben_control_v292()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cobrado numeric;
begin
  select coalesce(sum(p.monto), 0) into v_cobrado
  from public.eos_me_deben_pagos_v292 p where p.deuda_id = new.id;

  if new.monto < v_cobrado or (v_cobrado > 0 and new.moneda <> old.moneda) then
    raise exception 'EOS_ME_DEBEN_YA_COBRADO';
  end if;
  new.actualizado_en := now();
  return new;
end;
$$;

revoke execute on function public.eos_me_deben_control_v292() from public, anon, authenticated;

drop trigger if exists eos_me_deben_control on public.eos_me_deben_v292;
create trigger eos_me_deben_control
  before update on public.eos_me_deben_v292
  for each row execute function public.eos_me_deben_control_v292();

-- Un pago, entero o en parte. `p_pago_id` lo elige quien llama: repetir el
-- mismo pedido devuelve el pago que ya estaba en vez de cobrar dos veces.
create or replace function public.eos_me_deben_cobrar_v292(
  p_pago_id uuid,
  p_deuda_id uuid,
  p_monto numeric,
  p_fecha date,
  p_anotar_ingreso boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_usuario uuid := auth.uid();
  v_deuda public.eos_me_deben_v292;
  v_cobrado numeric;
  v_movimiento uuid;
begin
  -- El candado hace esperar a otro pago de la misma deuda.
  select * into v_deuda from public.eos_me_deben_v292 d
  where d.id = p_deuda_id and d.usuario_id = v_usuario
  for update;
  if not found then raise exception 'EOS_ME_DEBEN_NO_EXISTE'; end if;

  select coalesce(sum(p.monto), 0) into v_cobrado
  from public.eos_me_deben_pagos_v292 p where p.deuda_id = v_deuda.id;

  if exists (
    select 1 from public.eos_me_deben_pagos_v292 p
    where p.id = p_pago_id and p.deuda_id = v_deuda.id
  ) then
    return jsonb_build_object('pago_id', p_pago_id, 'saldo', v_deuda.monto - v_cobrado, 'repetido', true);
  end if;

  if p_monto is null or p_monto <= 0 then raise exception 'EOS_ME_DEBEN_MONTO_INVALIDO'; end if;
  if p_monto > v_deuda.monto - v_cobrado then raise exception 'EOS_ME_DEBEN_EXCEDE_SALDO'; end if;

  if p_anotar_ingreso then
    insert into public.eos_movimientos_financieros
      (usuario_id, tipo, monto, moneda, descripcion, categoria, fecha, origen, ambito, metadata)
    values
      (v_usuario, 'ingreso', p_monto, v_deuda.moneda, 'Devolución de ' || btrim(v_deuda.nombre),
       'Préstamo devuelto', p_fecha, 'manual', 'personal', jsonb_build_object('me_deben', v_deuda.id))
    returning id into v_movimiento;
  end if;

  insert into public.eos_me_deben_pagos_v292 (id, deuda_id, usuario_id, monto, fecha, movimiento_id)
  values (p_pago_id, v_deuda.id, v_usuario, p_monto, p_fecha, v_movimiento);

  return jsonb_build_object(
    'pago_id', p_pago_id, 'saldo', v_deuda.monto - v_cobrado - p_monto, 'movimiento_id', v_movimiento, 'repetido', false
  );
end;
$$;

-- Un pago mal cargado: se borra con el ingreso que se anotó con él.
create or replace function public.eos_me_deben_deshacer_v292(p_pago_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pago public.eos_me_deben_pagos_v292;
begin
  delete from public.eos_me_deben_pagos_v292 p
  where p.id = p_pago_id and p.usuario_id = auth.uid()
  returning * into v_pago;
  if not found then raise exception 'EOS_ME_DEBEN_NO_EXISTE'; end if;

  delete from public.eos_movimientos_financieros m
  where m.id = v_pago.movimiento_id and m.usuario_id = v_pago.usuario_id;

  return jsonb_build_object('pago_id', v_pago.id, 'deuda_id', v_pago.deuda_id);
end;
$$;

revoke execute on function public.eos_me_deben_cobrar_v292(uuid, uuid, numeric, date, boolean) from public, anon;
grant execute on function public.eos_me_deben_cobrar_v292(uuid, uuid, numeric, date, boolean) to authenticated;
revoke execute on function public.eos_me_deben_deshacer_v292(uuid) from public, anon;
grant execute on function public.eos_me_deben_deshacer_v292(uuid) to authenticated;

alter table public.eos_me_deben_v292 enable row level security;
alter table public.eos_me_deben_pagos_v292 enable row level security;

revoke all on table public.eos_me_deben_v292 from public, anon, authenticated;
revoke all on table public.eos_me_deben_pagos_v292 from public, anon, authenticated;
grant select, delete on table public.eos_me_deben_v292 to authenticated;
grant insert (nombre, telefono, moneda, monto, fecha, vence_el, nota) on table public.eos_me_deben_v292 to authenticated;
grant update (nombre, telefono, moneda, monto, fecha, vence_el, nota, recordado_en) on table public.eos_me_deben_v292 to authenticated;
grant select on table public.eos_me_deben_pagos_v292 to authenticated;
grant select, insert, update, delete on table public.eos_me_deben_v292 to service_role;
grant select, insert, update, delete on table public.eos_me_deben_pagos_v292 to service_role;

drop policy if exists me_deben_select on public.eos_me_deben_v292;
create policy me_deben_select on public.eos_me_deben_v292
  for select to authenticated using (usuario_id = (select auth.uid()));
drop policy if exists me_deben_insert on public.eos_me_deben_v292;
create policy me_deben_insert on public.eos_me_deben_v292
  for insert to authenticated with check (usuario_id = (select auth.uid()));
drop policy if exists me_deben_update on public.eos_me_deben_v292;
create policy me_deben_update on public.eos_me_deben_v292
  for update to authenticated using (usuario_id = (select auth.uid())) with check (usuario_id = (select auth.uid()));
drop policy if exists me_deben_delete on public.eos_me_deben_v292;
create policy me_deben_delete on public.eos_me_deben_v292
  for delete to authenticated using (usuario_id = (select auth.uid()));
drop policy if exists me_deben_pagos_select on public.eos_me_deben_pagos_v292;
create policy me_deben_pagos_select on public.eos_me_deben_pagos_v292
  for select to authenticated using (usuario_id = (select auth.uid()));
