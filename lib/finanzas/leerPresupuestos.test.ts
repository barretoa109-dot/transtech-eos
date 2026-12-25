import assert from "node:assert/strict";
import { test } from "node:test";

import { leerDetalle, leerPropuesta } from "./leerPresupuestos.ts";
import type { Presupuesto } from "./presupuestosMensuales.ts";

/** Un cliente que contesta con las filas de cada tabla. Solo aplica los filtros de fecha. */
function base(tablas: Record<string, unknown[] | Error>, rpc: unknown = "empresa") {
  const consulta = (tabla: string) => {
    let filas = tablas[tabla] ?? [];
    const filtrar = (f: (fecha: string) => boolean) => {
      if (!(filas instanceof Error)) filas = filas.filter((x) => f((x as { fecha: string }).fecha));
      return q;
    };
    const q: Record<string, unknown> = {
      gt: (_: string, v: string) => filtrar((f) => f > v),
      gte: (_: string, v: string) => filtrar((f) => f >= v),
      lte: (_: string, v: string) => filtrar((f) => f <= v),
      maybeSingle: async () => (filas instanceof Error ? { data: null, error: filas } : { data: filas[0] ?? null, error: null }),
      then: (ok: (r: unknown) => unknown) =>
        Promise.resolve(filas instanceof Error ? { data: null, error: filas } : { data: filas, error: null }).then(ok),
    };
    for (const nombre of ["select", "eq", "neq", "in", "is", "not", "order", "range", "limit"]) q[nombre] = () => q;
    return q;
  };
  return { from: consulta, rpc: async () => ({ data: rpc, error: null }) };
}

const presupuesto = (cambios: Partial<Presupuesto>): Presupuesto => ({
  id: "p", ambito: "negocio", empresa_id: "empresa", nombre: "Presupuesto 2026-12", moneda: "PYG", tipo: "mensual",
  desde: "2026-12-01", hasta: "2026-12-31", estado: "activo", version: 1, ...cambios,
});
const fila = (id: string, clase: string, nombre: string, categoria: string | null, costo: string) => ({
  id, orden: 1, clase, nombre, categoria, cantidad: "1", costo_unitario: costo, origen: "persona", aviso_pct: 80,
});

test("negocio: ventas y compras caen en su partida, la devolución resta y los dólares van aparte", async () => {
  const admin = base({
    eos_empresa_miembros: [{ usuario_id: "u" }],
    eos_erp_ventas: [
      { fecha: "2026-12-05", moneda: "PYG", total: "1000000", condicion: "contado", movimiento_id: "m1", cobros: [] },
      { fecha: "2026-12-06", moneda: "USD", total: "99.5", condicion: "contado", movimiento_id: "m2", cobros: [] },
    ],
    eos_erp_cuenta_movimientos_v107: [
      { fecha: "2026-12-07", moneda: "PYG", monto: "500000", venta_id: "v" },
      { fecha: "2026-12-08", moneda: "PYG", monto: "300000", venta_id: null },
      { fecha: "2026-11-30", moneda: "PYG", monto: "777", venta_id: "v" },
    ],
    eos_movimientos_financieros: [
      { fecha: "2026-12-09", moneda: "PYG", monto: "200000", tipo: "gasto", descripcion: "Alquiler local", categoria: null },
      { fecha: "2026-12-10", moneda: "PYG", monto: "-50000", tipo: "gasto", descripcion: "Devolución alquiler", categoria: null },
      { fecha: "2026-12-30", moneda: "PYG", monto: "999", tipo: "gasto", descripcion: "Alquiler", categoria: null },
    ],
  });
  const sesion = base({
    eos_presupuesto_partidas_v289: [
      fila("v", "ingreso", "Ventas", "ventas", "2000000.00"),
      fila("c", "gasto", "Compras", "compras", "300000.00"),
      fila("a", "gasto", "Alquiler", "vivienda", "200000.00"),
    ],
  });
  const d = await leerDetalle(sesion, () => admin, presupuesto({}), "u", "2026-12-25");
  assert.deepEqual(d.comparado.map((f) => [f.partida_id, f.real, f.estado]), [
    ["v", 1_500_000, "bien"], ["c", 300_000, "cerca"], ["a", 150_000, "bien"],
  ]);
  assert.deepEqual(d.sin_presupuestar, { gasto: 0, ingreso: 0 });
  assert.deepEqual(d.otras_monedas, [{ moneda: "USD", gasto: 0, ingreso: 99.5 }]);
});

test("personal: no toca al service_role, y si falla una lectura no inventa un cero", async () => {
  const admin = () => assert.fail("Personal no usa service_role");
  const personal = presupuesto({ ambito: "personal", empresa_id: null });
  const partidas = [fila("m", "gasto", "Mercado", "mercado", "100.00")];
  const gasto = { fecha: "2026-12-02", moneda: "PYG", monto: "60", tipo: "gasto", descripcion: "Superseis", categoria: null };

  const d = await leerDetalle(
    base({ eos_presupuesto_partidas_v289: partidas, eos_movimientos_financieros: [gasto] }), admin, personal, "u", "2026-12-25",
  );
  assert.equal(d.comparado[0].real, 60);

  for (const tabla of ["eos_movimientos_financieros", "eos_reglas_categoria", "eos_presupuesto_partidas_v289"]) {
    await assert.rejects(
      leerDetalle(base({ eos_presupuesto_partidas_v289: partidas, [tabla]: new Error("caída") }), admin, personal, "u", "2026-12-25"),
    );
  }
});

test("un negocio que solo trabaja en dólares recibe la propuesta en dólares", async () => {
  const mes = (m: string) => [
    { fecha: `${m}-01`, moneda: "USD", monto: "500.5", tipo: "ingreso", descripcion: "Servicio", categoria: null },
    { fecha: `${m}-02`, moneda: "USD", monto: "20.25", tipo: "gasto", descripcion: "Internet", categoria: null },
  ];
  const admin = base({ eos_empresa_miembros: [{ usuario_id: "u" }], eos_movimientos_financieros: [...mes("2026-10"), ...mes("2026-11")] });
  const r = await leerPropuesta(base({}), () => admin, { ambito: "negocio", id: "empresa" }, "2026-12-25");
  assert.equal(r?.moneda, "USD");
  assert.deepEqual(r?.partidas.map((p) => [p.nombre, p.costo_unitario]), [["Servicio", 500.5], ["Servicios", 20.25]]);
});
