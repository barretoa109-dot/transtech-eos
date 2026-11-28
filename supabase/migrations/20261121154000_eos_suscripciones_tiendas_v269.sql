<<<<<<<< HEAD:supabase/migrations/20261121152500_eos_suscripciones_tiendas_v268b.sql
-- v268b: suscripciones de las tiendas (App Store hoy, Google Play después).
--
-- Archivo renumerado el 28/11: la v268 de `main` (agentes) tomó la misma versión
-- 20261121152000. Las funciones conservan el sufijo _v268 porque la rama de
-- Polar (v269) las llama por ese nombre.
========
-- v269: suscripciones de las tiendas (App Store hoy, Google Play después).
>>>>>>>> origin/main:supabase/migrations/20261121154000_eos_suscripciones_tiendas_v269.sql
--
-- ============================================================
-- QUÉ RESUELVE
-- ============================================================
--
-- La app de iPhone va a vender los planes cerrados de la v263/v266 con la
-- compra dentro de la app de Apple, a través de RevenueCat. Apple cobra y
-- RevenueCat avisa por webhook. Esta migración es lo que el webhook escribe.
--
-- ============================================================
-- EL ACCESO SIGUE DONDE ESTABA
-- ============================================================
--
-- Quién puede usar qué lo decide `eos_tiene_modulo`, que mira
-- `eos_usuario_modulos`. Eso no cambia. Una suscripción de tienda activa los
-- módulos del plan (`eos_paquetes.modulos`) con origen `pago`, vencimiento =
-- fin del período que pagó en la tienda y `referencia_pago =
-- '<source>:<id de la suscripción>'`. Con eso el cupo de mensajes
-- (`eos_plan_efectivo_v228`), las pantallas y la web lo reconocen solos: un
-- usuario que paga en el iPhone tiene lo mismo en la web, y al revés.
--
-- `subscriptions` guarda el estado de la tienda (período, renovación
-- apagada, problema de cobro): lo que hace falta para mostrarlo y para saber
-- qué módulos son de esta suscripción. No decide el acceso por su cuenta.
--
-- No pasa por `eos_planes_armados` a propósito: esa fila la levanta la
-- renovación de la cadena de cobro propia y no tiene que volver a cobrar lo
-- que ya cobra Apple.
--
-- ============================================================
-- LAS REGLAS DE CRUCE
-- ============================================================
--
-- * Si la persona ya tiene un módulo activo por otro lado (transferencia,
--   cortesía, prueba) que dura MÁS que el período de la tienda, no se toca:
--   no se le acorta nada por pagar.
-- * Al vencer, cancelarse con reembolso o cambiar a un plan más chico, solo se
--   apagan los módulos que prendió ESTA suscripción (`referencia_pago`).
-- * El estado que llega es una foto de RevenueCat (GET /subscribers), no el
--   evento suelto. Los webhooks pueden llegar desordenados o repetidos; una
--   foto más vieja que la guardada se descarta (`estado_al_ms`).
--
-- ============================================================
-- ROLLBACK
-- ============================================================
--
--   select cron.unschedule('eos-suscripciones-n8n-v269');
--   drop function if exists public.eos_aplicar_suscripcion_tienda_v269(jsonb);
--   drop function if exists public.eos_tomar_avisos_n8n_v269(integer);
--   drop function if exists public.has_active_access(uuid);
--   drop function if exists public.eos_tengo_suscripcion_activa();
--   drop table if exists public.eos_suscripciones_n8n, public.subscription_events,
--     public.subscriptions, public.eos_productos_tienda;
--   Los módulos que activaron quedan con su vencimiento y vencen solos.

-- ============================================================
-- 1) Qué producto de tienda es qué plan
-- ============================================================
--
-- El precio NO está acá: lo fija cada tienda (App Store Connect). Esta tabla
-- dice solamente a qué plan y periodicidad corresponde cada producto. Cambiar
-- o sumar un producto es un insert, sin tocar código.

