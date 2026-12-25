-- v288: las ventas y compras en dólares conservan los centavos.
--
-- Registrar una venta o una compra redondeaba cada línea y su IVA al entero,
-- sin mirar la moneda: una venta de US$ 13,75 quedaba en US$ 14, y el ingreso
-- en Finanzas también. Desde acá se redondea a la unidad solo en guaraníes, y
-- a dos decimales en el resto. Es la misma cuenta que `redondearMonto` en
-- `lib/finanzas/monedas.ts`, que usa la pantalla.
--
-- Las tres funciones se copian de su última versión (v242, v242 y v106): lo
-- único que cambia son las líneas que redondean. Editar una venta o una compra
-- pasa por las mismas funciones, así que queda corregido también.
--
-- `eos_erp_corregir_compra_v106` tenía el error al revés: dejaba decimales en
-- el total de una compra en guaraníes con cantidad fraccionada.
--
-- No toca ningún documento ya guardado. Para volver atrás, volver a correr
-- esas tres funciones desde la v242 y la v106 y borrar la de redondeo.

set local lock_timeout = '5s';

create or replace function public.eos_redondear_monto_v288(p_monto numeric, p_moneda text)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select round(
    p_monto,
    case when upper(btrim(coalesce(nullif(btrim(p_moneda), ''), 'PYG'))) = 'PYG' then 0 else 2 end
  );
$$;

revoke all on function public.eos_redondear_monto_v288(numeric, text) from public, anon, authenticated;
grant execute on function public.eos_redondear_monto_v288(numeric, text) to service_role;

