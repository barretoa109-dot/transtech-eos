-- v273: el agente de Cobranza (paso 4 del plan de agentes, docs/agentes/).
--
-- (v272 la usa la rama feat/aviso-fin-prueba: correos de fin de la prueba.)
--
-- ============================================================
-- LO QUE EL PEDIDO SUPONÍA Y LO QUE HAY
-- ============================================================
--
-- El pedido describía cobros con tarjeta que fallan y una pausa al día 10. En
-- EOS no pasa así: el acceso lo decide `eos_tiene_modulo`, que compara el
-- vencimiento de cada módulo con `now()`. El día que vence un plan pago sin
-- pago nuevo, las funciones de ese plan dejan de estar disponibles en el
-- momento, y no se borra nada (verificado en producción el 29/11/2026). No hay
-- un período de gracia, y darlo sería cambiar el sistema de cobro, que ningún
-- agente puede hacer (regla 1).
--
-- Por eso los pasos dicen lo que de verdad pasa, sin urgencia falsa (regla 4):
--
--   aviso  vence en 0 a 3 días y no se renueva solo: cuándo vence y cómo renovar
--   dia0   venció hace 0 a 2 días: esas funciones quedaron en pausa, los datos
--          están a salvo, cómo volver
--   dia3   venció hace 3 a 6 días: recordatorio con el enlace
--   dia7   venció hace 7 a 9 días: último aviso; después no se insiste
--
-- Cada paso tiene una ventana de días, no un día exacto: si un día el cron no
-- corre o la persona llegó al tope semanal, el paso sale al día siguiente.
-- Fuera de la ventana ya no sale (no se manda el "día 0" en el día 5).
--
-- ============================================================
-- A QUIÉN NO
-- ============================================================
--
--   · Cuentas que no son reales (`eos_analitica_usuario_v172.tipo <> 'real'`).
--   · Suscripciones de la App Store o Google Play: cobra la tienda, que avisa
--     sola, y la regla de la tienda no deja mandar a pagar por otro lado.
--   · Quien se renueva solo (Polar, o un plan con cobro automático vigente en
--     `eos_planes_armados`) no recibe el aviso previo ni el del día 0: si ese
--     cobro falla ya le llega el aviso de renovación (`lib/pagos/avisoRenovacion.ts`).
--     Sí recibe los de los días 3 y 7 si sigue sin acceso.
--   · Quien ya mandó un comprobante que está en revisión (`solicitudes_pago`
--     en `pendiente` o `en_revision` de los últimos 15 días): ya pagó.
--   · Quien no pierde nada: si otra fila (cortesía, otro pago) le sigue dando
--     cada módulo del plan, no hay nada que avisar.
--   · Un paso que ya salió para ese vencimiento.
--
-- El pago corta la secuencia sin que nadie lo marque: un pago acreditado crea
-- módulos con un vencimiento nuevo, el vencimiento más lejano pasa al futuro y
-- la persona deja de estar en la lista.
--
-- ============================================================
-- QUÉ LEE (regla 6)
-- ============================================================
--
-- `agentes.cobranza_pendientes()` devuelve, por persona, solo: id, nombre de
-- pila, correo (para mandarle el aviso), el paso y la fecha de vencimiento.
-- Ni montos, ni movimientos, ni el plan. El agente no usa modelo: nada de esto
-- viaja a Claude.
--
-- `agentes.cobranza_reembolsos()` devuelve los pagos que pasaron a
-- `reembolsado` o `reversado` en los últimos 2 días, para escalarlos al dueño
-- (urgente). Solo id de la persona, referencia y estado.
--
-- ============================================================
-- ROLLBACK
-- ============================================================
--
--   select cron.unschedule('eos-agentes-cobranza-v273');
--   drop function agentes.cobranza_pendientes(timestamptz), agentes.cobranza_reembolsos(timestamptz);

-- ============================================================
-- 1) A quién le toca qué paso hoy
-- ============================================================

create function agentes.cobranza_pendientes(p_ahora timestamptz default now())
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_hoy date := (p_ahora at time zone 'America/Asuncion')::date;
  v_resultado jsonb;
