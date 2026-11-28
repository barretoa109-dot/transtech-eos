-- v269: la web cobra la suscripción con Polar.
--
-- ============================================================
-- QUÉ RESUELVE
-- ============================================================
--
-- La v268 dejó lista la base para las suscripciones de tienda (App Store, con
-- RevenueCat). La web vende los mismos cuatro planes con Polar como merchant
-- of record (Lemon Squeezy no acepta tiendas nuevas y cierra el 31/03/2027).
-- Polar cobra con tarjeta, Apple Pay o Google Pay, renueva solo y avisa por
-- webhook. No hace falta que nadie apruebe nada a mano.
--
-- Todo lo de la v268 vale igual: `eos_aplicar_suscripcion_tienda_v268` activa
-- los módulos del plan con `referencia_pago = 'polar:<id de la suscripción>'`,
-- respeta lo que la persona ya tenía por otro lado y apaga solo lo suyo. Esta
-- migración solo agrega `polar` como origen y dónde se anota qué producto de
-- Polar es qué plan.
--
-- ============================================================
-- POR QUÉ EL PRODUCTO DE POLAR VA EN UNA TABLA
-- ============================================================
--
-- Polar le pone a cada producto un id propio (un UUID) cuando el dueño lo
-- crea, y el de prueba (sandbox) es distinto del de producción. No se puede
-- sembrar acá. Lo carga `scripts/polar-productos.ts`, que lee los productos de
-- Polar, verifica que el precio sea el aprobado y anota la fila.
--
-- ============================================================
-- ROLLBACK
-- ============================================================
--
--   delete from public.eos_productos_tienda where source = 'polar';
--   alter table public.eos_productos_tienda drop column if exists entorno;
--   y volver a crear los tres checks sin 'polar' (ver la v268).
--   Las suscripciones y eventos de Polar que ya existan impiden volver el
--   check: borrarlos antes, o dejar el check como está.

-- ============================================================
-- 1) `polar` como origen válido
-- ============================================================

alter table public.eos_productos_tienda
  drop constraint if exists eos_productos_tienda_source_check;
alter table public.eos_productos_tienda
  add constraint eos_productos_tienda_source_check
  check (source in ('app_store', 'play_store', 'polar'));

alter table public.subscriptions
  drop constraint if exists subscriptions_source_check;
alter table public.subscriptions
  add constraint subscriptions_source_check
  check (source in ('app_store', 'lemon_squeezy', 'play_store', 'polar'));

alter table public.subscription_events
  drop constraint if exists subscription_events_provider_check;
alter table public.subscription_events
  add constraint subscription_events_provider_check
  check (provider in ('revenuecat', 'lemon_squeezy', 'play_store', 'polar'));

-- ============================================================
-- 2) Producto de prueba o de producción
-- ============================================================
--
-- Los productos de la App Store son los mismos en sandbox y en producción, por
-- eso la v268 no lo necesitaba. Los de Polar no: el checkout tiene que elegir
-- el del entorno en el que está la clave.

alter table public.eos_productos_tienda
  add column if not exists entorno text not null default 'production';

alter table public.eos_productos_tienda
  drop constraint if exists eos_productos_tienda_entorno_check;
alter table public.eos_productos_tienda
  add constraint eos_productos_tienda_entorno_check
  check (entorno in ('production', 'sandbox'));

-- Un solo producto por plan, periodicidad y entorno en Polar: si hubiera dos,
-- el checkout no sabría cuál vender.
create unique index if not exists eos_productos_tienda_polar_unico
  on public.eos_productos_tienda (paquete, periodicidad, entorno)
  where source = 'polar';

comment on column public.eos_productos_tienda.entorno is
  'production o sandbox (v269). Importa para Polar, cuyos productos de prueba tienen otro id.';
