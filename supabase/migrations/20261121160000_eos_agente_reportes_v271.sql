-- v271: el agente de Reportes (paso 3 del plan de agentes, docs/agentes/).
--
-- ============================================================
-- QUÉ LEE Y QUÉ NO
-- ============================================================
--
-- `agentes.reportes_semana(p_hasta)` devuelve SOLO conteos y sumas de la
-- semana [p_hasta - 7 días, p_hasta): ningún nombre, correo, id ni monto de
-- una persona. Es lo único de los datos de EOS que el rol `agente_reportes`
-- puede leer (regla 6, mínimo dato). La ejecuta solo ese rol.
--
-- Reutiliza `eos_tablero_semanal_v213` (el tablero de los viernes) y le suma
-- lo que pidió el dueño: pruebas iniciadas, MRR, churn, cobros fallidos,
-- escalamientos y costo de los agentes.
--
-- Definiciones, para que el número diga siempre lo mismo:
--   · MRR: pagos acreditados cuyo período cubre `p_hasta`, mensualizados (el
--     anual se divide por 12). Sale de `solicitudes_pago` porque es lo único
--     con historia: el estado de un plan solo dice cómo está HOY.
--   · Churn: cuentas que al empezar la semana tenían un pago cubriéndolas y al
--     terminarla no.
--   · Cobros fallidos: solicitudes que la semana terminó en `rechazado` o
--     `vencido` (transferencia que nunca llegó, tarjeta rechazada).
--   · Activación: de las cuentas nuevas con al menos 24 h, cuántas llegaron
--     a su primer valor (primera acción registrada) en sus primeras 24 h. Es
--     la misma métrica del tablero de los viernes: "primera alerta útil" no
--     existe como dato en EOS.
--   · Solo cuentas reales (`eos_analitica_usuario_v172.tipo = 'real'`).
--
-- ============================================================
-- MANDARLE AL DUEÑO
-- ============================================================
--
-- `autorizar_envio` es para mensajes a una persona y cuenta su tope semanal.
-- El reporte no es para una persona: es para el dueño. `autorizar_envio_al_dueno`
-- lo anota en `agent_messages` sin usuario y fuera del tope, mira el
-- interruptor y la versión igual que la otra, y no deja mandar dos veces la
-- misma plantilla (así un cron repetido el mismo lunes no duplica el correo).
-- Solo la pueden usar Reportes y, cuando exista, Contenido.
--
-- ============================================================
-- ROLLBACK
-- ============================================================
--
--   select cron.unschedule('eos-agentes-reportes-v271');
--   drop function agentes.reportes_semana(timestamptz), agentes.autorizar_envio_al_dueno(uuid, text, text);
--   delete from agentes.agent_messages where al_dueno;
--   alter table agentes.agent_messages drop constraint agent_messages_persona_o_dueno,
--     drop column al_dueno, alter column usuario_id set not null;

-- ============================================================
-- 1) Mensajes al dueño
-- ============================================================

alter table agentes.agent_messages add column al_dueno boolean not null default false;
alter table agentes.agent_messages alter column usuario_id drop not null;
alter table agentes.agent_messages
  add constraint agent_messages_persona_o_dueno check (
    (usuario_id is not null and not al_dueno) or (usuario_id is null and al_dueno and not cuenta_tope)
  );

create function agentes.autorizar_envio_al_dueno(p_run_id uuid, p_canal text, p_plantilla text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_agente text := agentes.exigir_agente();
  v_run agentes.agent_runs%rowtype;
  v_config agentes.agent_config%rowtype;
  v_id uuid;
begin
  if v_agente not in ('reportes', 'contenido') then
    raise exception 'EOS_AGENTE_NO_LE_ESCRIBE_AL_DUENO' using errcode = '42501';
  end if;

  select * into v_run from agentes.agent_runs where id = p_run_id;
  if not found or v_run.agente <> v_agente then
    raise exception 'EOS_AGENTE_RUN_AJENO' using errcode = '42501';
  end if;
  if v_run.terminado_en is not null then
    raise exception 'EOS_AGENTE_RUN_TERMINADO';
  end if;

  -- Dos corridas a la vez no mandan las dos.
  perform pg_advisory_xact_lock(hashtextextended('agentes:dueno:' || v_agente || ':' || p_plantilla, 0));

  select * into v_config from agentes.agent_config where agente = v_agente;

  if not v_config.activo or v_run.version is distinct from v_config.version_aprobada then
    insert into agentes.agent_messages (run_id, agente, usuario_id, al_dueno, canal, plantilla, estado, cuenta_tope)
    values (p_run_id, v_agente, null, true, p_canal, p_plantilla, 'bloqueado_apagado', false);
    return null;
  end if;

  if exists (
    select 1 from agentes.agent_messages m
    where m.agente = v_agente and m.al_dueno and m.plantilla = p_plantilla
      and m.estado in ('autorizado', 'enviado', 'entregado')
  ) then
    return null;
  end if;

  insert into agentes.agent_messages (run_id, agente, usuario_id, al_dueno, canal, plantilla, estado, cuenta_tope)
  values (p_run_id, v_agente, null, true, p_canal, p_plantilla, 'autorizado', false)
  returning id into v_id;
  return v_id;
end;
$$;

revoke all on function agentes.autorizar_envio_al_dueno(uuid, text, text) from public;
grant execute on function agentes.autorizar_envio_al_dueno(uuid, text, text) to agente_reportes, agente_contenido;

-- `autorizar_envio` sigue exigiendo una persona: su chequeo de `p_usuario_id
-- is null` ya existe (v267). El check de arriba impide además anotar un
-- mensaje al dueño que cuente para un tope.

-- ============================================================
-- 2) La semana, en números
-- ============================================================

