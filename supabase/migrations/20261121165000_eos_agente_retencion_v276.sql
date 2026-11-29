-- v276: el agente de Retención (paso 7 del plan de agentes, docs/agentes/).
-- Queda APAGADO: el plan lo deja así hasta tener 2-3 meses de datos de uso.
--
-- ============================================================
-- QUÉ HACE ESTA VERSIÓN
-- ============================================================
--
-- Una sola cosa, la que se puede hacer bien con lo que hay: cuando alguien
-- que usaba EOS deja de usarlo dos semanas, un correo con lo que EOS ya tiene
-- de su cuenta (contadores) y una cosa concreta que puede pedirle ahora. Si no
-- hay nada concreto que decir (usó poco), no se manda nada.
--
-- Lo que el plan pedía y todavía NO existe en EOS, así que no se construye:
--   · pedido de baja con pausa de 1 a 3 meses: no hay pedido de baja ni pausa
--     en el sistema (y aplicar una pausa es cambiar el plan: regla 1);
--   · invitación a referir: no hay programa de referidos;
--   · resumen mensual de valor: ya lo hacen el informe de impacto y el
--     resumen semanal.
--
-- ============================================================
-- QUÉ LEE (regla 6)
-- ============================================================
--
-- `agentes.retencion_pendientes()` devuelve, por cuenta: id, nombre de pila,
-- correo, días sin uso y CUÁNTOS registros de cada tipo hizo en el mes antes
-- de dejar de usar EOS ({"REGISTRAR_VENTA": 12, ...}). Ni montos ni el
-- contenido de nada. A Claude (Haiku 5.5) van solo esos contadores.
--
-- Quién:
--   · cuenta real, creada hace más de 30 días;
--   · 5 o más registros en los 30 días antes de su último registro;
--   · su último registro fue hace 14 a 21 días;
--   · no se dio de baja de los correos;
--   · no recibió este correo en los últimos 60 días.
--
-- ============================================================
-- ROLLBACK
-- ============================================================
--
--   select cron.unschedule('eos-agentes-retencion-v276');
--   drop function agentes.retencion_pendientes(timestamptz);

create function agentes.retencion_pendientes(p_ahora timestamptz default now())
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_resultado jsonb;
begin
  if agentes.exigir_agente() <> 'retencion' then
    raise exception 'EOS_AGENTE_SIN_PERMISO' using errcode = '42501';
  end if;

  with cuentas as (
    select a.usuario_id
    from public.eos_analitica_usuario_v172 a
    where a.tipo = 'real' and a.registro < p_ahora - interval '30 days'
  ),
  registros as (
    select c.usuario_id, c.accion, c.completed_at
    from public.eos_action_commands c
    join cuentas k on k.usuario_id = c.usuario_id
    where c.estado = 'completada'
      and c.completed_at is not null
      and c.completed_at <= p_ahora
      and c.accion not in ('GUARDAR_MEMORIA', 'RESPONDER')
      and c.accion !~ '^(ANULAR|ACTUALIZAR|ELIMINAR|BORRAR)_'
  ),
  ultimo as (
    select r.usuario_id, max(r.completed_at) as ultimo
    from registros r
    group by r.usuario_id
  ),
  quietos as (
    select u.usuario_id, u.ultimo
    from ultimo u
    where u.ultimo between p_ahora - interval '21 days' and p_ahora - interval '14 days'
  ),
  conteos as (
    select q.usuario_id, q.ultimo, r.accion, count(*) as n
    from quietos q
    join registros r on r.usuario_id = q.usuario_id
      and r.completed_at > q.ultimo - interval '30 days'
      and r.completed_at <= q.ultimo
    group by q.usuario_id, q.ultimo, r.accion
  ),
  por_cuenta as (
    select c.usuario_id, c.ultimo, jsonb_object_agg(c.accion, c.n) as conteos, sum(c.n) as total
    from conteos c
    group by c.usuario_id, c.ultimo
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'usuario_id', p.usuario_id,
    'nombre', nullif(split_part(btrim(coalesce(u.nombre, '')), ' ', 1), ''),
    'email', u.email,
    'dias_sin_uso', floor(extract(epoch from (p_ahora - p.ultimo)) / 86400)::integer,
    'conteos', p.conteos
  ) order by p.ultimo), '[]'::jsonb)
  into v_resultado
  from por_cuenta p
  join public.usuarios u on u.id = p.usuario_id
  where p.total >= 5
    and nullif(btrim(u.email), '') is not null
    and not exists (
      select 1 from public.eos_followup_preferences f
      where f.usuario_id = p.usuario_id and f.correos_motivacionales = false
    )
    and not exists (
      select 1 from agentes.agent_messages m
      where m.agente = 'retencion'
        and m.usuario_id = p.usuario_id
        and m.plantilla like 'retencion/uso_en_baja@%'
        and m.estado in ('autorizado', 'enviado', 'entregado')
        and m.creado_en > p_ahora - interval '60 days'
    );

  return v_resultado;
end;
$$;

revoke all on function agentes.retencion_pendientes(timestamptz) from public;
grant execute on function agentes.retencion_pendientes(timestamptz) to agente_retencion;

-- Los miércoles a las 11:00 de Asunción (14:00 UTC).
do $$
declare
  v_existente bigint;
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    select jobid into v_existente from cron.job where jobname = 'eos-agentes-retencion-v276' limit 1;
    if v_existente is not null then
      perform cron.unschedule(v_existente);
    end if;
    perform cron.schedule(
      'eos-agentes-retencion-v276',
      '0 14 * * 3',
      'select public.eos_llamar_cron_v262(''/api/cron/agentes-retencion'');'
    );
  end if;
end;
$$;
