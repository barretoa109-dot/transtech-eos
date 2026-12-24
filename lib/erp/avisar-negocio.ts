import { entregarAviso, type EnviarCorreo } from "../finanzas/avisarRiesgos.ts";
import { formatearMonto } from "../finanzas/formato.ts";
import { leerPorPaginas } from "../avisos-paginas.ts";
import { hoyEnParaguay, sumarDias } from "../fecha.ts";
import { leerComprasAPagar } from "./compras-a-pagar.ts";
import { saldoDe } from "./cartera.ts";
import { leerCartera } from "./cartera-leer.ts";
import {
  detectarRiesgosNegocio,
  detalleDeCobros,
  redactarRiesgoNegocio,
  type GastoHistorico,
  type ProductoStock,
  type RiesgoNegocio,
  type SalidaDeStock,
  type VentaACobrar,
} from "./riesgos-negocio.ts";
import { type ClienteSinTipos } from "../supabase/sin-tipos.ts";
import { leerTodas } from "../avisos-paginas.ts";

/**
 * Avisar de lo que le está por faltar al negocio, sin repetirlo todos los días.
 *
 * ============================================================
 * POR QUÉ ES UN RECORRIDO APARTE Y NO UNA RAMA DEL DE FINANZAS
 * ============================================================
 *
 * `avisarRiesgos` evalúa a quien definió su Constitución Financiera y tiene el
 * módulo `alertas`. Esto evalúa a quien tiene el módulo `erp` y carga stock o
 * vende a crédito. Son dos poblaciones distintas: alguien puede tener el ERP y
 * no las finanzas, o al revés.
 *
 * Meterlo como una rama del otro obligaría a que un usuario sin política
 * financiera nunca se entere de que se está quedando sin harina, que no tiene
 * nada que ver.
 *
 * ============================================================
 * SI NO SE PUEDE LEER EL HISTORIAL, NO SE AVISA
 * ============================================================
 *
 * La misma regla que ya tiene el aviso de faltante de plata, y por el mismo
 * motivo: sin saber qué se mandó ayer, la única alternativa es mandarlo todos
 * los días. Callar por un error de lectura es incómodo; repetir el mismo susto
 * cinco veces es lo que hace que el usuario apague las notificaciones para
 * siempre.
 */

/**
 * El orden de los avisos cuando no entran todos (tope de dos por día, v217):
 * primero la plata que se debe o que se va, después el stock.
 */
const PRIORIDAD: Record<RiesgoNegocio["tipo"], number> = {
  pagos_a_proveedores: 0,
  cobros_demorados: 1,
  gasto_anormal: 2,
  inventario_bajo: 3,
  stock_por_agotarse: 4,
};

export type ResumenAvisosNegocio = {
  evaluados: number;
  con_riesgo: number;
  avisados: number;
  omitidos_por_repetido: number;
  sin_canal: number;
  sin_historial: number;
  resueltos: number;
};

