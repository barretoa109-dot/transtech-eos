-- v282: lista de espera de EOS Pay, con contador real e invitaciones.
--
-- Es solo una lista de interesados. No guarda plata, tarjetas ni cuentas, y
-- anotarse no abre ninguna.
--
-- El lugar en la fila se calcula, no se guarda: se ordena por llegada, y cada
-- invitado que se anotó adelanta 10 puestos. Un número guardado quedaría viejo
-- con cada alta y cada baja.
--
-- Una cuenta de EOS, un lugar. Quién invitó se fija al anotarse y no cambia, y
-- nadie puede invitarse a sí mismo. Si una cuenta se borra, deja de contar.
--
-- Nadie lee ni escribe la tabla directamente: todo pasa por las funciones, que
-- toman a la persona de su sesión y no devuelven datos de los demás.
--
-- ROLLBACK:
--   drop function public.eos_pay_lista_total_v282();
--   drop function public.eos_pay_lista_salir_v282();
--   drop function public.eos_pay_lista_unirme_v282(text);
--   drop function public.eos_pay_lista_estado_v282();
--   drop table public.eos_pay_lista_v282;

create table if not exists public.eos_pay_lista_v282 (
  usuario_id uuid primary key references auth.users(id) on delete cascade,
  orden bigint generated always as identity unique,
  codigo text not null unique
    default upper(substr(md5(gen_random_uuid()::text), 1, 8))
    check (codigo ~ '^[0-9A-F]{8}$'),
  invitado_por uuid references auth.users(id) on delete set null,
  creado_en timestamptz not null default now(),
  check (invitado_por is distinct from usuario_id)
);

create index if not exists eos_pay_lista_invitado_por_idx
  on public.eos_pay_lista_v282 (invitado_por) where invitado_por is not null;

comment on table public.eos_pay_lista_v282 is
  'v282: lista de espera de EOS Pay. Solo interés: no guarda plata ni medios de pago.';

alter table public.eos_pay_lista_v282 enable row level security;
revoke all on table public.eos_pay_lista_v282 from public, anon, authenticated;
grant select, insert, update, delete on table public.eos_pay_lista_v282 to service_role;

create or replace function public.eos_pay_lista_estado_v282()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with invitados as (
    select l.invitado_por as usuario_id, count(*)::int as cantidad
    from public.eos_pay_lista_v282 l
    where l.invitado_por is not null
    group by l.invitado_por
  ),
  fila as (
    select l.usuario_id, l.codigo, coalesce(i.cantidad, 0) as invitados,
      row_number() over (order by l.orden - 10 * coalesce(i.cantidad, 0), l.orden) as posicion
    from public.eos_pay_lista_v282 l
    left join invitados i on i.usuario_id = l.usuario_id
  ),
  yo as (select * from fila where usuario_id = auth.uid())
  select jsonb_build_object(
    'total', (select count(*) from public.eos_pay_lista_v282),
    'anotado', exists (select 1 from yo),
    'posicion', (select posicion from yo),
    'codigo', (select codigo from yo),
    'invitados', coalesce((select invitados from yo), 0),
    'puestos_por_invitado', 10
  );
$$;

create or replace function public.eos_pay_lista_unirme_v282(p_codigo text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_usuario uuid := auth.uid();
  v_invitado_por uuid;
begin
  if v_usuario is null then
    raise exception 'Sin sesión' using errcode = 'insufficient_privilege';
  end if;

  -- Un código que no existe, o el propio, no impide anotarse: solo no suma.
  select l.usuario_id into v_invitado_por
  from public.eos_pay_lista_v282 l
  where l.codigo = upper(btrim(p_codigo)) and l.usuario_id <> v_usuario;

  -- Quien ya está conserva su lugar y quién lo invitó.
  insert into public.eos_pay_lista_v282 (usuario_id, invitado_por)
  values (v_usuario, v_invitado_por)
  on conflict (usuario_id) do nothing;

  return public.eos_pay_lista_estado_v282();
end;
$$;

create or replace function public.eos_pay_lista_salir_v282()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Sin sesión' using errcode = 'insufficient_privilege';
  end if;
  delete from public.eos_pay_lista_v282 where usuario_id = auth.uid();
  return public.eos_pay_lista_estado_v282();
end;
$$;

-- El contador para la web, sin sesión: lo llama el servidor, no el navegador.
create or replace function public.eos_pay_lista_total_v282()
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select count(*) from public.eos_pay_lista_v282;
$$;

revoke all on function public.eos_pay_lista_estado_v282() from public, anon;
revoke all on function public.eos_pay_lista_unirme_v282(text) from public, anon;
revoke all on function public.eos_pay_lista_salir_v282() from public, anon;
revoke all on function public.eos_pay_lista_total_v282() from public, anon, authenticated;

grant execute on function public.eos_pay_lista_estado_v282() to authenticated, service_role;
grant execute on function public.eos_pay_lista_unirme_v282(text) to authenticated, service_role;
grant execute on function public.eos_pay_lista_salir_v282() to authenticated, service_role;
grant execute on function public.eos_pay_lista_total_v282() to service_role;
