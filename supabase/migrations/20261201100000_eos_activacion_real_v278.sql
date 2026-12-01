-- v278: "Activación real", la única métrica de la etapa 1 del plan de 90 días.
--
-- Definición (dueño, 2026-12-01): el porcentaje de cuentas registradas que
-- vuelven al menos 3 días distintos en su primera semana.
--
-- Qué cuenta como "día": un día calendario de Paraguay en el que la persona
-- le escribió a EOS (`mensajes.rol = 'usuario'`, web o WhatsApp), dentro de los
-- 7 días corridos desde que se registró (el día del registro cuenta).
--
-- Límite conocido: quien entra y mira el panel sin escribir no suma. Es la
-- misma señal que usa `activado_v0` (`dias_activos`), así que las dos métricas
-- se pueden comparar; si hace falta medir "abrió la app", eso pide un evento
-- nuevo, no cambiar esta vista.
--
-- Solo cuentas reales (`eos_cuentas_v172.tipo = 'real'`). Y solo se cuenta el
-- porcentaje de las cuentas cuya semana YA TERMINÓ: una cuenta de ayer no
-- puede haber vuelto 3 días todavía, y meterla en el denominador deprimiría el
-- número sin que nada esté mal.
--
-- Solo service_role (mismo criterio que el resto de las vistas de analítica).
--
-- ROLLBACK:
--   drop view public.eos_activacion_real_semanal_v278;
--   drop view public.eos_activacion_real_v278;

create or replace view public.eos_activacion_real_v278 as
with dias as (
  select
    c.usuario_id,
    coalesce(u.created_at, a.created_at) as registro,
    m.created_at
  from public.eos_cuentas_v172 c
  left join public.usuarios u on u.id = c.usuario_id
  left join auth.users a on a.id = c.usuario_id
  left join public.mensajes m
    on m.usuario_id = c.usuario_id
   and m.rol = 'usuario'
   and m.created_at >= coalesce(u.created_at, a.created_at)
   and m.created_at <  coalesce(u.created_at, a.created_at) + interval '7 days'
  where c.tipo = 'real'
    and coalesce(u.created_at, a.created_at) is not null
)
select
  usuario_id,
  registro,
  registro + interval '7 days' as semana_cierra,
  (registro + interval '7 days') <= now() as semana_cerrada,
  count(distinct (created_at at time zone 'America/Asuncion')::date) as dias_activos_semana1,
  count(distinct (created_at at time zone 'America/Asuncion')::date) >= 3 as activacion_real
from dias
group by usuario_id, registro;

-- Por semana de registro: cuántas cuentas, y qué porcentaje activó. Una
-- semana con `cuentas_semana_cerrada = 0` devuelve `pct_activacion_real` null:
-- "todavía no se sabe", no cero.
create or replace view public.eos_activacion_real_semanal_v278 as
select
  date_trunc('week', registro at time zone 'America/Asuncion')::date as semana_de_registro,
  count(*) as cuentas,
  count(*) filter (where semana_cerrada) as cuentas_semana_cerrada,
  count(*) filter (where semana_cerrada and activacion_real) as activaron,
  round(
    100.0 * count(*) filter (where semana_cerrada and activacion_real)
    / nullif(count(*) filter (where semana_cerrada), 0),
    1
  ) as pct_activacion_real
from public.eos_activacion_real_v278
group by 1
order by 1 desc;

revoke all on table public.eos_activacion_real_v278 from public, anon, authenticated;
revoke all on table public.eos_activacion_real_semanal_v278 from public, anon, authenticated;
grant select on table public.eos_activacion_real_v278 to service_role;
grant select on table public.eos_activacion_real_semanal_v278 to service_role;