create function agentes.reportes_semana(p_hasta timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_desde timestamptz := p_hasta - interval '7 days';
  v_tablero jsonb;
  v_extra jsonb;
begin
  if agentes.exigir_agente() <> 'reportes' then
    raise exception 'EOS_AGENTE_SOLO_REPORTES' using errcode = '42501';
  end if;

  v_tablero := public.eos_tablero_semanal_v213(p_hasta);

  with
    reales as (
      select usuario_id from public.eos_analitica_usuario_v172 where tipo = 'real'
    ),
    pagos as (
      select s.usuario_id,
             s.pagado_at as desde,
             s.pagado_at + case when s.periodicidad = 'anual' then interval '1 year' else interval '1 month' end as hasta,
             case when s.periodicidad = 'anual' then s.monto / 12.0 else s.monto end as mensual
      from public.solicitudes_pago s
      where s.estado = 'pagado'
        and s.pagado_at is not null
        and coalesce(s.moneda, 'PYG') = 'PYG'
        and s.usuario_id in (select usuario_id from reales)
    ),
    cubiertas_al_inicio as (
      select distinct usuario_id from pagos where desde <= v_desde and hasta > v_desde
    ),
    cubiertas_al_final as (
      select distinct usuario_id from pagos where desde <= p_hasta and hasta > p_hasta
    )
  select jsonb_build_object(
    'pruebas_iniciadas', (
      select count(distinct m.usuario_id)
      from public.eos_usuario_modulos m
      where m.origen = 'prueba'
        and m.inicio >= v_desde and m.inicio < p_hasta
        and m.usuario_id in (select usuario_id from reales)
    ),
    'mrr_pyg', (
      select coalesce(round(sum(mensual)), 0) from pagos where desde <= p_hasta and hasta > p_hasta
    ),
    'pagando_al_inicio', (select count(*) from cubiertas_al_inicio),
    'churn', (
      select count(*) from cubiertas_al_inicio i
      where not exists (select 1 from cubiertas_al_final f where f.usuario_id = i.usuario_id)
    ),
    'cobros_fallidos', (
      select count(*) from public.solicitudes_pago s
      where s.estado in ('rechazado', 'vencido')
        and s.updated_at >= v_desde and s.updated_at < p_hasta
        and s.usuario_id in (select usuario_id from reales)
    ),
    'reembolsos', (
      select count(*) from public.solicitudes_pago s
      where s.estado in ('reembolsado', 'reversado')
        and s.updated_at >= v_desde and s.updated_at < p_hasta
        and s.usuario_id in (select usuario_id from reales)
    ),
    'escalamientos_abiertos', (select count(*) from agentes.escalations e where e.estado = 'abierto'),
    'escalamientos_urgentes', (
      select count(*) from agentes.escalations e where e.estado = 'abierto' and e.prioridad = 'urgente'
    ),
    'escalamientos_nuevos', (
      select count(*) from agentes.escalations e where e.creado_en >= v_desde and e.creado_en < p_hasta
    ),
    'costo_agentes_usd', (
      select coalesce(sum(r.costo_usd), 0) from agentes.agent_runs r
      where r.creado_en >= v_desde and r.creado_en < p_hasta
    ),
    'mensajes_agentes', (
      select count(*) from agentes.agent_messages m
      where m.estado in ('enviado', 'entregado') and not m.al_dueno and m.agente <> 'sistema'
        and m.creado_en >= v_desde and m.creado_en < p_hasta
    ),
    'mensajes_sistema', (
      select count(*) from agentes.agent_messages m
      where m.estado in ('enviado', 'entregado') and m.agente = 'sistema'
        and m.creado_en >= v_desde and m.creado_en < p_hasta
    ),
    'frenados_por_tope', (
      select count(*) from agentes.agent_messages m
      where m.estado = 'bloqueado_tope'
        and m.creado_en >= v_desde and m.creado_en < p_hasta
    )
  ) into v_extra;

  return v_tablero || v_extra;
end;
$$;

revoke all on function agentes.reportes_semana(timestamptz) from public;
grant execute on function agentes.reportes_semana(timestamptz) to agente_reportes;

-- ============================================================
-- 3) El lunes a las 08:00 de Asunción (11:00 UTC)
-- ============================================================

do $$
declare
  v_existente bigint;
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    select jobid into v_existente from cron.job where jobname = 'eos-agentes-reportes-v271' limit 1;
    if v_existente is not null then
      perform cron.unschedule(v_existente);
    end if;
    perform cron.schedule(
      'eos-agentes-reportes-v271',
      '0 11 * * 1',
      'select public.eos_llamar_cron_v262(''/api/cron/agentes-reportes'');'
    );
  end if;
end;
$$;
