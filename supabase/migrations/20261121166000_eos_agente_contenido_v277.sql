-- v277: el agente de Contenido (paso 8 del plan de agentes, docs/agentes/).
-- Queda APAGADO: el plan lo deja así hasta después del lanzamiento.
--
-- ============================================================
-- QUÉ HACE
-- ============================================================
--
-- Una vez por semana toma un tema del banco (`agentes/contenido/temas.ts`) y
-- le pide a Claude Opus 5.5, por Batches (mitad de precio, sin apuro), tres
-- borradores: un post, un guion corto y un artículo. Cuando el lote termina,
-- los guarda acá y se los manda al dueño por correo. NADA se publica: un
-- borrador queda en `borrador` hasta que el dueño lo use.
--
-- No lee ningún dato de ninguna persona: solo el banco de temas.
--
-- El cron corre todos los días a las 09:00 de Asunción: si la semana todavía
-- no tiene lote, lo crea; si el lote está andando, se fija si terminó.
--
-- ============================================================
-- ROLLBACK
-- ============================================================
--
--   select cron.unschedule('eos-agentes-contenido-v277');
--   drop function agentes.contenido_lote(date), agentes.contenido_registrar_lote(date, text, text),
--     agentes.contenido_guardar(date, jsonb), agentes.contenido_fallo(date, text);
--   drop table agentes.contenido_borradores, agentes.contenido_lotes;

create table agentes.contenido_lotes (
  semana date primary key,
  tema text not null,
  batch_id text not null,
  estado text not null default 'enviado' check (estado in ('enviado', 'listo', 'fallado')),
  error text,
  creado_en timestamptz not null default now(),
  terminado_en timestamptz
);

create table agentes.contenido_borradores (
  id uuid primary key default gen_random_uuid(),
  semana date not null references agentes.contenido_lotes (semana),
  tema text not null,
  formato text not null check (formato in ('post', 'guion', 'articulo')),
  texto text not null check (length(texto) between 1 and 20000),
  -- true si el texto dijo algo de la lista prohibida: el dueño lo revisa con más cuidado.
  revisar boolean not null default false,
  estado text not null default 'borrador' check (estado in ('borrador', 'aprobado', 'descartado')),
  creado_en timestamptz not null default now(),
  unique (semana, formato)
);

revoke all on agentes.contenido_lotes, agentes.contenido_borradores from public;
grant select on agentes.contenido_lotes, agentes.contenido_borradores to service_role;

create function agentes.contenido_lote(p_semana date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if agentes.exigir_agente() <> 'contenido' then
    raise exception 'EOS_AGENTE_SIN_PERMISO' using errcode = '42501';
  end if;
  return (
    select jsonb_build_object('semana', l.semana, 'tema', l.tema, 'batch_id', l.batch_id, 'estado', l.estado)
    from agentes.contenido_lotes l
    where l.semana = p_semana
  );
end;
$$;

create function agentes.contenido_registrar_lote(p_semana date, p_tema text, p_batch_id text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_filas integer;
begin
  if agentes.exigir_agente() <> 'contenido' then
    raise exception 'EOS_AGENTE_SIN_PERMISO' using errcode = '42501';
  end if;
  insert into agentes.contenido_lotes (semana, tema, batch_id)
  values (p_semana, p_tema, p_batch_id)
  on conflict (semana) do nothing;
  get diagnostics v_filas = row_count;
  return v_filas = 1;
end;
$$;

-- p_borradores: [{"formato": "post", "texto": "...", "revisar": false}, ...]
create function agentes.contenido_guardar(p_semana date, p_borradores jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_lote agentes.contenido_lotes%rowtype;
  v_filas integer;
begin
  if agentes.exigir_agente() <> 'contenido' then
    raise exception 'EOS_AGENTE_SIN_PERMISO' using errcode = '42501';
  end if;

  select * into v_lote from agentes.contenido_lotes where semana = p_semana for update;
  if not found or v_lote.estado <> 'enviado' then
    return 0;
  end if;

  insert into agentes.contenido_borradores (semana, tema, formato, texto, revisar)
  select p_semana, v_lote.tema, b ->> 'formato', b ->> 'texto', coalesce((b ->> 'revisar')::boolean, false)
  from jsonb_array_elements(coalesce(p_borradores, '[]'::jsonb)) b
  on conflict (semana, formato) do nothing;
  get diagnostics v_filas = row_count;

  update agentes.contenido_lotes set estado = 'listo', terminado_en = now() where semana = p_semana;
  return v_filas;
end;
$$;

create function agentes.contenido_fallo(p_semana date, p_error text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if agentes.exigir_agente() <> 'contenido' then
    raise exception 'EOS_AGENTE_SIN_PERMISO' using errcode = '42501';
  end if;
  update agentes.contenido_lotes
  set estado = 'fallado', error = left(p_error, 1000), terminado_en = now()
  where semana = p_semana and estado = 'enviado';
end;
$$;

revoke all on function agentes.contenido_lote(date) from public;
revoke all on function agentes.contenido_registrar_lote(date, text, text) from public;
revoke all on function agentes.contenido_guardar(date, jsonb) from public;
revoke all on function agentes.contenido_fallo(date, text) from public;
grant execute on function
  agentes.contenido_lote(date),
  agentes.contenido_registrar_lote(date, text, text),
  agentes.contenido_guardar(date, jsonb),
  agentes.contenido_fallo(date, text)
to agente_contenido;

-- Todos los días a las 09:00 de Asunción (12:00 UTC).
do $$
declare
  v_existente bigint;
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    select jobid into v_existente from cron.job where jobname = 'eos-agentes-contenido-v277' limit 1;
    if v_existente is not null then
      perform cron.unschedule(v_existente);
    end if;
    perform cron.schedule(
      'eos-agentes-contenido-v277',
      '0 12 * * *',
      'select public.eos_llamar_cron_v262(''/api/cron/agentes-contenido'');'
    );
  end if;
end;
$$;
