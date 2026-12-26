-- v291: códigos de referido de los vendedores.
--
-- Cada vendedor tiene un código ("EOS augusto"). El cliente lo escribe en la
-- pantalla de pago y desde ahí queda como cliente de ese vendedor. Cada cobro
-- acreditado de ese cliente se anota como venta del vendedor.
--
--   1. `eos_vendedores`: quién vende y con qué código.
--   2. `eos_referidos`: de qué vendedor es cada cliente. Uno solo por cliente.
--   3. `eos_ventas_referidas`: cada cobro acreditado de un cliente referido.
--
-- POR QUÉ LAS VENTAS LAS ANOTA LA BASE Y NO LAS RUTAS
--
-- Un pago se acredita por seis caminos: el panel, el agente de transferencias,
-- Bancard con tarjeta guardada, Bancard ocasional, el webhook de Polar (tarjeta
-- en la web) y el de RevenueCat (compras con Apple en la app). Todos
-- terminan escribiendo en `solicitudes_pago` o en `subscription_events`: un
-- trigger en cada una los cubre a todos sin tocar ninguna función de cobro.
--
-- Un error al anotar la venta NUNCA frena el cobro: queda como warning en el
-- log. La venta se puede rehacer; un pago que no se acredita, no.
--
-- QUÉ NO HACE
--
-- No calcula la comisión. Guarda lo que llega, la fecha y a qué pago del cliente
-- corresponde (primero, segundo...), que alcanza para cualquiera de las reglas.
--
-- La app de iPhone no pide el código: se pone en la web o con el enlace del
-- vendedor (/codigo/<codigo>), queda en la cuenta, y la compra con Apple de esa
-- cuenta se anota igual.
--
-- `cliente_id` no se llama `usuario_id` a propósito: `eos_borrar_mis_datos_v55`
-- borra toda fila con esa columna, y la venta es un registro del vendedor. Al
-- eliminar la cuenta queda en null y solo sobrevive el hash (`cliente_ref`),
-- igual que en la v182.
--
-- ROLLBACK:
--   drop trigger if exists eos_venta_referida_transferencia_v291 on public.solicitudes_pago;
--   drop trigger if exists eos_venta_referida_polar_v291 on public.subscription_events;
--   drop trigger if exists eos_venta_referida_tienda_v291 on public.subscription_events;
--   drop function if exists public.eos_venta_referida_solicitud_v291();
--   drop function if exists public.eos_venta_referida_polar_v291();
--   drop function if exists public.eos_venta_referida_tienda_v291();
--   drop function if exists public.eos_anotar_venta_referida_v291(uuid, text, text, numeric, numeric, text, text, text, timestamptz, text);
--   drop function if exists public.eos_vendedores_resumen_v291();
--   drop function if exists public.eos_crear_vendedor_v291(text, text, text);
--   drop function if exists public.eos_vincular_referido_v291(uuid, text);
--   drop table if exists public.eos_ventas_referidas, public.eos_referidos, public.eos_vendedores;
--   drop function if exists public.eos_codigo_referido_v291(text);

-- Referenciar auth.users frena los ingresos mientras dura la migración (ver el
-- control 7 de scripts/migraciones-sanas.mjs).
set local lock_timeout = '5s';
set local idle_in_transaction_session_timeout = '60s';

-- ============================================================
-- 1) El código, siempre igual
-- ============================================================
--
-- "EOS augusto", "eos-Augusto" y "augusto" son el mismo código: sin
-- mayúsculas, acentos, espacios ni el "EOS" de adelante.

create or replace function public.eos_codigo_referido_v291(p_texto text)
returns text
language sql
immutable
set search_path = ''
as $$
  select regexp_replace(
    regexp_replace(
      translate(lower(coalesce(p_texto, '')), 'áàâãäéèêëíìîïóòôõöúùûüñç', 'aaaaaeeeeiiiiooooouuuunc'),
      '[^a-z0-9]', '', 'g'
    ),
    '^eos', ''
  );
$$;

revoke all on function public.eos_codigo_referido_v291(text) from public, anon, authenticated;
grant execute on function public.eos_codigo_referido_v291(text) to service_role;

-- ============================================================
-- 2) Las tablas
-- ============================================================

