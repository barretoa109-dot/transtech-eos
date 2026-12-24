-- v285: en la lista de EOS Pay solo cuentan los invitados con el correo
-- confirmado.
--
-- Cualquiera puede registrar correos inventados para adelantar puestos; sin
-- confirmarlos ya no suman. Quien invita ve subir su lugar recién cuando el
-- invitado confirma, sin que nadie tenga que volver a anotarse: se calcula al
-- leer.
--
-- Solo reemplaza la función que calcula el lugar. No toca la tabla, así que no
-- bloquea `auth.users` ni cambia quién invitó a quién. Todos los anotados
-- siguen en la fila y en el total, con o sin correo confirmado.
--
-- ROLLBACK: volver a crear `eos_pay_lista_estado_v282` como está en la v282.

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
    join auth.users u on u.id = l.usuario_id and u.email_confirmed_at is not null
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

revoke all on function public.eos_pay_lista_estado_v282() from public, anon;
grant execute on function public.eos_pay_lista_estado_v282() to authenticated, service_role;
