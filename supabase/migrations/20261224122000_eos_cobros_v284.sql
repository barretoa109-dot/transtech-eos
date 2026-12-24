-- v284: cobrar mejor lo que ya se vendió.
--
--   1. A quién se le recordó una deuda y cuándo, para no escribirle dos veces
--      seguidas. EOS no manda nada: la persona lo manda desde su WhatsApp y
--      después marca que lo hizo.
--   2. Qué comprobante de transferencia respalda cada cobro, para que el mismo
--      comprobante no se cargue dos veces.
--
-- Solo el servidor las toca, siempre filtrando por la empresa.
--
-- ROLLBACK:
--   drop table public.eos_erp_recordatorios_v284;
--   drop table public.eos_erp_comprobantes_v284;

-- Referenciar auth.users frena los ingresos mientras dura la migración: si no
-- consigue el lugar en 5 s, falla y se repite; si se corta la conexión, la base
-- la cierra al minuto (ver el control 7 de scripts/migraciones-sanas.mjs).
set local lock_timeout = '5s';
set local idle_in_transaction_session_timeout = '60s';

create table if not exists public.eos_erp_recordatorios_v284 (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.eos_empresas(id) on delete cascade,
  contacto_id uuid not null references public.eos_crm_contactos(id) on delete cascade,
  usuario_id uuid references auth.users(id) on delete set null,
  enviado_en timestamptz not null default now()
);

comment on table public.eos_erp_recordatorios_v284 is
  'v284: recordatorios de cobro que la persona marcó como enviados. EOS no los manda.';

create index if not exists eos_erp_recordatorios_v284_idx
  on public.eos_erp_recordatorios_v284 (empresa_id, contacto_id, enviado_en desc);

create table if not exists public.eos_erp_comprobantes_v284 (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.eos_empresas(id) on delete cascade,
  usuario_id uuid references auth.users(id) on delete set null,
  numero text not null check (char_length(numero) between 4 and 60),
  venta_id uuid not null references public.eos_erp_ventas(id) on delete cascade,
  -- Vacío mientras se registra el cobro. Si el cobro se revierte, el comprobante queda libre.
  cobranza_id uuid references public.eos_erp_cuenta_movimientos_v107(id) on delete cascade,
  creado_en timestamptz not null default now(),
  unique (empresa_id, numero, venta_id)
);

comment on table public.eos_erp_comprobantes_v284 is
  'v284: número de operación del comprobante que respalda cada cobro. Impide cargar dos veces el mismo.';

create index if not exists eos_erp_comprobantes_v284_cobranza_idx
  on public.eos_erp_comprobantes_v284 (cobranza_id);

alter table public.eos_erp_recordatorios_v284 enable row level security;
alter table public.eos_erp_comprobantes_v284 enable row level security;

revoke all on table public.eos_erp_recordatorios_v284 from public, anon, authenticated;
revoke all on table public.eos_erp_comprobantes_v284 from public, anon, authenticated;
grant select, insert, update, delete on table public.eos_erp_recordatorios_v284 to service_role;
grant select, insert, update, delete on table public.eos_erp_comprobantes_v284 to service_role;