create table if not exists public.eos_vendedores (
  id uuid primary key default gen_random_uuid(),
  nombre text not null check (char_length(btrim(nombre)) between 2 and 120),
  correo text not null check (correo = lower(btrim(correo)) and correo like '%_@_%'),
  -- Normalizado: es lo que se compara. Se muestra como "EOS <codigo>".
  codigo text not null unique check (codigo ~ '^[a-z0-9]{3,30}$'),
  activo boolean not null default true,
  -- Desde cuándo corren sus meses como vendedor.
  desde date not null default (now() at time zone 'America/Asuncion')::date,
  creado_en timestamptz not null default now()
);

create unique index if not exists eos_vendedores_correo_unico on public.eos_vendedores (correo);

comment on table public.eos_vendedores is
  'v291: vendedores de EOS y su código de referido. Solo service_role.';

create table if not exists public.eos_referidos (
  cliente_id uuid primary key references auth.users(id) on delete cascade,
  vendedor_id uuid not null references public.eos_vendedores(id) on delete restrict,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);

create index if not exists eos_referidos_vendedor_idx on public.eos_referidos (vendedor_id);

comment on table public.eos_referidos is
  'v291: de qué vendedor es cada cliente. Cambia solo hasta su primer pago.';

create table if not exists public.eos_ventas_referidas (
  id uuid primary key default gen_random_uuid(),
  vendedor_id uuid not null references public.eos_vendedores(id) on delete restrict,
  cliente_id uuid references auth.users(id) on delete set null,
  cliente_ref text not null,
  proveedor text not null,
  -- El id del cobro en su origen: la solicitud de pago, la orden de Polar o la
  -- transacción de Apple.
  cobro_id text not null,
  plan text,
  periodicidad text,
  -- En la moneda del cobro. En Polar y Apple, sin el impuesto que ellos retienen,
  -- y antes de descontar lo que cobra cada uno por el servicio.
  monto numeric(16, 2) not null check (monto > 0),
  -- Lo que le llega a TransTech: `monto` menos la tarifa de Polar o de Apple.
  -- Sobre esto va la comisión (decisión del dueño, 26/12/2026). Null cuando el
  -- proveedor todavía no informó su tarifa: no se inventa.
  neto numeric(16, 2) check (neto >= 0),
  moneda text not null check (char_length(moneda) = 3),
  estado text not null default 'acreditada' check (estado in ('acreditada', 'anulada')),
  entorno text not null default 'production' check (entorno in ('production', 'sandbox')),
  pagado_en timestamptz not null,
  anulado_en timestamptz,
  creado_en timestamptz not null default now(),
  unique (proveedor, cobro_id)
);

create index if not exists eos_ventas_referidas_vendedor_idx
  on public.eos_ventas_referidas (vendedor_id, pagado_en desc);
create index if not exists eos_ventas_referidas_cliente_idx
  on public.eos_ventas_referidas (cliente_id);

comment on table public.eos_ventas_referidas is
  'v291: cada cobro acreditado de un cliente referido. Un cobro anulado o devuelto queda como anulada.';

alter table public.eos_vendedores enable row level security;
alter table public.eos_referidos enable row level security;
alter table public.eos_ventas_referidas enable row level security;

revoke all on table public.eos_vendedores, public.eos_referidos, public.eos_ventas_referidas
  from public, anon, authenticated;
grant all on table public.eos_vendedores, public.eos_referidos, public.eos_ventas_referidas
  to service_role;

-- ============================================================
-- 3) El cliente escribe un código
-- ============================================================
--
-- Devuelve `ok` o el motivo. Los rechazos no son excepciones: la pantalla los
-- muestra y el pago sigue.

