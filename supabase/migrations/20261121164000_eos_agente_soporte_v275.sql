-- v275: el agente de Soporte (paso 6 del plan de agentes, docs/agentes/).
--
-- ============================================================
-- CÓMO ENTRA UNA CONSULTA
-- ============================================================
--
-- `/api/soporte` (el botón de ayuda de la app) sigue mandando el correo a
-- soporte@ como siempre: una persona ve todo. Además deja un evento
-- `mensaje_soporte` en `agentes.eventos` (con `eos_agentes_emitir_v267`, que
-- ya existe) con la consulta y la pantalla.
--
-- Cada 10 minutos pg_cron llama a `/api/cron/agentes-soporte`. El agente toma
-- los eventos con `agentes.soporte_tomar()`, que devuelve la consulta y, para
-- poder contestarle, el nombre de pila y el correo de quien preguntó. Nada
-- más de la cuenta.
--
-- Lo que pasa con cada consulta (lib/agentes/soporte.ts):
--   · seguridad, plata cobrada, reclamos y datos de la cuenta van directo a
--     una persona (escalamiento), sin llamar al modelo;
--   · lo demás lo mira Claude con la base de conocimiento (agentes/soporte/);
--     si la base lo cubre, la respuesta sale por correo, con copia a soporte@;
--     si no, se escala.
--   · una consulta de hace más de 2 horas no se contesta en automático (pasa
--     si el agente estuvo apagado): ya la tiene una persona en soporte@.
--
-- ============================================================
-- ROLLBACK
-- ============================================================
--
--   select cron.unschedule('eos-agentes-soporte-v275');
--   drop function agentes.soporte_tomar(integer);

create function agentes.soporte_tomar(p_limite integer default 20)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_resultado jsonb;
begin
  if agentes.exigir_agente() <> 'soporte' then
    raise exception 'EOS_AGENTE_SIN_PERMISO' using errcode = '42501';
  end if;

  -- Igual que `tomar_eventos`: un evento tomado y no cerrado en 15 minutos
  -- vuelve a estar disponible; a los 5 intentos queda afuera.
  with tomados as (
    update agentes.eventos e
    set tomado_en = now(), intentos = e.intentos + 1
    where e.id in (
      select x.id
      from agentes.eventos x
      where x.agente = 'soporte'
        and x.tipo = 'mensaje_soporte'
        and x.procesado_en is null
        and x.intentos < 5
        and (x.tomado_en is null or x.tomado_en < now() - interval '15 minutes')
      order by x.creado_en
      limit greatest(1, least(coalesce(p_limite, 20), 100))
      for update skip locked
    )
    returning e.id, e.usuario_id, e.datos, e.creado_en
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', t.id,
    'usuario_id', t.usuario_id,
    'mensaje', left(coalesce(t.datos ->> 'mensaje', ''), 4000),
    'pantalla', left(coalesce(t.datos ->> 'pantalla', ''), 60),
    'creado_en', t.creado_en,
    'nombre', nullif(split_part(btrim(coalesce(u.nombre, '')), ' ', 1), ''),
    'email', u.email
  ) order by t.creado_en), '[]'::jsonb)
  into v_resultado
  from tomados t
  left join public.usuarios u on u.id = t.usuario_id;

  return v_resultado;
end;
$$;

revoke all on function agentes.soporte_tomar(integer) from public;
grant execute on function agentes.soporte_tomar(integer) to agente_soporte;

-- Cada 10 minutos.
do $$
declare
  v_existente bigint;
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    select jobid into v_existente from cron.job where jobname = 'eos-agentes-soporte-v275' limit 1;
    if v_existente is not null then
      perform cron.unschedule(v_existente);
    end if;
    perform cron.schedule(
      'eos-agentes-soporte-v275',
      '*/10 * * * *',
      'select public.eos_llamar_cron_v262(''/api/cron/agentes-soporte'');'
    );
  end if;
end;
$$;