create table if not exists public.eos_productos_tienda (
  product_id text primary key,
  source text not null check (source in ('app_store', 'play_store')),
  paquete text not null references public.eos_paquetes(codigo) on delete restrict,
  periodicidad text not null check (periodicidad in ('mensual', 'anual')),
  creado_en timestamptz not null default now()
);

comment on table public.eos_productos_tienda is
  'Producto de tienda -> plan (eos_paquetes) y periodicidad (v269). Sin precio: lo fija la tienda.';

-- Formato acordado: com.transtech.eos.<paquete>.<mensual|anual>. Solo se
-- siembran los planes que existen en esta base.
insert into public.eos_productos_tienda (product_id, source, paquete, periodicidad)
select 'com.transtech.eos.' || p.codigo || '.' || t.periodicidad, 'app_store', p.codigo, t.periodicidad
from public.eos_paquetes p
cross join (values ('mensual'), ('anual')) as t(periodicidad)
where p.codigo in ('finanzas_personales', 'inicial', 'emprendedor', 'full')
on conflict (product_id) do nothing;

-- ============================================================
-- 2) La suscripción y sus eventos
-- ============================================================

create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  plan text not null references public.eos_paquetes(codigo) on delete restrict,
  interval text not null check (interval in ('mensual', 'anual')),
  status text not null
    check (status in ('trialing', 'active', 'past_due', 'paused', 'canceled', 'expired')),
  -- play_store queda reservado para cuando se sume Google Play.
  source text not null check (source in ('app_store', 'lemon_squeezy', 'play_store')),
  product_id text,
  trial_ends_at timestamptz,
  current_period_ends_at timestamptz,
  cancel_at_period_end boolean not null default false,
  -- RevenueCat: app_user_id. La tienda: original_transaction_id.
  external_customer_id text,
  external_subscription_id text not null,
  environment text not null default 'production' check (environment in ('production', 'sandbox')),
  -- Momento de la foto que dejó este estado. Una más vieja no lo pisa.
  estado_al_ms bigint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (source, external_subscription_id)
);

create index if not exists subscriptions_user_id_idx on public.subscriptions (user_id);

comment on table public.subscriptions is
  'Estado de cada suscripción de tienda (v269). El acceso lo decide eos_tiene_modulo; esto lo alimenta.';

create table if not exists public.subscription_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider in ('revenuecat', 'lemon_squeezy', 'play_store')),
  event_type text not null,
  external_event_id text not null,
  user_id uuid,
  payload jsonb not null,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  error text,
  unique (provider, external_event_id)
);

create index if not exists subscription_events_pendientes_idx
  on public.subscription_events (received_at) where processed_at is null;

comment on table public.subscription_events is
  'Cada webhook de tienda tal cual llegó (v269). El id externo único hace idempotente el proceso.';

-- ============================================================
-- 3) Lo que se le avisa a n8n
-- ============================================================
--
-- Se escribe en la MISMA transacción que el estado: si la suscripción cambió,
-- el aviso existe. El envío es aparte (en el momento y, si n8n no contesta,
-- el reloj de pg_cron reintenta), así un n8n caído no hace fallar el webhook.

create table if not exists public.eos_suscripciones_n8n (
  id uuid primary key default gen_random_uuid(),
  -- '<provider>:<id del evento>:<tipo>': el mismo evento reprocesado no se avisa dos veces.
  clave text not null unique,
  payload jsonb not null,
  intentos integer not null default 0,
  proximo_intento timestamptz not null default now(),
  enviado_en timestamptz,
  ultimo_error text,
  creado_en timestamptz not null default now()
);

create index if not exists eos_suscripciones_n8n_pendientes_idx
  on public.eos_suscripciones_n8n (proximo_intento) where enviado_en is null;

-- ============================================================
-- 4) Permisos: el usuario lee lo suyo y nadie del lado cliente escribe
-- ============================================================