create or replace function public.eos_vincular_referido_v291(p_cliente_id uuid, p_codigo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_vendedor public.eos_vendedores%rowtype;
  v_actual uuid;
  v_correo text;
begin
  select lower(u.email) into v_correo from auth.users u where u.id = p_cliente_id;
  if not found then raise exception 'EOS_REFERIDO_CLIENTE_NO_EXISTE'; end if;

  select * into v_vendedor
  from public.eos_vendedores
  where codigo = public.eos_codigo_referido_v291(p_codigo) and activo;
  if not found then return jsonb_build_object('ok', false, 'motivo', 'no_existe'); end if;

  -- Nadie cobra comisión por su propia compra.
  if v_correo = v_vendedor.correo then
    return jsonb_build_object('ok', false, 'motivo', 'propio');
  end if;

  -- Dos pestañas a la vez no pueden dejar al cliente con dos vendedores.
  perform pg_advisory_xact_lock(hashtextextended('eos_referido:' || p_cliente_id::text, 0));

  select vendedor_id into v_actual from public.eos_referidos where cliente_id = p_cliente_id;
  if v_actual = v_vendedor.id then
    return jsonb_build_object('ok', true, 'codigo', v_vendedor.codigo, 'nombre', v_vendedor.nombre);
  end if;

  -- El código es para clientes nuevos: con un pago acreditado ya no cambia.
  if exists (
    select 1 from public.solicitudes_pago s
    where s.usuario_id = p_cliente_id and s.estado = 'pagado' and s.monto > 0
  ) or exists (
    select 1 from public.subscriptions s
    where s.user_id = p_cliente_id and s.environment = 'production'
  ) then
    return jsonb_build_object('ok', false, 'motivo', 'ya_es_cliente');
  end if;

  insert into public.eos_referidos (cliente_id, vendedor_id)
  values (p_cliente_id, v_vendedor.id)
  on conflict (cliente_id) do update
    set vendedor_id = excluded.vendedor_id, actualizado_en = now();

  return jsonb_build_object('ok', true, 'codigo', v_vendedor.codigo, 'nombre', v_vendedor.nombre);
end;
$$;

revoke all on function public.eos_vincular_referido_v291(uuid, text) from public, anon, authenticated;
grant execute on function public.eos_vincular_referido_v291(uuid, text) to service_role;

-- ============================================================
-- 4) Alta de un vendedor
-- ============================================================

create or replace function public.eos_crear_vendedor_v291(p_nombre text, p_correo text, p_codigo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_codigo text := public.eos_codigo_referido_v291(p_codigo);
  v_fila public.eos_vendedores%rowtype;
begin
  if v_codigo !~ '^[a-z0-9]{3,30}$' then raise exception 'EOS_VENDEDOR_CODIGO_INVALIDO'; end if;
  if exists (select 1 from public.eos_vendedores where codigo = v_codigo) then
    raise exception 'EOS_VENDEDOR_CODIGO_REPETIDO';
  end if;
  if exists (select 1 from public.eos_vendedores where correo = lower(btrim(p_correo))) then
    raise exception 'EOS_VENDEDOR_CORREO_REPETIDO';
  end if;

  insert into public.eos_vendedores (nombre, correo, codigo)
  values (btrim(p_nombre), lower(btrim(p_correo)), v_codigo)
  returning * into v_fila;

  return to_jsonb(v_fila);
end;
$$;

revoke all on function public.eos_crear_vendedor_v291(text, text, text) from public, anon, authenticated;
grant execute on function public.eos_crear_vendedor_v291(text, text, text) to service_role;

-- ============================================================
-- 5) Anotar la venta
-- ============================================================

