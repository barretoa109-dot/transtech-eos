import assert from "node:assert/strict";
import { test } from "node:test";

import type { Deuda } from "./deudas.ts";
import { enMoneda, leerQuedaDelNegocio } from "./leerQuedaPorMes.ts";
import type { EstadoTarjeta } from "./tarjetas.ts";

const HOY = "2026-12-28";
const fijo = (tipo: string, descripcion: string, monto: number, dia: number, moneda = "PYG") => ({ tipo, descripcion, monto, dia, moneda });
const deuda = (cambios: Partial<Deuda>): Deuda => ({
  acreedor: "Banco Itaú", tipo: "prestamo", moneda: "PYG", saldo_declarado: 5_000_000, saldo_declarado_el: HOY,
  cuota_monto: 700_000, cuota_dia: 10, cuotas_totales: 12, cuotas_pagadas: 3, vence_el: null, estado: "al_dia",
  preocupa: false, ...cambios,
});

test("cada compromiso entra una vez, y solo los de esa moneda", () => {
  const r = enMoneda(
    {
      fijos: [fijo("ingreso", "Sueldo", 6_000_000, 1), fijo("gasto", "Alquiler", 1_500_000, 5), fijo("gasto", "Cuota Itaú", 700_000, 10), fijo("gasto", "Hosting", 20, 3, "USD")],
      deudas: [
        deuda({}), // La misma cuota, ya cargada como fijo.
        deuda({ acreedor: "Cooperativa", cuota_monto: 400_000, cuota_dia: 31 }),
        deuda({ acreedor: "Terminada", cuotas_pagadas: 12 }),
      ],
      tarjetas: [{ nombre: "Visa", emisor: "Ueno", moneda: "PYG", cuotas_por_mes: 300_000, proximo_vencimiento: "2027-01-15" } as EstadoTarjeta],
    },
    "PYG",
    HOY,
  );
  assert.deepEqual(r.ingresosFijos, [6_000_000]);
  assert.deepEqual(r.compromisos.map((c) => [c.nombre, c.monto, c.dia]), [
    ["Alquiler", 1_500_000, 5], ["Cuota Itaú", 700_000, 10], ["Cooperativa", 400_000, 31], ["Visa", 300_000, 15],
  ]);
});

/** Un cliente que contesta con las filas de cada tabla, sin aplicar filtros. */
function base(tablas: Record<string, unknown[] | Error>) {
  const consulta = (tabla: string) => {
    const filas = tablas[tabla] ?? [];
    const respuesta = filas instanceof Error ? { data: null, error: filas } : { data: filas, error: null };
    const cadena: unknown = new Proxy({}, {
      get: (_, metodo) =>
        metodo === "then" ? (listo: (r: unknown) => void) => listo(respuesta) : () => cadena,
    });
    return cadena;
  };
  return { from: consulta, rpc: async () => ({ data: "empresa", error: null }) };
}

const NEGOCIO = {
  eos_empresa_miembros: [{ usuario_id: "ana" }],
  eos_erp_ventas: [{ fecha: "2026-11-03", moneda: "PYG", total: 8_000_000, condicion: "contado", movimiento_id: "m1", cobros: [] }],
  eos_erp_compras: [{ fecha: "2026-11-04", moneda: "PYG", total: 3_000_000, condicion: "contado", movimiento_id: "m2", cobros: [] }],
  eos_movimientos_financieros: [{ fecha: "2026-11-05", moneda: "PYG", monto: 1_000_000, tipo: "gasto", descripcion: "Alquiler local" }],
  eos_finanzas_fijos: [{ tipo: "gasto", descripcion: "Alquiler local", monto: 1_000_000, moneda: "PYG", dia_del_mes: 5 }],
};

test("negocio: ventas menos compras y gastos, con el alquiler una sola vez", async () => {
  assert.deepEqual(await leerQuedaDelNegocio(base(NEGOCIO), "empresa", HOY), {
    moneda: "PYG", monto: 4_000_000, entra: 8_000_000, comprometido: 1_000_000, otros_gastos: 3_000_000, meses: 1,
  });
});

test("si falta leer una parte, falla en vez de dar un número de más", async () => {
  await assert.rejects(leerQuedaDelNegocio(base({ ...NEGOCIO, eos_finanzas_deudas: new Error("caída") }), "empresa", HOY));
});