alter table public.eos_productos_tienda enable row level security;
alter table public.subscriptions enable row level security;
alter table public.subscription_events enable row level security;
alter table public.eos_suscripciones_n8n enable row level security;

revoke all on table public.eos_productos_tienda from public, anon, authenticated;
revoke all on table public.subscriptions from public, anon, authenticated;
revoke all on table public.subscription_events from public, anon, authenticated;
revoke all on table public.eos_suscripciones_n8n from public, anon, authenticated;

grant select on table public.subscriptions to authenticated;
grant all on table public.eos_productos_tienda, public.subscriptions,
  public.subscription_events, public.eos_suscripciones_n8n to service_role;

drop policy if exists subscriptions_leer_la_propia on public.subscriptions;
create policy subscriptions_leer_la_propia on public.subscriptions
  for select to authenticated
  using (user_id = auth.uid());

-- ============================================================
-- 5) ¿Tiene acceso?
-- ============================================================
--
-- La definición del encargo: en prueba o activa, o cancelada con el período
-- todavía vigente. Un período ya vencido no cuenta aunque el estado no se haya
-- actualizado (el webhook de vencimiento puede llegar una hora tarde).

create or replace function public.has_active_access(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.subscriptions s
    where s.user_id = p_user_id
      and s.status in ('trialing', 'active', 'canceled')
      and (
        (s.status in ('trialing', 'active')
          and (s.current_period_ends_at is null or s.current_period_ends_at > now()))
        or (s.status = 'canceled' and s.current_period_ends_at > now())
      )
  );
$$;

comment on function public.has_active_access(uuid) is
  'Suscripción de tienda vigente (v269). Solo service_role: el que llama elige de quién pregunta.';

revoke execute on function public.has_active_access(uuid) from public, anon, authenticated;
grant execute on function public.has_active_access(uuid) to service_role;

-- La variante del usuario: pregunta solo por sí mismo.
create or replace function public.eos_tengo_suscripcion_activa()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.has_active_access(auth.uid());
$$;

revoke execute on function public.eos_tengo_suscripcion_activa() from public, anon;
grant execute on function public.eos_tengo_suscripcion_activa() to authenticated, service_role;

-- ============================================================
-- 6) Aplicar una foto de la tienda
-- ============================================================
--
-- La llama el webhook con el estado ya normalizado (`lib/suscripciones/`).
-- Devuelve qué hizo, para el log.

