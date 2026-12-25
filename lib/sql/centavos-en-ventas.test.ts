import assert from "node:assert/strict";
import { test } from "node:test";

import { redondearMonto } from "../finanzas/monedas.ts";
import { baseDePrueba, migracion } from "./base-de-prueba.ts";

/**
 * La v288, contra un Postgres de verdad: la base y la pantalla tienen que
 * redondear igual, o el total que se ve al cargar no es el que se guarda.
 */
test("la base redondea igual que la pantalla, en cada moneda", async () => {
  const db = await baseDePrueba();
  // Solo hace falta la función de redondeo: las otras usan tablas que acá no están.
  const sql = migracion("20261224126000").split(/create or replace function public\.eos_erp_registrar_venta/i)[0];
  await db.exec(sql);

  for (const [monto, moneda] of [
    [13.75, "USD"], [1.005, "USD"], [13.75 / 11, "USD"], [0.67 * 1.5, "USD"], [99.999, "EUR"],
    [13.75, "PYG"], [2500.5, "PYG"], [55000 / 11, "PYG"], [100.4, null], [100.4, " pyg "], [100.456, "usd"],
  ] as const) {
    const { rows } = await db.query<{ r: string }>(
      "select public.eos_redondear_monto_v288($1::numeric, $2) as r", [String(monto), moneda],
    );
    assert.equal(Number(rows[0].r), redondearMonto(monto, moneda), `${monto} ${moneda}`);
  }
});
