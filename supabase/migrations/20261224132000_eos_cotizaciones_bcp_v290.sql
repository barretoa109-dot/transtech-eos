-- v290: la cotización referencial diaria del Banco Central del Paraguay.
--
-- Va aparte de `eos_cotizaciones` (v239, Google): esa guarda una sola fila por
-- par y no dice de qué día es el valor, así que las dos fuentes se pisarían.
-- Acá hay una fila por día y moneda, y `fecha` es la que publica el BCP, no la
-- del momento en que se leyó: un sábado la vigente es la del viernes.
--
-- Es informativa: ningún saldo ni total se calcula con ella (ver
-- lib/finanzas/monedas.ts). La lee y la escribe solo el servidor.
--
-- ROLLBACK:
--   drop table public.eos_cotizaciones_bcp_v290;

create table if not exists public.eos_cotizaciones_bcp_v290 (
  fecha date not null,
  moneda text not null check (moneda ~ '^[A-Z]{3}$' and moneda <> 'PYG'),
  -- Cuántos guaraníes vale una unidad de la moneda.
  guaranies numeric(18,6) not null check (guaranies > 0),
  obtenida_en timestamptz not null default now(),
  primary key (fecha, moneda)
);

comment on table public.eos_cotizaciones_bcp_v290 is
  'v290: cotización referencial diaria del BCP, por fecha y moneda. Informativa: ningún cálculo la usa.';

alter table public.eos_cotizaciones_bcp_v290 enable row level security;

revoke all on table public.eos_cotizaciones_bcp_v290 from public, anon, authenticated;
grant select, insert, update on table public.eos_cotizaciones_bcp_v290 to service_role;