create or replace function public.eos_aplicar_suscripcion_tienda_v269(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := nullif(p->>'user_id', '')::uuid;
  v_source text := p->>'source';
  v_sub_id text := nullif(btrim(coalesce(p->>'external_subscription_id', '')), '');
  v_product text := p->>'product_id';
  v_status text := p->>'status';
  v_fin timestamptz := nullif(p->>'current_period_ends_at', '')::timestamptz;
  v_al_ms bigint := coalesce(nullif(p->>'estado_al_ms', '')::bigint, 0);
  v_producto public.eos_productos_tienda%rowtype;
  v_modulos text[];
  v_ref text;
  v_previa public.subscriptions%rowtype;
  v_tiene_acceso boolean;
  v_codigo text;
  v_existente public.eos_usuario_modulos%rowtype;
  v_activados text[] := '{}';
  v_respetados text[] := '{}';
  v_apagados integer := 0;
begin
  if v_user is null or v_sub_id is null or v_source is null then
    raise exception 'EOS_SUSCRIPCION_DATOS_INCOMPLETOS';
  end if;

  if not exists (select 1 from auth.users u where u.id = v_user) then
    raise exception 'EOS_SUSCRIPCION_USUARIO_NO_EXISTE';
  end if;

  select * into v_producto from public.eos_productos_tienda where product_id = v_product;
  if not found then
    raise exception 'EOS_PRODUCTO_TIENDA_DESCONOCIDO: %', coalesce(v_product, '(vacío)');
  end if;

  select modulos into v_modulos from public.eos_paquetes where codigo = v_producto.paquete;
  v_ref := v_source || ':' || v_sub_id;

  select * into v_previa
  from public.subscriptions
  where source = v_source and external_subscription_id = v_sub_id
  for update;

  -- Una foto más vieja que la guardada no la pisa.
  if found and v_previa.estado_al_ms > v_al_ms then
    return jsonb_build_object('ok', true, 'aplicado', false, 'motivo', 'foto_vieja');
  end if;

  insert into public.subscriptions (
    user_id, plan, interval, status, source, product_id, trial_ends_at,
    current_period_ends_at, cancel_at_period_end, external_customer_id,
    external_subscription_id, environment, estado_al_ms
  ) values (
    v_user, v_producto.paquete, v_producto.periodicidad, v_status, v_source, v_product,
    nullif(p->>'trial_ends_at', '')::timestamptz, v_fin,
    coalesce((p->>'cancel_at_period_end')::boolean, false),
    p->>'external_customer_id', v_sub_id,
    coalesce(nullif(p->>'environment', ''), 'production'), v_al_ms
  )
  on conflict (source, external_subscription_id) do update set
    user_id = excluded.user_id,
    plan = excluded.plan,
    interval = excluded.interval,
    status = excluded.status,
    product_id = excluded.product_id,
    trial_ends_at = excluded.trial_ends_at,
    current_period_ends_at = excluded.current_period_ends_at,
    cancel_at_period_end = excluded.cancel_at_period_end,
    external_customer_id = excluded.external_customer_id,
    environment = excluded.environment,
    estado_al_ms = excluded.estado_al_ms,
    updated_at = now();

  -- Una suscripción que pasó a otra cuenta (TRANSFER de RevenueCat): lo que
  -- prendió en la cuenta anterior se apaga allá.
  if v_previa.id is not null and v_previa.user_id is distinct from v_user then
    update public.eos_usuario_modulos
    set estado = 'vencido', vencimiento = least(coalesce(vencimiento, now()), now()), actualizado_en = now()
    where usuario_id = v_previa.user_id and referencia_pago = v_ref and estado = 'activo';
  end if;

  -- past_due con período vigente es el período de gracia de la tienda: la
  -- tienda todavía da acceso, EOS también.
  v_tiene_acceso := v_fin is not null and v_fin > now()
    and v_status in ('trialing', 'active', 'past_due', 'canceled');

  if v_tiene_acceso then
    foreach v_codigo in array coalesce(v_modulos, '{}') loop
      if not exists (select 1 from public.eos_modulos m where m.codigo = v_codigo and m.activo) then
        continue;
      end if;

      select * into v_existente
      from public.eos_usuario_modulos
      where usuario_id = v_user and modulo_codigo = v_codigo
      for update;

      -- Lo que ya tiene por otro lado y le dura más, no se toca.
      if found
         and v_existente.estado = 'activo'
         and coalesce(v_existente.referencia_pago, '') <> v_ref
         and (v_existente.vencimiento is null or v_existente.vencimiento >= v_fin) then
        v_respetados := v_respetados || v_codigo;
        continue;
      end if;

      insert into public.eos_usuario_modulos (
        usuario_id, modulo_codigo, estado, inicio, vencimiento, origen, referencia_pago
      ) values (
        v_user, v_codigo, 'activo', now(), v_fin, 'pago', v_ref
      )
      on conflict (usuario_id, modulo_codigo) do update set
        estado = 'activo',
        vencimiento = excluded.vencimiento,
        origen = 'pago',
        referencia_pago = excluded.referencia_pago,
        actualizado_en = now();

      v_activados := v_activados || v_codigo;
    end loop;

    -- Pasó a un plan más chico: lo que ya no trae y había prendido esta
    -- suscripción se apaga.
    update public.eos_usuario_modulos
    set estado = 'vencido', vencimiento = now(), actualizado_en = now()
    where usuario_id = v_user
      and referencia_pago = v_ref
      and estado = 'activo'
      and not (modulo_codigo = any(coalesce(v_modulos, '{}')));
    get diagnostics v_apagados = row_count;
  else
    update public.eos_usuario_modulos
    set estado = 'vencido', vencimiento = least(coalesce(vencimiento, now()), now()), actualizado_en = now()
    where usuario_id = v_user and referencia_pago = v_ref and estado = 'activo';
    get diagnostics v_apagados = row_count;
  end if;

  -- Los avisos: [{ "clave": "...", "payload": {...} }, ...]
  if jsonb_typeof(p->'avisos_n8n') = 'array' then
    insert into public.eos_suscripciones_n8n (clave, payload)
    select a->>'clave', a->'payload'
    from jsonb_array_elements(p->'avisos_n8n') as a
    where nullif(a->>'clave', '') is not null and jsonb_typeof(a->'payload') = 'object'
    on conflict (clave) do nothing;
  end if;

  return jsonb_build_object(
    'ok', true,
    'aplicado', true,
    'plan', v_producto.paquete,
    'status', v_status,
    'acceso', v_tiene_acceso,
    'activados', to_jsonb(v_activados),
    'respetados', to_jsonb(v_respetados),
    'apagados', v_apagados
  );
end;
$$;

comment on function public.eos_aplicar_suscripcion_tienda_v269(jsonb) is
  'Aplica el estado de una suscripción de tienda y sus módulos (v269). Solo service_role.';

revoke execute on function public.eos_aplicar_suscripcion_tienda_v269(jsonb) from public, anon, authenticated;
grant execute on function public.eos_aplicar_suscripcion_tienda_v269(jsonb) to service_role;

-- ============================================================
-- 7) Tomar avisos pendientes para mandar a n8n
-- ============================================================
--
-- `skip locked` y un plazo de 5 minutos: dos corridas a la vez no mandan el
-- mismo aviso, y uno que se tomó y no se pudo marcar vuelve solo.

