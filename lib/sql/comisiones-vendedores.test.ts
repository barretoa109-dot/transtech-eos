import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";

import type { PGlite } from "@electric-sql/pglite";

import { baseDePrueba, migracion } from "./base-de-prueba.ts";

/** Comisión de los vendedores (v294): cuánto, de qué pagos y en qué mes. */

type Mes = { mes: string; comision: Record<string, number>; pagos: number; sin_neto: number };
type Extra = { neto?: number | null; moneda?: string; periodicidad?: string; anulado?: string; entorno?: string };

describe("v294: comisión de los vendedores", () => {
  let db: PGlite;
  let vendedor: string;
  let cobro = 0;

  beforeEach(async () => {
    db = await baseDePrueba();
    await db.exec(`
      create table public.solicitudes_pago (
        id uuid primary key, usuario_id uuid, estado text, monto bigint, moneda text, proveedor text,
        plan_codigo text, periodicidad text, pagado_at timestamptz, metadata jsonb
      );
      create table public.subscription_events (id uuid, provider text, event_type text, user_id uuid, payload jsonb, received_at timestamptz);
      create table public.eos_productos_tienda (product_id text, source text, paquete text, periodicidad text, entorno text);
    `);
    await db.exec(migracion("20261224134000"));
    await db.exec(migracion("20261224140000"));
    const r = await db.query<{ id: string }>(
      "insert into public.eos_vendedores (nombre, correo, codigo, desde) values ('Ana', 'ana@v.com', 'ana', '2025-01-10') returning id");
    vendedor = r.rows[0].id;
  });

  async function venta(cliente: string, pagado: string, x: Extra = {}) {
    cobro += 1;
    await db.query(
      `insert into public.eos_ventas_referidas
        (vendedor_id, cliente_ref, proveedor, cobro_id, periodicidad, monto, neto, moneda, pagado_en, estado, anulado_en, entorno)
       values ($1, $2, 'transferencia', $3, $4, 100000, $5, $6, $7, $8, $9, $10)`,
      [vendedor, cliente, String(cobro), x.periodicidad ?? "mensual", x.neto === undefined ? 100_000 : x.neto, x.moneda ?? "PYG",
        pagado, x.anulado ? "anulada" : "acreditada", x.anulado ?? null, x.entorno ?? "production"]);
  }
  /** Muchos clientes de una vez, todos el mismo día. */
  async function clientes(cantidad: number, pagado: string, prefijo = "c") {
    await db.query(
      `insert into public.eos_ventas_referidas (vendedor_id, cliente_ref, proveedor, cobro_id, periodicidad, monto, neto, moneda, pagado_en)
       select $1, $2 || n, 'transferencia', $2 || $3 || n, 'mensual', 1000, 1000, 'PYG', $3::timestamptz from generate_series(1, $4::int) n`,
      [vendedor, prefijo, pagado, cantidad]);
  }
  async function leer() {
    const r = await db.query<{ porcentaje: number; clientes_al_dia: number; meses: Mes[] }>(
      "select * from public.eos_comisiones_vendedores_v294($1)", [vendedor]);
    return r.rows[0];
  }
  const mes = async (m: string) => (await leer()).meses.find((x) => x.mes === m);

  test("sin ventas: 15% y ningún mes", async () => {
    assert.deepEqual(await leer().then((f) => [f.porcentaje, f.clientes_al_dia, f.meses]), [15, 0, []]);
  });

  test("15% de lo que llega, por moneda, con el mes de Asunción y sin lo de prueba", async () => {
    await venta("a", "2025-02-10T12:00:00Z");
    await venta("b", "2025-03-01T01:00:00Z", { neto: 17.65, moneda: "USD" });
    await venta("c", "2025-02-11T12:00:00Z", { entorno: "sandbox" });
    assert.deepEqual(await leer().then((f) => f.meses), [{ mes: "2025-02", comision: { PYG: 15000, USD: 2.65 }, pagos: 2, sin_neto: 0 }]);
  });

  test("sin saber la tarifa no se inventa la comisión: se avisa", async () => {
    await venta("a", "2025-02-10T12:00:00Z", { neto: null });
    assert.deepEqual(await mes("2025-02"), { mes: "2025-02", comision: {}, pagos: 1, sin_neto: 1 });
  });

  test("las renovaciones cuentan 12 meses por cliente", async () => {
    for (let i = 0; i < 14; i += 1) await venta("a", new Date(Date.UTC(2025, 1 + i, 10, 12)).toISOString());
    const { meses } = await leer();
    assert.equal(meses.length, 12);
    assert.deepEqual([meses[0].mes, meses[11].mes], ["2026-01", "2025-02"]);
  });

  test("el plan anual comisiona una vez, aunque renueve un día antes", async () => {
    await venta("a", "2025-02-10T12:00:00Z", { periodicidad: "anual" });
    await venta("a", "2026-02-09T12:00:00Z", { periodicidad: "anual" });
    assert.deepEqual((await leer()).meses.map((m) => m.mes), ["2025-02"]);
  });

  test("con 100 clientes al día pasa a 25% recién en el mes 4", async () => {
    await clientes(100, "2025-03-20T12:00:00Z");
    await venta("x", "2025-04-09T12:00:00Z");
    await venta("y", "2025-04-10T12:00:00Z");
    // 100 × 150 en marzo; en abril, un pago antes del día 10 al 15% y otro al 25%.
    assert.equal((await mes("2025-03"))?.comision.PYG, 15_000);
    assert.equal((await mes("2025-04"))?.comision.PYG, 40_000);
    assert.equal((await leer()).porcentaje, 25);
  });

  test("quien llega a 100 después del mes 4 sube desde ese pago, y no baja", async () => {
    await clientes(99, "2025-06-01T12:00:00Z");
    assert.equal((await leer()).porcentaje, 15);
    await venta("x", "2025-06-02T12:00:00Z");
    assert.equal((await mes("2025-06"))?.comision.PYG, 99 * 150 + 25_000);
    await venta("x", "2025-12-02T12:00:00Z");
    assert.equal((await mes("2025-12"))?.comision.PYG, 25_000);
  });

  test("100 que pagaron en épocas distintas no son 100 a la vez", async () => {
    await clientes(60, "2025-05-01T12:00:00Z", "a");
    await clientes(60, "2025-08-01T12:00:00Z", "b");
    assert.equal((await leer()).porcentaje, 15);
  });

  test("una devolución se descuenta en su mes y no cambia el cerrado", async () => {
    await venta("a", "2025-02-10T12:00:00Z", { anulado: "2025-03-05T12:00:00Z" });
    await venta("b", "2025-02-12T12:00:00Z", { anulado: "2025-02-20T12:00:00Z" });
    assert.equal((await mes("2025-02"))?.comision.PYG, 15_000);
    assert.equal((await mes("2025-03"))?.comision.PYG, -15_000);
  });

  test("nadie del lado cliente puede leerla", async () => {
    await db.exec("set role authenticated");
    await assert.rejects(db.query("select * from public.eos_comisiones_vendedores_v294()"), /permission denied/);
    await db.exec("reset role");
  });
});
