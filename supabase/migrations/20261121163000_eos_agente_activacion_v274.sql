-- v274: el agente de Activación (paso 5 del plan de agentes, docs/agentes/).
--
-- ============================================================
-- LO QUE YA EXISTÍA Y LO QUE AGREGA
-- ============================================================
--
-- La primera semana ya tiene sus correos (`lib/email/primeros-dias.ts`, v216):
-- día 1 qué pedirle a EOS, día 3 si no anotó nada, día 7 lo que hizo. Desde la
-- v268 pasan por el mismo tope que los agentes. El fin de la prueba de un mes
-- lo avisa otro correo (v272, PR #389). Activación no los duplica: suma las
-- dos cosas que faltaban.
--
--   primer_registro  El día que la cuenta hace su primer registro real (una
--                    venta, un gasto, un producto...), un correo que lo
--                    confirma y le dice el siguiente paso útil. Es el "primer
--                    valor": "primera alerta útil" no existe como dato en EOS.
--   sin_registro     Si a las 72 horas de crear la cuenta no registró nada, se
--                    le escala al dueño (normal) para que la contacte una
--                    persona. A la cuenta no se le manda nada más por esto.
--
-- ============================================================
-- QUÉ LEE (regla 6)
-- ============================================================
--
-- `agentes.activacion_pendientes()` devuelve:
--   primeros:     id, nombre de pila, correo, el verbo de su primer registro
--                 (REGISTRAR_VENTA...) y si tiene WhatsApp conectado.
--   sin_registro: id, horas desde el alta y si tiene WhatsApp conectado.
-- Ni montos, ni el contenido de lo que anotó. No usa modelo.
--
-- Qué cuenta como registro: una acción completada que deja algo anotado. No
-- cuentan guardar una memoria, una respuesta, ni anular, actualizar o borrar
-- (lo mismo que mira el tablero de activación).
--
-- Solo cuentas reales, solo sus primeras dos semanas. Quien se dio de baja de
-- los correos motivacionales (la misma familia que los de la primera semana)
-- no recibe el de primer registro.
--
-- ============================================================
-- ROLLBACK
-- ============================================================
--
--   select cron.unschedule('eos-agentes-activacion-v274');
--   drop function agentes.activacion_pendientes(timestamptz);

create function agentes.activacion_pendientes(p_ahora timestamptz default now())
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_primeros jsonb;
  v_sin_registro jsonb;
begin
  if agentes.exigir_agente() <> 'activacion' then
    raise exception 'EOS_AGENTE_SIN_PERMISO' using errcode = '42501';
  end if;

  with nuevas as (
    select a.usuario_id, a.registro
    from public.eos_analitica_usuario_v172 a
    where a.tipo = 'real'
      and a.registro > p_ahora - interval '14 days'
      and a.registro <= p_ahora
  ),
  registros as (
    select c.usuario_id, c.accion, c.completed_at
    from public.eos_action_commands c
    join nuevas n on n.usuario_id = c.usuario_id
    where c.estado = 'completada'
      and c.completed_at is not null
      and c.completed_at <= p_ahora
      and c.accion not in ('GUARDAR_MEMORIA', 'RESPONDER')
      and c.accion !~ '^(ANULAR|ACTUALIZAR|ELIMINAR|BORRAR)_'
  ),
  primera as (
    select distinct on (r.usuario_id) r.usuario_id, r.accion, r.completed_at
    from registros r
    order by r.usuario_id, r.completed_at
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'usuario_id', p.usuario_id,
    'nombre', nullif(split_part(btrim(coalesce(u.nombre, '')), ' ', 1), ''),
    'email', u.email,
    'accion', p.accion,
    'whatsapp', exists (
      select 1 from public.eos_whatsapp_vinculos_v162 w
      where w.usuario_id = p.usuario_id and w.verificado_at is not null
    )
  ) order by p.completed_at), '[]'::jsonb)
  into v_primeros
  from primera p
  join public.usuarios u on u.id = p.usuario_id
  where p.completed_at > p_ahora - interval '3 days'
    and nullif(btrim(u.email), '') is not null
    and not exists (
      select 1 from public.eos_followup_preferences f
      where f.usuario_id = p.usuario_id and f.correos_motivacionales = false
    )
    and not exists (
      select 1 from agentes.agent_messages m
      where m.agente = 'activacion'
        and m.usuario_id = p.usuario_id
        and m.plantilla like 'activacion/primer_registro@%'
        and m.estado in ('autorizado', 'enviado', 'entregado')
    );

  with nuevas as (
    select a.usuario_id, a.registro
    from public.eos_analitica_usuario_v172 a
    where a.tipo = 'real'
      and a.registro > p_ahora - interval '120 hours'
      and a.registro <= p_ahora - interval '72 hours'
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'usuario_id', n.usuario_id,
    'horas', floor(extract(epoch from (p_ahora - n.registro)) / 3600)::integer,
    'whatsapp', exists (
      select 1 from public.eos_whatsapp_vinculos_v162 w
      where w.usuario_id = n.usuario_id and w.verificado_at is not null
    )
  ) order by n.registro), '[]'::jsonb)
  into v_sin_registro
  from nuevas n
  where not exists (
    select 1 from public.eos_action_commands c
    where c.usuario_id = n.usuario_id
      and c.estado = 'completada'
      and c.accion not in ('GUARDAR_MEMORIA', 'RESPONDER')
      and c.accion !~ '^(ANULAR|ACTUALIZAR|ELIMINAR|BORRAR)_'
  );

  return jsonb_build_object('primeros', v_primeros, 'sin_registro', v_sin_registro);
end;
$$;

revoke all on function agentes.activacion_pendientes(timestamptz) from public;
grant execute on function agentes.activacion_pendientes(timestamptz) to agente_activacion;

-- Todos los días a las 11:00 de Asunción (14:00 UTC): después de Cobranza, y
-- lejos del push de la mañana.
do $$
declare
  v_existente bigint;
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    select jobid into v_existente from cron.job where jobname = 'eos-agentes-activacion-v274' limit 1;
    if v_existente is not null then
      perform cron.unschedule(v_existente);
    end if;
    perform cron.schedule(
      'eos-agentes-activacion-v274',
      '0 14 * * *',
      'select public.eos_llamar_cron_v262(''/api/cron/agentes-activacion'');'
    );
  end if;
end;
$$;