create or replace function public.eos_tomar_avisos_n8n_v269(p_limite integer default 20)
returns setof public.eos_suscripciones_n8n
language plpgsql
security definer
set search_path = ''
as $$
begin
  return query
  update public.eos_suscripciones_n8n a
  set proximo_intento = now() + interval '5 minutes',
      intentos = a.intentos + 1
  where a.id in (
    select x.id
    from public.eos_suscripciones_n8n x
    where x.enviado_en is null
      and x.proximo_intento <= now()
      and x.intentos < 12
    order by x.creado_en
    limit greatest(1, least(coalesce(p_limite, 20), 100))
    for update skip locked
  )
  returning a.*;
end;
$$;

revoke execute on function public.eos_tomar_avisos_n8n_v269(integer) from public, anon, authenticated;
grant execute on function public.eos_tomar_avisos_n8n_v269(integer) to service_role;

-- ============================================================
-- 8) El reloj de los reintentos
-- ============================================================
--
-- Mismo mecanismo que la v262. Si pg_cron o la función de la v262 no están
-- (una base de prueba), no se programa nada.

do $$
declare
  v_existente bigint;
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron')
     or to_regprocedure('public.eos_llamar_cron_v262(text)') is null then
    raise notice 'v269: sin pg_cron o sin eos_llamar_cron_v262, no se programa el reintento a n8n.';
    return;
  end if;

  execute 'select jobid from cron.job where jobname = $1 limit 1'
    into v_existente using 'eos-suscripciones-n8n-v269';
  if v_existente is not null then
    execute 'select cron.unschedule($1)' using v_existente;
  end if;

  execute 'select cron.schedule($1, $2, $3)'
    using 'eos-suscripciones-n8n-v269', '*/5 * * * *',
          'select public.eos_llamar_cron_v262(''/api/cron/suscripciones-n8n'');';
end;
$$;