create or replace function public.eos_anotar_venta_referida_v291(
  p_cliente_id uuid,
  p_proveedor text,
  p_cobro_id text,
  p_monto numeric,
  p_neto numeric,
  p_moneda text,
  p_plan text,
  p_periodicidad text,
  p_pagado_en timestamptz,
  p_entorno text
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.eos_ventas_referidas (
    vendedor_id, cliente_id, cliente_ref, proveedor, cobro_id,
    plan, periodicidad, monto, neto, moneda, pagado_en, entorno
  )
  select r.vendedor_id, r.cliente_id,
    encode(sha256(convert_to(r.cliente_id::text, 'UTF8')), 'hex'),
    p_proveedor, p_cobro_id, p_plan, p_periodicidad, p_monto, p_neto, upper(p_moneda),
    coalesce(p_pagado_en, now()), p_entorno
  from public.eos_referidos r
  where r.cliente_id = p_cliente_id and p_monto > 0
  -- El mismo cobro avisado dos veces es una sola venta.
  on conflict (proveedor, cobro_id) do nothing;
$$;

revoke all on function public.eos_anotar_venta_referida_v291(uuid, text, text, numeric, numeric, text, text, text, timestamptz, text)
  from public, anon, authenticated;
grant execute on function public.eos_anotar_venta_referida_v291(uuid, text, text, numeric, numeric, text, text, text, timestamptz, text)
  to service_role;

-- Transferencia y Bancard.
create or replace function public.eos_venta_referida_solicitud_v291()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.estado = 'pagado' then
    perform public.eos_anotar_venta_referida_v291(
      new.usuario_id, lower(new.proveedor), new.id::text, new.monto, new.monto, new.moneda,
      -- El plan de verdad está en el armado (v263); `plan_codigo` es su equivalente viejo.
      coalesce(
        (select a.paquete from public.eos_planes_armados a
         where a.id::text = new.metadata ->> 'armado_id'),
        new.plan_codigo
      ),
      new.periodicidad, new.pagado_at, 'production'
    );
  elsif new.estado in ('reversado', 'reembolsado') then
    update public.eos_ventas_referidas
    set estado = 'anulada', anulado_en = now()
    where proveedor = lower(new.proveedor) and cobro_id = new.id::text and estado = 'acreditada';
  end if;
  return null;
exception when others then
  raise warning 'EOS_VENTA_REFERIDA_NO_ANOTADA solicitud=% error=%', new.id, sqlerrm;
  return null;
end;
$$;

revoke all on function public.eos_venta_referida_solicitud_v291() from public, anon, authenticated;

drop trigger if exists eos_venta_referida_transferencia_v291 on public.solicitudes_pago;
create trigger eos_venta_referida_transferencia_v291
  after insert or update of estado on public.solicitudes_pago
  for each row
  when (new.estado in ('pagado', 'reversado', 'reembolsado'))
  execute function public.eos_venta_referida_solicitud_v291();

-- Polar: el webhook guarda cada evento con la firma ya verificada.
-- `order.paid` llega con el primer cobro y con cada renovación.
create or replace function public.eos_venta_referida_polar_v291()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_orden jsonb := new.payload -> 'data';
  v_producto public.eos_productos_tienda%rowtype;
  -- Polar manda centavos.
  v_monto numeric := coalesce(
    (v_orden ->> 'net_amount')::numeric,
    (v_orden ->> 'total_amount')::numeric - coalesce((v_orden ->> 'tax_amount')::numeric, 0)
  ) / 100;
  v_neto numeric;
begin
  -- En 0, o en otra moneda, la tarifa todavía no se sabe: queda para el aviso
  -- siguiente de la misma orden.
  if (v_orden ->> 'platform_fee_amount')::numeric > 0
     and lower(coalesce(v_orden ->> 'platform_fee_currency', v_orden ->> 'currency')) = lower(v_orden ->> 'currency') then
    v_neto := greatest(v_monto - (v_orden ->> 'platform_fee_amount')::numeric / 100, 0);
  end if;

  if new.event_type = 'order.paid' then
    select * into v_producto
    from public.eos_productos_tienda
    where source = 'polar' and product_id = v_orden ->> 'product_id';

    perform public.eos_anotar_venta_referida_v291(
      new.user_id, 'polar', v_orden ->> 'id',
      v_monto, v_neto,
      v_orden ->> 'currency', v_producto.paquete, v_producto.periodicidad,
      coalesce((new.payload ->> 'timestamp')::timestamptz, new.received_at),
      coalesce(v_producto.entorno, 'production')
    );
  end if;

  if v_neto is not null then
    update public.eos_ventas_referidas
    set neto = v_neto
    where proveedor = 'polar' and cobro_id = v_orden ->> 'id' and neto is null;
  end if;

  if v_orden ->> 'status' = 'refunded' then
    update public.eos_ventas_referidas
    set estado = 'anulada', anulado_en = now()
    where proveedor = 'polar' and cobro_id = v_orden ->> 'id' and estado = 'acreditada';
  end if;
  return null;
exception when others then
  raise warning 'EOS_VENTA_REFERIDA_NO_ANOTADA evento=% error=%', new.id, sqlerrm;
  return null;
end;
$$;

revoke all on function public.eos_venta_referida_polar_v291() from public, anon, authenticated;

drop trigger if exists eos_venta_referida_polar_v291 on public.subscription_events;
create trigger eos_venta_referida_polar_v291
  after insert on public.subscription_events
  for each row
  when (new.provider = 'polar' and new.event_type in ('order.paid', 'order.refunded', 'order.updated'))
  execute function public.eos_venta_referida_polar_v291();

-- Apple (y Google Play el día que se venda ahí), por RevenueCat.
create or replace function public.eos_venta_referida_tienda_v291()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_evento jsonb := new.payload -> 'event';
  v_proveedor text := case v_evento ->> 'store'
    when 'APP_STORE' then 'app_store' when 'MAC_APP_STORE' then 'app_store' when 'PLAY_STORE' then 'play_store' end;
  v_transaccion text := v_evento ->> 'transaction_id';
  v_producto public.eos_productos_tienda%rowtype;
  v_precio numeric := (v_evento ->> 'price_in_purchased_currency')::numeric;
  v_impuesto numeric := (v_evento ->> 'tax_percentage')::numeric;
begin
  if v_proveedor is null or v_transaccion is null then return null; end if;

  if new.event_type in ('INITIAL_PURCHASE', 'RENEWAL') then
    select * into v_producto
    from public.eos_productos_tienda where product_id = v_evento ->> 'product_id';

    -- La prueba gratis llega con precio 0 y no es una venta.
    perform public.eos_anotar_venta_referida_v291(
      new.user_id, v_proveedor, v_transaccion,
      round(v_precio * (1 - coalesce(v_impuesto, 0)), 2),
      -- La fórmula de RevenueCat. Los dos porcentajes son estimados, y si falta
      -- alguno el neto queda sin saber.
      round(v_precio * (1 - v_impuesto - (v_evento ->> 'commission_percentage')::numeric), 2),
      v_evento ->> 'currency', v_producto.paquete, v_producto.periodicidad,
      to_timestamp((v_evento ->> 'purchased_at_ms')::numeric / 1000),
      case when v_evento ->> 'environment' = 'SANDBOX' then 'sandbox' else 'production' end
    );
  elsif new.event_type = 'CANCELLATION' and v_evento ->> 'cancel_reason' = 'CUSTOMER_SUPPORT' then
    -- Apple devolvió la plata. Las demás cancelaciones solo apagan la renovación.
    update public.eos_ventas_referidas
    set estado = 'anulada', anulado_en = now()
    where proveedor = v_proveedor and cobro_id = v_transaccion and estado = 'acreditada';
  elsif new.event_type = 'REFUND_REVERSED' then
    update public.eos_ventas_referidas
    set estado = 'acreditada', anulado_en = null
    where proveedor = v_proveedor and cobro_id = v_transaccion and estado = 'anulada';
  end if;
  return null;
exception when others then
  raise warning 'EOS_VENTA_REFERIDA_NO_ANOTADA evento=% error=%', new.id, sqlerrm;
  return null;
end;
$$;

revoke all on function public.eos_venta_referida_tienda_v291() from public, anon, authenticated;

drop trigger if exists eos_venta_referida_tienda_v291 on public.subscription_events;
create trigger eos_venta_referida_tienda_v291
  after insert on public.subscription_events
  for each row
  when (new.provider = 'revenuecat'
    and new.event_type in ('INITIAL_PURCHASE', 'RENEWAL', 'CANCELLATION', 'REFUND_REVERSED'))
  execute function public.eos_venta_referida_tienda_v291();

-- ============================================================
-- 6) Lo que ve el dueño
-- ============================================================
--
-- Por vendedor: clientes que pagaron, cuántos son nuevos este mes, y lo
-- que llegó este mes por moneda, sin las tarifas. El mes es el de Asunción. Sin lo de prueba.

