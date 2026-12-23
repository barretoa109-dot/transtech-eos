-- v279: el panel de la plata es gratis para siempre, también después de la prueba.
--
-- Qué fallaba: el plan Gratis promete el panel "mientras quieras" (v165, v263
-- y la página de planes). La v165 lo entrega con una fila `cortesia` sin
-- vencimiento, pero:
--
--   1. En una cuenta nueva, el trigger de la prueba (v264,
--      `eos_prueba_al_nacer`) corre ANTES que `on_auth_user_created`, por orden
--      alfabético. Deja `dashboard` con origen `prueba` y 30 días, y la v165 no
--      pisa filas que ya existen. Al día 31 el panel se cierra.
--   2. En una cuenta con la cortesía, pagar un plan le pone vencimiento a esa
--      misma fila. Si no renueva, también pierde el panel.
--
-- Qué cambia: que toda cuenta tenga `dashboard` deja de depender de una fila.
-- Lo dicen las dos funciones que deciden el acceso, así que también repara a
-- quien ya lo perdió, sin tocar ni una fila de `eos_usuario_modulos`. Los
-- otros módulos vencen igual que antes.
--
-- Rollback: volver a crear las dos funciones como en la v115.

create or replace function public.eos_tiene_modulo(p_usuario_id uuid, p_modulo text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    -- 1. Lo contrató la persona.
    exists (
      select 1
      from public.eos_usuario_modulos um
      join public.eos_modulos m on m.codigo = um.modulo_codigo
      where um.usuario_id = p_usuario_id
        and um.modulo_codigo = lower(btrim(p_modulo))
        and um.estado = 'activo'
        -- El vencimiento se compara acá y no con un cron que marque 'vencido':
        -- un cron que no corrió deja módulos activos gratis, y este chequeo es
        -- el que decide si alguien entra o no.
        and (um.vencimiento is null or um.vencimiento > now())
        -- Si el módulo se apagó globalmente, no importa qué diga la fila.
        and m.activo = true
    )
    -- 2. O lo contrató el DUEÑO de la empresa en la que está trabajando.
    --
    -- Se mira la empresa ACTIVA y no todas las que integra: si alguien es
    -- miembro de tres negocios, tener el ERP en uno no le da el ERP mientras
    -- trabaja en otro. Lo que se ve tiene que corresponder al negocio en el
    -- que está parado.
    or exists (
      select 1
      from public.eos_empresa_miembros yo
      join public.eos_empresa_miembros dueno
        on dueno.empresa_id = yo.empresa_id
       and dueno.rol = 'propietario'
      join public.eos_usuario_modulos um on um.usuario_id = dueno.usuario_id
      join public.eos_modulos m on m.codigo = um.modulo_codigo
      where yo.usuario_id = p_usuario_id
        and yo.activa
        and um.modulo_codigo = lower(btrim(p_modulo))
        and um.estado = 'activo'
        and (um.vencimiento is null or um.vencimiento > now())
        and m.activo = true
    )
    -- 3. O es el panel de la plata, que toda cuenta tiene (v279).
    or (
      lower(btrim(p_modulo)) = 'dashboard'
      and exists (select 1 from auth.users u where u.id = p_usuario_id)
      and exists (select 1 from public.eos_modulos m where m.codigo = 'dashboard' and m.activo = true)
    );
$$;

comment on function public.eos_tiene_modulo(uuid, text) is
  'v279: si alguien puede usar un módulo. Lo tiene si lo contrató, si lo contrató el dueño de la empresa en la que trabaja, o si es el panel (dashboard), que es gratis para toda cuenta.';

create or replace function public.eos_modulos_de_usuario(p_usuario_id uuid)
returns table (
  codigo text,
  nombre text,
  estado text,
  vencimiento timestamptz,
  origen text
)
language sql
stable
security definer
set search_path = ''
as $$
  with propios as (
    select um.modulo_codigo as cod, um.estado as est, um.vencimiento as vto, um.origen as org
    from public.eos_usuario_modulos um
    where um.usuario_id = p_usuario_id
      and um.estado = 'activo'
      and (um.vencimiento is null or um.vencimiento > now())
  ),
  de_empresa as (
    select um.modulo_codigo, um.estado, um.vencimiento, 'empresa'::text
    from public.eos_empresa_miembros yo
    join public.eos_empresa_miembros dueno
      on dueno.empresa_id = yo.empresa_id and dueno.rol = 'propietario'
    join public.eos_usuario_modulos um on um.usuario_id = dueno.usuario_id
    where yo.usuario_id = p_usuario_id
      and yo.activa
      and dueno.usuario_id <> p_usuario_id
      and um.estado = 'activo'
      and (um.vencimiento is null or um.vencimiento > now())
      -- Lo que ya tiene propio no se repite: se mostraría dos veces el mismo
      -- módulo, una como suyo y otra como de la empresa.
      and not exists (select 1 from propios p where p.cod = um.modulo_codigo)
  ),
  -- El panel gratis (v279), solo si no lo tiene ya por un plan o por la
  -- empresa: ahí manda esa fila, con su vencimiento.
  gratis as (
    select 'dashboard'::text, 'activo'::text, null::timestamptz, 'cortesia'::text
    where exists (select 1 from auth.users u where u.id = p_usuario_id)
      and not exists (select 1 from propios p where p.cod = 'dashboard')
      and not exists (select 1 from de_empresa e where e.modulo_codigo = 'dashboard')
  )
  select m.codigo, m.nombre, t.est, t.vto, t.org
  from (
    select cod, est, vto, org from propios
    union all
    select * from de_empresa
    union all
    select * from gratis
  ) t
  join public.eos_modulos m on m.codigo = t.cod
  where m.activo = true
  order by m.orden, m.codigo;
$$;

comment on function public.eos_modulos_de_usuario(uuid) is
  'v279: los módulos que alguien puede usar, propios, de la empresa en la que trabaja (origen = empresa) o el panel gratis (origen = cortesia).';

-- Solo el servidor: son `security definer` y quien llama elige de quién pregunta.
revoke all on function public.eos_tiene_modulo(uuid, text) from public, anon, authenticated;
grant execute on function public.eos_tiene_modulo(uuid, text) to service_role;
revoke all on function public.eos_modulos_de_usuario(uuid) from public, anon, authenticated;
grant execute on function public.eos_modulos_de_usuario(uuid) to service_role;
