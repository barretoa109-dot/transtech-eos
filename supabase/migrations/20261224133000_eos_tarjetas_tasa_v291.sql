-- v291: la tasa anual de cada tarjeta, para decir cuánto se ahorra al salir de deudas.
--
-- La escribe la persona, copiada de su resumen. Vacía quiere decir "no la sé":
-- EOS no la supone. Solo agrega una columna que nace vacía.
--
-- ROLLBACK:
--   alter table public.eos_finanzas_tarjetas drop column tasa_anual;

set local lock_timeout = '5s';

alter table public.eos_finanzas_tarjetas
  add column if not exists tasa_anual numeric(7,2)
  constraint eos_tarjetas_tasa_razonable check (tasa_anual is null or tasa_anual between 0 and 500);

comment on column public.eos_finanzas_tarjetas.tasa_anual is
  'v291: interés anual en %, el que declaró la persona. Null = no lo sabe; nunca se supone.';

comment on table public.eos_finanzas_tarjetas is
  'Tarjetas de crédito con su ciclo: línea, utilización, cierre, vencimiento y resumen. La tasa es la que declaró la persona (v291); EOS no la deduce.';