create or replace function public.eos_vendedores_resumen_v291()
returns table (
  id uuid, nombre text, correo text, codigo text, activo boolean, desde date,
  clientes integer, clientes_nuevos_mes integer, ventas_mes integer, recibido_mes jsonb, sin_neto_mes integer
)
language sql
stable
security definer
set search_path = ''
as $$
  with mes as (
    select date_trunc('month', now() at time zone 'America/Asuncion') at time zone 'America/Asuncion' as inicio
  ),
  ventas as (
    select v.*, row_number() over (partition by v.cliente_ref order by v.pagado_en, v.creado_en) as numero
    from public.eos_ventas_referidas v
    where v.estado = 'acreditada' and v.entorno = 'production'
  )
  select e.id, e.nombre, e.correo, e.codigo, e.activo, e.desde,
    (select count(*)::int from ventas v where v.vendedor_id = e.id and v.numero = 1),
    (select count(*)::int from ventas v, mes where v.vendedor_id = e.id and v.numero = 1 and v.pagado_en >= mes.inicio),
    (select count(*)::int from ventas v, mes where v.vendedor_id = e.id and v.pagado_en >= mes.inicio),
    (select coalesce(jsonb_object_agg(x.moneda, x.total), '{}'::jsonb)
     from (select v.moneda, sum(v.neto) as total from ventas v, mes
           where v.vendedor_id = e.id and v.pagado_en >= mes.inicio and v.neto is not null group by v.moneda) x),
    (select count(*)::int from ventas v, mes where v.vendedor_id = e.id and v.pagado_en >= mes.inicio and v.neto is null)
  from public.eos_vendedores e
  order by e.activo desc, e.nombre;
$$;

revoke all on function public.eos_vendedores_resumen_v291() from public, anon, authenticated;
grant execute on function public.eos_vendedores_resumen_v291() to service_role;