CREATE OR REPLACE FUNCTION public.eos_erp_registrar_venta(p_usuario_id uuid, p_items jsonb, p_contacto_id uuid DEFAULT NULL::uuid, p_fecha date DEFAULT NULL::date, p_moneda text DEFAULT 'PYG'::text, p_condicion text DEFAULT 'contado'::text, p_cobrada boolean DEFAULT false, p_notas text DEFAULT NULL::text, p_vence_el date DEFAULT NULL::date, p_caja text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_venta_id uuid;
  v_item jsonb;
  v_producto public.eos_erp_productos%rowtype;
  v_descripcion text;
  v_cantidad numeric(16,3);
  v_saldo numeric(16,3);
  v_precio numeric(16,2);
  v_iva smallint;
  v_total numeric(16,2);
  v_iva_monto numeric(16,2);
  v_subtotal numeric(16,2) := 0;
  v_iva_total numeric(16,2) := 0;
  v_total_venta numeric(16,2) := 0;
  v_orden smallint := 0;
  v_movimiento_id uuid;
  v_fecha date := coalesce(p_fecha, public.eos_hoy_py());
  v_estado text;
  v_empresa_id uuid;
  v_caja_id uuid;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'EOS_SERVICE_ROLE_REQUIRED';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'EOS_VENTA_SIN_ITEMS';
  end if;

  if jsonb_array_length(p_items) > 200 then
    raise exception 'EOS_VENTA_DEMASIADOS_ITEMS';
  end if;

  v_estado := case when p_cobrada then 'cobrada' else 'emitida' end;

  insert into public.eos_erp_ventas (
    usuario_id, contacto_id, fecha, moneda, condicion, estado, notas, vence_el
  ) values (
    p_usuario_id, p_contacto_id, v_fecha, coalesce(p_moneda, 'PYG'),
    case when p_condicion = 'credito' then 'credito' else 'contado' end,
    v_estado, p_notas,
    -- Al contado nunca vence, sin importar qué se haya mandado.
    case when p_condicion = 'credito' then p_vence_el else null end
  )
  returning id into v_venta_id;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_producto := null;

    if (v_item ->> 'producto_id') is not null then
      select * into v_producto
      from public.eos_erp_productos
      where id = (v_item ->> 'producto_id')::uuid
        and public.eos_empresa_alcanza_v112(p_usuario_id, usuario_id)
      for update;

      if not found then
        raise exception 'EOS_VENTA_PRODUCTO_AJENO';
      end if;
    end if;

    -- Lo que el ítem no diga, lo dice el producto. Una venta rápida desde el
    -- chat manda solo el id y la cantidad.
    v_descripcion := coalesce(
      nullif(btrim(coalesce(v_item ->> 'descripcion', '')), ''),
      v_producto.nombre,
      'Ítem'
    );
    v_cantidad := coalesce((v_item ->> 'cantidad')::numeric, 1);
    v_precio := coalesce((v_item ->> 'precio_unitario')::numeric, v_producto.precio_venta, 0);
    v_iva := coalesce((v_item ->> 'iva')::smallint, v_producto.iva, 10);

    if v_cantidad <= 0 then
      raise exception 'EOS_VENTA_CANTIDAD_INVALIDA';
    end if;

    if v_iva not in (0, 5, 10) then
      v_iva := 10;
    end if;

    -- El precio ya trae el IVA adentro, como se dicen los precios acá. El
    -- impuesto se SACA, no se suma: sumarlo factura un 10% de más. Ver
    -- `lib/erp/impuestos.ts`, que hace exactamente esta misma cuenta del lado
    -- del navegador para mostrar el total mientras se carga la venta.
    v_total := public.eos_redondear_monto_v288(v_cantidad * v_precio, p_moneda);
    v_iva_monto := case
      when v_iva = 10 then public.eos_redondear_monto_v288(v_total / 11, p_moneda)
      when v_iva = 5 then public.eos_redondear_monto_v288(v_total / 21, p_moneda)
      else 0
    end;

    insert into public.eos_erp_venta_items (
      venta_id, producto_id, descripcion, cantidad, precio_unitario, iva, total, orden
    ) values (
      v_venta_id, v_producto.id, v_descripcion, v_cantidad, v_precio, v_iva, v_total, v_orden
    );

    v_subtotal := v_subtotal + (v_total - v_iva_monto);
    v_iva_total := v_iva_total + v_iva_monto;
    v_total_venta := v_total_venta + v_total;
    v_orden := v_orden + 1;

    -- El stock se descuenta solo para lo que lleva stock. Y se permite quedar
    -- en negativo a propósito: bloquear la venta porque el sistema dice que no
    -- hay stock, cuando el producto está ahí en el mostrador, es la forma más
    -- rápida de que alguien deje de usar el módulo. Queda registrado y visible.
    if v_producto.id is not null and v_producto.controla_stock then
      update public.eos_erp_productos
      set stock_actual = stock_actual - v_cantidad,
          actualizado_en = now()
      where id = v_producto.id
      returning stock_actual into v_saldo;

      insert into public.eos_erp_movimientos_stock (
        usuario_id, producto_id, tipo, cantidad, saldo_resultante,
        motivo, referencia_tipo, referencia_id, fecha
      ) values (
        p_usuario_id, v_producto.id, 'salida', v_cantidad, v_saldo,
        'Venta', 'venta', v_venta_id, v_fecha
      );
    end if;
  end loop;

  update public.eos_erp_ventas
  set subtotal = v_subtotal,
      iva_total = v_iva_total,
      total = v_total_venta,
      actualizado_en = now()
  where id = v_venta_id;

  -- ============================================================
  -- El puente con Finanzas
  -- ============================================================
  --
  -- Si la venta se cobró, la plata entró. Sin esto, el usuario ve sus ventas en
  -- una pantalla y su disponible real en otra, y el disponible real vuelve a
  -- estar mal — que es exactamente el problema que EOS existe para no causar.
  --
  -- A crédito NO se registra: la plata todavía no está, y anotarla como ingreso
  -- haría que el panel muestre plata que nadie puede gastar.
  if p_cobrada then
    -- Caja: opcional, igual criterio que en el chat personal. Sin `caja`
    -- dicha, el ingreso queda sin caja asignada.
    v_empresa_id := public.eos_empresa_de_v109(p_usuario_id);
    v_caja_id := case
      when p_caja is not null then public.eos_resolver_caja_v240(v_empresa_id, p_caja, coalesce(p_moneda, 'PYG'))
      else null
    end;

    insert into public.eos_movimientos_financieros (
      usuario_id, tipo, monto, moneda, descripcion, categoria, fecha, origen, metadata, caja_id
    ) values (
      p_usuario_id, 'ingreso', v_total_venta, coalesce(p_moneda, 'PYG'),
      'Venta' || coalesce(' — ' || (
        select c.nombre from public.eos_crm_contactos c where c.id = p_contacto_id
      ), ''),
      'ventas', v_fecha, 'erp',
      jsonb_build_object('venta_id', v_venta_id), v_caja_id
    )
    returning id into v_movimiento_id;

    update public.eos_erp_ventas
    set movimiento_id = v_movimiento_id
    where id = v_venta_id;
  end if;

  return jsonb_build_object(
    'ok', true,
    'venta_id', v_venta_id,
    'subtotal', v_subtotal,
    'iva_total', v_iva_total,
    'total', v_total_venta,
    'estado', v_estado,
    'movimiento_id', v_movimiento_id
  );
end;
$function$
;

CREATE OR REPLACE FUNCTION public.eos_erp_registrar_compra(p_usuario_id uuid, p_items jsonb, p_contacto_id uuid DEFAULT NULL::uuid, p_fecha date DEFAULT NULL::date, p_moneda text DEFAULT 'PYG'::text, p_condicion text DEFAULT 'contado'::text, p_pagada boolean DEFAULT false, p_numero_comprobante text DEFAULT NULL::text, p_notas text DEFAULT NULL::text, p_vence_el date DEFAULT NULL::date, p_caja text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_compra_id uuid;
  v_item jsonb;
  v_producto public.eos_erp_productos%rowtype;
  v_descripcion text;
  v_cantidad numeric(16,3);
  v_saldo numeric(16,3);
  v_precio numeric(16,2);
  v_iva smallint;
  v_total numeric(16,2);
  v_iva_monto numeric(16,2);
  v_subtotal numeric(16,2) := 0;
  v_iva_total numeric(16,2) := 0;
  v_total_compra numeric(16,2) := 0;
  v_orden smallint := 0;
  v_movimiento_id uuid;
  v_fecha date := coalesce(p_fecha, public.eos_hoy_py());
  v_empresa_id uuid;
  v_caja_id uuid;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'EOS_SERVICE_ROLE_REQUIRED';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'EOS_COMPRA_SIN_ITEMS';
  end if;

  if jsonb_array_length(p_items) > 200 then
    raise exception 'EOS_COMPRA_DEMASIADOS_ITEMS';
  end if;

  insert into public.eos_erp_compras (
    usuario_id, contacto_id, fecha, moneda, numero_comprobante, condicion, estado, notas, vence_el
  ) values (
    p_usuario_id, p_contacto_id, v_fecha, coalesce(p_moneda, 'PYG'), p_numero_comprobante,
    case when p_condicion = 'credito' then 'credito' else 'contado' end,
    case when p_pagada then 'pagada' else 'registrada' end,
    p_notas,
    -- Al contado un vencimiento no tiene sentido: no se guarda.
    case when p_condicion = 'credito' then p_vence_el else null end
  )
  returning id into v_compra_id;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_producto := null;

    if (v_item ->> 'producto_id') is not null then
      select * into v_producto
      from public.eos_erp_productos
      where id = (v_item ->> 'producto_id')::uuid
        and public.eos_empresa_alcanza_v112(p_usuario_id, usuario_id)
      for update;

      if not found then
        raise exception 'EOS_COMPRA_PRODUCTO_AJENO';
      end if;
    end if;

    v_descripcion := coalesce(
      nullif(btrim(coalesce(v_item ->> 'descripcion', '')), ''),
      v_producto.nombre,
      'Ítem'
    );
    v_cantidad := coalesce((v_item ->> 'cantidad')::numeric, 1);
    v_precio := coalesce((v_item ->> 'precio_unitario')::numeric, v_producto.costo, 0);
    v_iva := coalesce((v_item ->> 'iva')::smallint, v_producto.iva, 10);

    if v_cantidad <= 0 then
      raise exception 'EOS_COMPRA_CANTIDAD_INVALIDA';
    end if;

    if v_iva not in (0, 5, 10) then
      v_iva := 10;
    end if;

    -- Misma regla que en la venta: el precio ya trae el IVA adentro y el
    -- impuesto se SACA. En una compra además importa para el crédito fiscal.
    v_total := public.eos_redondear_monto_v288(v_cantidad * v_precio, p_moneda);
    v_iva_monto := case
      when v_iva = 10 then public.eos_redondear_monto_v288(v_total / 11, p_moneda)
      when v_iva = 5 then public.eos_redondear_monto_v288(v_total / 21, p_moneda)
      else 0
    end;

    insert into public.eos_erp_compra_items (
      compra_id, producto_id, descripcion, cantidad, precio_unitario, iva, total, orden
    ) values (
      v_compra_id, v_producto.id, v_descripcion, v_cantidad, v_precio, v_iva, v_total, v_orden
    );

    v_subtotal := v_subtotal + (v_total - v_iva_monto);
    v_iva_total := v_iva_total + v_iva_monto;
    v_total_compra := v_total_compra + v_total;
    v_orden := v_orden + 1;

    if v_producto.id is not null then
      -- El costo se actualiza siempre; el stock solo si el producto lo lleva.
      update public.eos_erp_productos
      set costo = v_precio,
          stock_actual = case
            when controla_stock then stock_actual + v_cantidad
            else stock_actual
          end,
          actualizado_en = now()
      where id = v_producto.id
      returning stock_actual into v_saldo;

      if v_producto.controla_stock then
        insert into public.eos_erp_movimientos_stock (
          usuario_id, producto_id, tipo, cantidad, saldo_resultante,
          motivo, referencia_tipo, referencia_id, fecha
        ) values (
          p_usuario_id, v_producto.id, 'entrada', v_cantidad, v_saldo,
          'Compra', 'compra', v_compra_id, v_fecha
        );
      end if;
    end if;
  end loop;

  update public.eos_erp_compras
  set subtotal = v_subtotal,
      iva_total = v_iva_total,
      total = v_total_compra,
      actualizado_en = now()
  where id = v_compra_id;

  -- La plata solo sale si ya salió. A crédito se registra la deuda con el
  -- proveedor, no el gasto: descontarlo hoy mostraría menos disponible del que
  -- hay, y el usuario dejaría de gastar plata que sí tiene.
  if p_pagada then
    v_empresa_id := public.eos_empresa_de_v109(p_usuario_id);
    v_caja_id := case
      when p_caja is not null then public.eos_resolver_caja_v240(v_empresa_id, p_caja, coalesce(p_moneda, 'PYG'))
      else null
    end;

    insert into public.eos_movimientos_financieros (
      usuario_id, tipo, monto, moneda, descripcion, categoria, fecha, origen, metadata, caja_id
    ) values (
      p_usuario_id, 'gasto', v_total_compra, coalesce(p_moneda, 'PYG'),
      'Compra' || coalesce(' — ' || (
        select c.nombre from public.eos_crm_contactos c where c.id = p_contacto_id
      ), ''),
      'compras', v_fecha, 'erp',
      jsonb_build_object('compra_id', v_compra_id), v_caja_id
    )
    returning id into v_movimiento_id;

    update public.eos_erp_compras
    set movimiento_id = v_movimiento_id
    where id = v_compra_id;
  end if;

  return jsonb_build_object(
    'ok', true,
    'compra_id', v_compra_id,
    'subtotal', v_subtotal,
    'iva_total', v_iva_total,
    'total', v_total_compra,
    'movimiento_id', v_movimiento_id
  );
end;
$function$
;

create or replace function public.eos_erp_corregir_compra_v106(
  p_usuario_id uuid,
  p_compra_id uuid,
  p_precios jsonb,
  p_actualizar_producto boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_compra public.eos_erp_compras%rowtype;
  v_item public.eos_erp_compra_items%rowtype;
  v_entrada jsonb;
  v_precio numeric;
  v_total_linea numeric;
  v_antes jsonb := '[]'::jsonb;
  v_despues jsonb := '[]'::jsonb;
  v_tocados int := 0;
  v_productos int := 0;
  v_subtotal numeric := 0;
  v_iva_total numeric := 0;
  v_total numeric := 0;
  v_iva_monto numeric;
  v_total_previo numeric;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'EOS_SERVICE_ROLE_REQUIRED';
  end if;

  select * into v_compra
  from public.eos_erp_compras
  where id = p_compra_id and usuario_id = p_usuario_id;

  if not found then
    raise exception 'EOS_COMPRA_NO_EXISTE';
  end if;

  if v_compra.estado = 'anulada' then
    raise exception 'EOS_COMPRA_ANULADA';
  end if;

  if jsonb_typeof(p_precios) is distinct from 'array' or jsonb_array_length(p_precios) = 0 then
    raise exception 'EOS_PRECIOS_VACIOS';
  end if;

  v_total_previo := v_compra.total;

  for v_entrada in select * from jsonb_array_elements(p_precios)
  loop
    select * into v_item
    from public.eos_erp_compra_items
    where id = (v_entrada ->> 'item_id')::uuid
      and compra_id = p_compra_id;

    if not found then
      raise exception 'EOS_ITEM_NO_EXISTE: %', coalesce(v_entrada ->> 'item_id', '(sin id)');
    end if;

    v_precio := nullif(btrim(coalesce(v_entrada ->> 'precio_unitario', '')), '')::numeric;

    -- Una compra sin precio no existe: algo se pagó. Cero se admite —hay
    -- muestras y bonificaciones— pero vacío no.
    if v_precio is null or v_precio < 0 or v_precio = 'NaN'::numeric then
      raise exception 'EOS_PRECIO_INVALIDO';
    end if;

    if v_precio is distinct from v_item.precio_unitario then
      v_antes := v_antes || jsonb_build_array(jsonb_build_object(
        'descripcion', v_item.descripcion, 'precio_unitario', v_item.precio_unitario
      ));
      v_despues := v_despues || jsonb_build_array(jsonb_build_object(
        'descripcion', v_item.descripcion, 'precio_unitario', v_precio
      ));

      v_total_linea := public.eos_redondear_monto_v288(v_precio * v_item.cantidad, v_compra.moneda);

      update public.eos_erp_compra_items
      set precio_unitario = v_precio,
          total = v_total_linea
      where id = v_item.id;

      v_tocados := v_tocados + 1;

      if p_actualizar_producto and v_item.producto_id is not null then
        update public.eos_erp_productos
        set costo = v_precio,
            actualizado_en = now()
        where id = v_item.producto_id
          and usuario_id = p_usuario_id
          and costo is distinct from v_precio;

        if found then
          v_productos := v_productos + 1;
        end if;
      end if;
    end if;
  end loop;

  /*
   * Los totales se recalculan desde las líneas, no se ajustan por diferencia.
   *
   * Sumar el delta sería más corto y arrastraría para siempre cualquier
   * redondeo que ya estuviera mal. Recalcular desde cero hace que la cabecera
   * sea, por construcción, la suma de lo que se ve debajo.
   *
   * El IVA se saca de adentro con los mismos divisores que usa el resto del
   * sistema: 11 para el 10%, 21 para el 5%.
   */
  for v_item in
    select * from public.eos_erp_compra_items where compra_id = p_compra_id
  loop
    v_iva_monto := case
      when v_item.iva = 10 then public.eos_redondear_monto_v288(v_item.total / 11, v_compra.moneda)
      when v_item.iva = 5 then public.eos_redondear_monto_v288(v_item.total / 21, v_compra.moneda)
      else 0
    end;

    v_subtotal := v_subtotal + (v_item.total - v_iva_monto);
    v_iva_total := v_iva_total + v_iva_monto;
    v_total := v_total + v_item.total;
  end loop;

  update public.eos_erp_compras
  set subtotal = v_subtotal,
      iva_total = v_iva_total,
      total = v_total,
      actualizado_en = now()
  where id = p_compra_id;

  /*
   * Y el gasto, si la compra estaba pagada.
   *
   * En la misma transacción a propósito. Un total corregido con un gasto
   * viejo colgando es peor que no haber corregido nada: el panel financiero
   * mostraría una plata que no coincide con ningún documento.
   */
  if v_compra.movimiento_id is not null and v_total is distinct from v_total_previo then
    update public.eos_movimientos_financieros
    set monto = v_total,
        updated_at = now()
    where id = v_compra.movimiento_id
      and usuario_id = p_usuario_id;
  end if;

  return jsonb_build_object(
    'items_corregidos', v_tocados,
    'productos_actualizados', v_productos,
    'total_anterior', v_total_previo,
    'total', v_total,
    'movimiento_actualizado',
      v_compra.movimiento_id is not null and v_total is distinct from v_total_previo,
    'antes', v_antes,
    'despues', v_despues
  );
end $$;

revoke all on function public.eos_erp_registrar_venta(uuid, jsonb, uuid, date, text, text, boolean, text, date, text)
  from public, anon, authenticated;
grant execute on function public.eos_erp_registrar_venta(uuid, jsonb, uuid, date, text, text, boolean, text, date, text)
  to service_role;

revoke all on function public.eos_erp_registrar_compra(uuid, jsonb, uuid, date, text, text, boolean, text, text, date, text)
  from public, anon, authenticated;
grant execute on function public.eos_erp_registrar_compra(uuid, jsonb, uuid, date, text, text, boolean, text, text, date, text)
  to service_role;

revoke all on function public.eos_erp_corregir_compra_v106(uuid, uuid, jsonb, boolean)
  from public, anon, authenticated;
grant execute on function public.eos_erp_corregir_compra_v106(uuid, uuid, jsonb, boolean)
  to service_role;
