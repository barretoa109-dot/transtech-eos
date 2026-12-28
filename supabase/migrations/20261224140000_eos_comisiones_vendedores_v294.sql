-- v294: la comisión de cada vendedor, mes por mes.
--
-- LAS REGLAS (del dueño, 26 y 28/12/2026)
--
--   · Va sobre lo que le llega a TransTech (`neto`), no sobre lo que paga el cliente.
--   · 15%. Desde el mes 4, 25% para quien llegó a 100 clientes de pago; quien
--     no llegó sigue en 15%.
--   · Cuenta el primer pago y las renovaciones, hasta 12 meses por cliente.
--
-- SUPUESTOS, todavía sin confirmar por el dueño. Se cambian en `reglas`:
--
--   · Los 100 son clientes con el plan al día a la vez (`a_la_vez`), no la suma
--     de todos los que pagaron alguna vez.
--   · Quien llegó una vez se queda en 25%, aunque después baje de 100, y lo
--     cobra sobre todos los pagos desde ese momento, renovaciones incluidas.
--
-- UN MES CERRADO NO CAMBIA
--
-- La comisión se calcula al leer, no se guarda. Un pago devuelto en un mes
-- posterior no toca el mes en que se cobró: se descuenta en el de la devolución.
-- Por lo mismo, para los 100 cada pago vale hasta el día en que se devolvió.
--
-- Solo lee: no crea tablas ni toca los cobros.
--
-- ROLLBACK:
--   drop function if exists public.eos_comisiones_vendedores_v294(uuid);

create or replace function public.eos_comisiones_vendedores_v294(p_vendedor_id uuid default null)
returns table (
  vendedor_id uuid,
  porcentaje integer,
  meta integer,
  clientes_al_dia integer,
  -- [{ mes: "2027-01", comision: { PYG: 1000 }, pagos, sin_neto }], el más nuevo primero.
  meses jsonb
)
language sql
stable
security definer
set search_path = ''
as $$
  with reglas as (
    select 15 as base, 25 as mejorado, 3 as meses_en_base, 100 as meta, true as a_la_vez, 12 as meses_por_cliente,
      -- Una renovación puede cobrarse unos días antes o después de su fecha.
      interval '5 days' as margen
  ),
  ventas as (
    select v.vendedor_id, v.cliente_ref, v.neto, v.moneda, v.pagado_en, v.anulado_en,
      v.pagado_en + case when v.periodicidad = 'anual' then interval '1 year' else interval '1 month' end + r.margen as vence,
      -- El primer pago que quedó en pie; si no quedó ninguno, el primero.
      coalesce(
        min(v.pagado_en) filter (where v.estado = 'acreditada') over cliente,
        min(v.pagado_en) over cliente
      ) + make_interval(months => r.meses_por_cliente) - r.margen as comisiona_hasta
    from public.eos_ventas_referidas v cross join reglas r
    where v.entorno = 'production' and (p_vendedor_id is null or v.vendedor_id = p_vendedor_id)
    window cliente as (partition by v.vendedor_id, v.cliente_ref)
  ),
  -- El número solo sube cuando entra un pago: alcanza con mirarlo en cada uno,
  -- y solo en quienes tuvieron clientes suficientes.
  llegadas as (
    select v.vendedor_id, min(v.pagado_en) as llego_en
    from ventas v cross join reglas r
    where v.vendedor_id in (
        select x.vendedor_id from ventas x group by x.vendedor_id
        having count(distinct x.cliente_ref) >= (select r2.meta from reglas r2)
      )
      and (
        select count(distinct o.cliente_ref) from ventas o
        where o.vendedor_id = v.vendedor_id and o.pagado_en <= v.pagado_en
          and (o.anulado_en is null or o.anulado_en > v.pagado_en)
          and (not r.a_la_vez or o.vence > v.pagado_en)
      ) >= r.meta
    group by v.vendedor_id
  ),
  vendedores as (
    select e.id,
      -- Null si todavía no llegó.
      case when l.llego_en is not null then greatest(
        l.llego_en,
        (e.desde + make_interval(months => r.meses_en_base)) at time zone 'America/Asuncion'
      ) end as mejora_en
    from public.eos_vendedores e cross join reglas r
    left join llegadas l on l.vendedor_id = e.id
    where p_vendedor_id is null or e.id = p_vendedor_id
  ),
  comisiones as (
    select v.vendedor_id, v.moneda, v.pagado_en, v.anulado_en, v.neto is null as sin_neto,
      round(
        v.neto * (case when v.pagado_en >= e.mejora_en then r.mejorado else r.base end) / 100.0,
        case when v.moneda = 'PYG' then 0 else 2 end
      ) as comision
    from ventas v join vendedores e on e.id = v.vendedor_id cross join reglas r
    where v.pagado_en < v.comisiona_hasta
  ),
  movimientos as (
    select c.vendedor_id, to_char(c.pagado_en at time zone 'America/Asuncion', 'YYYY-MM') as mes,
      c.moneda, c.comision, 1 as pagos, c.sin_neto::int as sin_neto
    from comisiones c
    union all
    select c.vendedor_id, to_char(c.anulado_en at time zone 'America/Asuncion', 'YYYY-MM'),
      c.moneda, -c.comision, -1, -(c.sin_neto::int)
    from comisiones c where c.anulado_en is not null
  ),
  por_moneda as (
    select m.vendedor_id, m.mes, m.moneda, sum(m.comision) as comision, sum(m.pagos) as pagos, sum(m.sin_neto) as sin_neto
    from movimientos m group by m.vendedor_id, m.mes, m.moneda
  ),
  por_mes as (
    select p.vendedor_id, p.mes,
      coalesce(jsonb_object_agg(p.moneda, p.comision) filter (where p.comision <> 0), '{}'::jsonb) as comision,
      sum(p.pagos)::int as pagos, greatest(sum(p.sin_neto), 0)::int as sin_neto
    from por_moneda p group by p.vendedor_id, p.mes
  )
  select e.id,
    case when now() >= e.mejora_en then r.mejorado else r.base end,
    r.meta,
    (select count(distinct v.cliente_ref)::int from ventas v
     where v.vendedor_id = e.id and v.anulado_en is null and v.vence > now()),
    (select coalesce(jsonb_agg(jsonb_build_object(
        'mes', p.mes, 'comision', p.comision, 'pagos', p.pagos, 'sin_neto', p.sin_neto) order by p.mes desc), '[]'::jsonb)
     from (select * from por_mes q where q.vendedor_id = e.id order by q.mes desc limit 12) p)
  from vendedores e cross join reglas r;
$$;

revoke all on function public.eos_comisiones_vendedores_v294(uuid) from public, anon, authenticated;
grant execute on function public.eos_comisiones_vendedores_v294(uuid) to service_role;
