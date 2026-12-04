import { formatearMonto } from "../finanzas/formato.ts";

/**
 * El primer "ajá" del negocio: qué tarjeta mostrarle a quien acaba de anotar
 * su primer dato (04/12/2026).
 *
 * ============================================================
 * QUÉ BUSCA
 * ============================================================
 *
 * Quien anota su primera venta recibía una frase ("La venta quedó
 * registrada") y nada más. No veía lo que ganó: que contarlo en una frase
 * actualizó la plata, el stock y lo que le deben a la vez. Esa tarjeta lo
 * muestra, con datos reales de lo que acaba de pasar.
 *
 * ============================================================
 * REGLAS (cada una existe por un número falso que evita)
 * ============================================================
 *
 *  - SE DECIDE CON LOS DATOS, NO CON LA ACCIÓN. Que el chat haya recibido
 *    `REGISTRAR_VENTA` no prueba que la venta exista: la tarjeta solo sale si
 *    hay exactamente UNA venta vigente y es de los últimos minutos.
 *  - CAJA SOLO SI ENTRÓ PLATA. Una venta a crédito no mueve la caja: dice "Te
 *    deben", no "Entró a tu caja".
 *  - STOCK = LO QUE QUEDA, NO "ANTES → DESPUÉS". La venta descuenta el stock en
 *    la misma operación (v69), así que el valor leído después es el actual;
 *    un "antes" sería una resta hecha acá, y acá no se resta nada.
 *  - STOCK NEGATIVO SE DICE. Quien vende antes de cargar cuánto tenía queda en
 *    negativo; mostrarlo como "quedan -3" sin explicar sería confuso.
 *  - SIN DATO, SIN LÍNEA. Un negocio que no controla stock no ve línea de stock.
 *  - El resto de los primeros datos (producto, compra, contacto, stock) tienen
 *    una versión corta: confirma lo anotado y dice qué sigue. No lee nada nuevo.
 *    El gasto fijo NO la tiene: desde el chat no se sabe si es personal o del
 *    negocio, y "contame tu primera venta" a una persona sería un error.
 */

export type VentaAja = {
  id: string;
  fecha: string;
  moneda: string | null;
  total: number;
  condicion: string;
  estado: string;
  movimiento_id: string | null;
  creado_en?: string | null;
  items: { producto_id: string | null; descripcion: string; cantidad: number }[];
};

export type ProductoAja = {
  id: string;
  nombre: string;
  stock_actual: number;
  controla_stock: boolean;
};

export type FilaAja = { etiqueta: string; valor: string; tono?: "alerta" };

export type TarjetaAja =
  | { tipo: "venta"; titulo: string; filas: FilaAja[]; cierre: string }
  | { tipo: "corto"; titulo: string; texto: string };

/** Cuánto vale "recién": pasado esto, la venta no es la que se acaba de anotar. */
const MINUTOS_DE_RECIEN = 10;

/** Los primeros datos que tienen versión corta. */
export const ACCIONES_CORTAS: Record<string, { titulo: string; texto: string }> = {
  CREAR_PRODUCTO: {
    titulo: "Producto anotado",
    texto: "Ya está en tu catálogo. Contame tu primera venta y te muestro cuánto vendés hoy, este mes y cuánto te deben.",
  },
  ACTUALIZAR_PRODUCTO: {
    titulo: "Producto actualizado",
    texto: "Ya está en tu catálogo. Contame tu primera venta y te muestro cuánto vendés hoy, este mes y cuánto te deben.",
  },
  REGISTRAR_COMPRA: {
    titulo: "Compra anotada",
    texto: "El stock ya subió. Contame tu primera venta y te muestro cuánto vendés hoy, este mes y cuánto te deben.",
  },
  AJUSTAR_STOCK: {
    titulo: "Stock ajustado",
    texto: "Quedó como me dijiste. Contame tu primera venta y te muestro cuánto vendés hoy, este mes y cuánto te deben.",
  },
  CREAR_CONTACTO: {
    titulo: "Contacto guardado",
    texto: "Ya lo tenés en tu agenda. Contame tu primera venta y te muestro cuánto vendés hoy, este mes y cuánto te deben.",
  },
};

/** ¿Vale la pena consultar datos para esta acción? Si no, ni se piden. */
export function esAccionDeAja(accion: string | undefined): boolean {
  return accion === "REGISTRAR_VENTA" || (accion !== undefined && accion in ACCIONES_CORTAS);
}

export function decidirAja(datos: {
  accion: string | undefined;
  ventas: VentaAja[];
  productos: ProductoAja[];
  ahora: Date;
}): TarjetaAja | null {
  const { accion, ventas, productos, ahora } = datos;
  if (!esAccionDeAja(accion)) return null;

  const vigentes = ventas.filter((v) => v.estado !== "anulada");

  // Versión corta: solo para quien todavía no vendió nada.
  if (accion !== "REGISTRAR_VENTA") {
    if (vigentes.length > 0) return null;
    const corta = ACCIONES_CORTAS[accion as string];
    return { tipo: "corto", titulo: corta.titulo, texto: corta.texto };
  }

  // La primera venta: exactamente una, y de hace un rato, no de hace un mes.
  if (vigentes.length !== 1) return null;
  const venta = vigentes[0];

  const cuando = venta.creado_en ? Date.parse(venta.creado_en) : NaN;
  if (!Number.isFinite(cuando) || ahora.getTime() - cuando > MINUTOS_DE_RECIEN * 60_000) return null;

  const moneda = (venta.moneda || "PYG").toUpperCase();
  const total = Number(venta.total ?? 0);
  const filas: FilaAja[] = [{ etiqueta: "Esta venta", valor: formatearMonto(total, moneda) }];

  if (venta.condicion === "credito") {
    filas.push({ etiqueta: "Te deben", valor: formatearMonto(total, moneda) });
  } else if (venta.movimiento_id) {
    // Solo si de verdad se generó el ingreso: sin movimiento no entró nada.
    filas.push({ etiqueta: "Entró a tu caja", valor: formatearMonto(total, moneda) });
  }

  // Hasta dos productos, sin repetir, y solo los que controlan stock.
  const vistos = new Set<string>();
  for (const item of venta.items) {
    if (!item.producto_id || vistos.has(item.producto_id) || vistos.size >= 2) continue;
    const producto = productos.find((p) => p.id === item.producto_id);
    if (!producto || !producto.controla_stock) continue;
    vistos.add(producto.id);

    const quedan = Number(producto.stock_actual ?? 0);
    filas.push(
      quedan < 0
        ? {
            etiqueta: producto.nombre,
            valor: `stock en ${quedan}: revisá cuántas unidades tenés cargadas`,
            tono: "alerta",
          }
        : { etiqueta: `Stock de ${producto.nombre}`, valor: `quedan ${quedan}` },
    );
  }

  return {
    tipo: "venta",
    titulo: "Tu primera venta quedó anotada",
    filas,
    cierre: "Cada venta que me cuentes actualiza esto sola.",
  };
}