export async function avisarRiesgosNegocio(
  admin: ClienteSinTipos,
  opciones: { hoy?: string; enviarCorreo?: EnviarCorreo } = {},
): Promise<ResumenAvisosNegocio> {
  const hoy = opciones.hoy ?? hoyEnParaguay();

  const resumen: ResumenAvisosNegocio = {
    evaluados: 0,
    con_riesgo: 0,
    avisados: 0,
    omitidos_por_repetido: 0,
    sin_canal: 0,
    sin_historial: 0,
    resueltos: 0,
  };

  /*
   * De quién hay que ocuparse: los que tienen el módulo ERP activo.
   *
   * Se saca de `eos_usuario_modulos` y no de una consulta a los productos,
   * porque alguien que todavía no cargó nada tampoco tiene riesgos y no hace
   * falta traer sus filas para descubrirlo.
   */
  const { filas: conErp, error: errorModulos } = await leerPorPaginas<{ usuario_id: string }>((desde, fin) =>
    admin
      .from("eos_usuario_modulos")
      .select("usuario_id")
      .eq("modulo_codigo", "erp")
      .eq("estado", "activo")
      .order("usuario_id")
      .range(desde, fin),
  );
  if (errorModulos) console.error("Negocio: no se pudieron leer todas las cuentas:", errorModulos);

  for (const fila of conErp) {
    const uid = fila.usuario_id;
    resumen.evaluados += 1;

    try {
      // Aparte del `Promise.all`: es la única lectura que puede FALLAR sin que
      // eso signifique "no hay nada" (ver `leerComprasAPagar`).
      const comprasAPagar = await leerComprasAPagar(admin, uid);

      const [productos, ventas, gastos, fijos, previos, salidas] = await Promise.all([
        admin
          .from("eos_erp_productos")
          .select("id,nombre,stock_actual,stock_minimo,controla_stock,activo")
          .eq("usuario_id", uid)
          .eq("activo", true)
          .eq("controla_stock", true),
        // A crédito y sin movimiento financiero: es plata que le deben.
        // `vence_el` desde la v168: cuando está cargado, manda sobre el
        // plazo de respaldo de 30 días (ver `lib/erp/riesgos-negocio.ts`).
        admin
          .from("eos_erp_ventas")
          .select("id,fecha,total,moneda,vence_el,contacto:eos_crm_contactos(nombre,telefono)")
          .eq("usuario_id", uid)
          .is("movimiento_id", null)
          .not("estado", "in", '("anulada","cobrada")'),
        // El historial de egresos: sin saber qué gasta normalmente esta
        // persona en cada categoría no se puede decir que algo salió de lo
        // habitual. Trece meses, para que el pago del año pasado alcance a
        // ser el precedente que apaga el aviso del seguro anual.
        leerTodas((a, b) =>
          admin
            .from("eos_movimientos_financieros")
            .select("id,fecha,monto,moneda,categoria,descripcion,recurrente")
            .eq("usuario_id", uid)
            .eq("ambito", "negocio")
            .eq("tipo", "gasto")
            .gte("fecha", sumarDias(hoy, -400))
            .order("fecha", { ascending: true })
            .order("id")
            .range(a, b),
        ),
        // Lo que ya declaró como fijo no puede sorprenderlo.
        admin
          .from("eos_finanzas_fijos")
          .select("descripcion")
          .eq("usuario_id", uid)
          .eq("ambito", "negocio")
          .eq("activo", true),
        admin.from("eos_negocio_avisos").select("tipo,clave").eq("usuario_id", uid),
        // Las salidas del último mes: el ritmo con que se proyecta cuándo se
        // agota cada producto (`lib/erp/agotamiento.ts`).
        admin
          .from("eos_erp_movimientos_stock")
          .select("producto_id,fecha,cantidad")
          .eq("usuario_id", uid)
          .eq("tipo", "salida")
          .gte("fecha", sumarDias(hoy, -30))
          .limit(5000),
      ]);

      if (previos.error) {
        console.error("Negocio: no se pudo leer el historial de avisos:", previos.error);
        resumen.sin_historial += 1;
        continue;
      }

      const yaAvisado = new Map<string, string>();
      for (const p of (previos.data ?? []) as { tipo: string; clave: string }[]) {
        yaAvisado.set(p.tipo, p.clave);
      }

      // El saldo de cada venta (descontados los cobros parciales). Si no se puede
      // leer, el aviso sale igual pero sin nombrar deudores.
      const saldos = await saldosDeVentas(admin, uid, ((ventas.data ?? []) as VentaACobrar[]).length);

      const riesgos = detectarRiesgosNegocio({
        hoy,
        comprasAPagar: comprasAPagar ?? [],
        salidasStock: ((salidas.data ?? []) as SalidaDeStock[]).map((s) => ({
          producto_id: s.producto_id,
          fecha: s.fecha,
          cantidad: Number(s.cantidad ?? 0),
        })),
        productos: ((productos.data ?? []) as ProductoStock[]).map((p) => ({
          ...p,
          stock_actual: Number(p.stock_actual ?? 0),
          stock_minimo: Number(p.stock_minimo ?? 0),
        })),
        ventasACobrar: ((ventas.data ?? []) as VentaACobrar[]).map((v) => ({
          ...v,
          total: Number(v.total ?? 0),
          // Sin el saldo real no se nombra a nadie (ver `principalesDeudores`).
          saldo: saldos?.get(v.id),
        })),
        gastos: ((gastos.data ?? []) as GastoHistorico[]).map((g) => ({
          ...g,
          monto: Number(g.monto ?? 0),
        })),
        fijos: ((fijos.data ?? []) as { descripcion: string | null }[]).map((f) => ({
          categoria: null,
          descripcion: f.descripcion ?? null,
        })),
      });

      if (riesgos.length > 0) resumen.con_riesgo += 1;

      /*
       * Lo que dejó de ser un riesgo se olvida.
       *
       * Si el usuario repuso la harina, la fila se borra. El día que se le
       * vuelva a acabar —misma clave, mismos productos— el aviso sale igual,
       * porque el problema volvió y eso sí es una noticia.
       */
      const tiposVigentes = new Set(riesgos.map((r) => r.tipo));
      // Si no se pudieron leer las compras, NO se sabe si el aviso de pagos sigue
      // vigente: se lo deja como está en vez de "resolverlo" por un error de lectura.
      if (comprasAPagar === null) tiposVigentes.add("pagos_a_proveedores");
      for (const tipo of yaAvisado.keys()) {
        if (!tiposVigentes.has(tipo as RiesgoNegocio["tipo"])) {
          await admin.from("eos_negocio_avisos").delete().eq("usuario_id", uid).eq("tipo", tipo);
          resumen.resueltos += 1;
        }
      }

      /*
       * Primero lo que pone más plata en juego: hay dos avisos por día para todo
       * (v217, encargado-05) y el que no entra hoy se intenta mañana.
       */
      riesgos.sort((x, y) => PRIORIDAD[x.tipo] - PRIORIDAD[y.tipo]);

      for (const riesgo of riesgos) {
        if (yaAvisado.get(riesgo.tipo) === riesgo.clave) {
          resumen.omitidos_por_repetido += 1;
          continue;
        }

        const texto = redactarRiesgoNegocio(riesgo, formatearMonto);
        const entregado = await entregarAviso(
          admin,
          uid,
          texto,
          opciones.enviarCorreo,
          { familia: "negocio", tipo: riesgo.tipo, clave: riesgo.clave },
          undefined,
          // Quién debe, con un toque para cobrarle: solo en el correo.
          detalleDeCobros(riesgo, formatearMonto) ?? undefined,
        );

        if (!entregado) {
          // Sin canal no se anota: si mañana activa el correo, tiene que
          // enterarse del problema que sigue vigente.
          resumen.sin_canal += 1;
          continue;
        }

        await admin.from("eos_negocio_avisos").upsert(
          {
            usuario_id: uid,
            tipo: riesgo.tipo,
            clave: riesgo.clave,
            enviado_en: new Date().toISOString(),
          },
          { onConflict: "usuario_id,tipo" },
        );

        resumen.avisados += 1;
      }
    } catch (error) {
      // Un usuario con datos raros no puede dejar sin aviso a los demás.
      console.error("Negocio: falló la evaluación de un usuario:", error);
    }
  }

  return resumen;
}

/**
 * Lo que falta cobrar de cada venta, por id, o null si no se pudo leer.
 *
 * Es la misma lectura que la pantalla de Cartera, para que el correo y la
 * pantalla digan lo mismo. Con cero ventas pendientes no consulta nada.
 */
async function saldosDeVentas(admin: ClienteSinTipos, usuarioId: string, cuantas: number): Promise<Map<string, number> | null> {
  if (cuantas === 0) return new Map();
  try {
    const { documentos } = await leerCartera(admin, usuarioId, "cobrar");
    return new Map(documentos.map((d) => [d.id, saldoDe(d)]));
  } catch (error) {
    console.error("Negocio: no se pudo leer la cartera para nombrar a los deudores:", error);
    return null;
  }
}
