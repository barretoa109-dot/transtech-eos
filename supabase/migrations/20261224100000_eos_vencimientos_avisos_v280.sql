-- v280: qué vencimientos ya se avisaron, y en qué etapa.
--
-- EOS avisa lo que vence a 7 días, a 72 horas y el mismo día, en todos los
-- planes. La clave (persona, vencimiento, etapa) es la idempotencia: aunque el
-- cron corra dos veces, cada aviso sale una. La clave del vencimiento lleva su
-- fecha, así que el alquiler de febrero no queda callado por el de enero.
--
-- Hasta aplicar esta migración el aviso no sale: el código anota el error y sigue.
--
-- ROLLBACK:
--   drop table public.eos_vencimientos_avisos_v280;

create table if not exists public.eos_vencimientos_avisos_v280 (
  usuario_id uuid not null references auth.users(id) on delete cascade,
  clave text not null,
  etapa text not null check (etapa in ('7_dias', '72_horas', 'hoy')),
  enviado_en timestamptz not null default now(),
  primary key (usuario_id, clave, etapa)
);

comment on table public.eos_vencimientos_avisos_v280 is
  'v280: vencimientos ya avisados, por etapa. Lo escribe solo el cron, con el cliente de servicio.';

alter table public.eos_vencimientos_avisos_v280 enable row level security;

revoke all on table public.eos_vencimientos_avisos_v280 from public, anon, authenticated;
grant select, insert, update, delete on table public.eos_vencimientos_avisos_v280 to service_role;