begin
  if agentes.exigir_agente() <> 'cobranza' then
    raise exception 'EOS_AGENTE_SIN_PERMISO' using errcode = '42501';
  end if;

  with pagos as (
    -- El vencimiento más lejano de lo que la persona pagó.
    select um.usuario_id, max(um.vencimiento) as vence
    from public.eos_usuario_modulos um
    where um.origen = 'pago' and um.vencimiento is not null
    group by um.usuario_id
  ),
  plan as (
    -- Las filas de ese vencimiento: son "el plan" que vence.
    select p.usuario_id, p.vence, um.id, um.modulo_codigo, um.referencia_pago
    from pagos p
    join public.eos_usuario_modulos um
      on um.usuario_id = p.usuario_id and um.origen = 'pago' and um.vencimiento = p.vence
  ),
  candidatos as (
    select
      pl.usuario_id,
      pl.vence,
      (pl.vence at time zone 'America/Asuncion')::date as vence_dia,
      bool_or(pl.referencia_pago ~ '^(app_store|play_store):') as tienda,
      bool_or(pl.referencia_pago like 'polar%') or exists (
        select 1 from public.eos_planes_armados a
        where a.usuario_id = pl.usuario_id and a.estado = 'vigente'
      ) as renueva_solo,
      -- ¿Pierde algo? Un módulo del plan que ninguna otra fila sigue cubriendo.
      bool_or(not exists (
        select 1 from public.eos_usuario_modulos otro
        where otro.usuario_id = pl.usuario_id
          and otro.modulo_codigo = pl.modulo_codigo
          and otro.id <> pl.id
          and otro.estado = 'activo'
          and (otro.vencimiento is null or otro.vencimiento > pl.vence)
      )) as pierde
    from plan pl
    group by pl.usuario_id, pl.vence
  ),
  con_paso as (
    select c.*,
      case
        when c.vence > p_ahora and c.vence_dia - v_hoy between 0 and 3 and not c.renueva_solo then 'aviso'
        when c.vence <= p_ahora and v_hoy - c.vence_dia between 0 and 2 and not c.renueva_solo then 'dia0'
        when c.vence <= p_ahora and v_hoy - c.vence_dia between 3 and 6 then 'dia3'
        when c.vence <= p_ahora and v_hoy - c.vence_dia between 7 and 9 then 'dia7'
      end as paso
    from candidatos c
    where not c.tienda and c.pierde
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'usuario_id', cp.usuario_id,
    'nombre', nullif(split_part(btrim(coalesce(u.nombre, '')), ' ', 1), ''),
    'email', u.email,
    'paso', cp.paso,
    'vence', cp.vence_dia
  ) order by cp.vence, cp.usuario_id), '[]'::jsonb)
  into v_resultado
  from con_paso cp
  join public.usuarios u on u.id = cp.usuario_id
  join public.eos_analitica_usuario_v172 a on a.usuario_id = cp.usuario_id and a.tipo = 'real'
  where cp.paso is not null
    and nullif(btrim(u.email), '') is not null
    and not exists (
      select 1 from public.solicitudes_pago s
      where s.usuario_id = cp.usuario_id
        and s.estado in ('pendiente', 'en_revision')
        and s.created_at > p_ahora - interval '15 days'
    )
    and not exists (
      select 1 from agentes.agent_messages m
      where m.agente = 'cobranza'
        and m.usuario_id = cp.usuario_id
        and m.plantilla like 'cobranza/' || cp.paso || ':' || cp.vence_dia::text || '@%'
        and m.estado in ('autorizado', 'enviado', 'entregado')
    );

  return v_resultado;
end;
$$;

-- Una por función: `npm run grants` busca el revoke de cada firma.
revoke all on function agentes.cobranza_pendientes(timestamptz) from public;
grant execute on function agentes.cobranza_pendientes(timestamptz) to agente_cobranza;

-- ============================================================
-- 2) Reembolsos y reversiones, para el dueño
-- ============================================================

create function agentes.cobranza_reembolsos(p_ahora timestamptz default now())
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_resultado jsonb;
begin
  if agentes.exigir_agente() <> 'cobranza' then
    raise exception 'EOS_AGENTE_SIN_PERMISO' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'usuario_id', s.usuario_id,
    'referencia', s.referencia_interna,
    'estado', s.estado
  ) order by s.updated_at), '[]'::jsonb)
  into v_resultado
  from public.solicitudes_pago s
  where s.estado in ('reembolsado', 'reversado')
    and s.updated_at > p_ahora - interval '2 days';

  return v_resultado;
end;
$$;

revoke all on function agentes.cobranza_reembolsos(timestamptz) from public;
grant execute on function agentes.cobranza_reembolsos(timestamptz) to agente_cobranza;

-- ============================================================
-- 3) Todos los días a las 10:00 de Asunción (13:00 UTC)
-- ============================================================

do $$
declare
  v_existente bigint;
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    select jobid into v_existente from cron.job where jobname = 'eos-agentes-cobranza-v273' limit 1;
    if v_existente is not null then
      perform cron.unschedule(v_existente);
    end if;
    perform cron.schedule(
      'eos-agentes-cobranza-v273',
      '0 13 * * *',
      'select public.eos_llamar_cron_v262(''/api/cron/agentes-cobranza'');'
    );
  end if;
end;
$$;
