import assert from "node:assert/strict";
import { test } from "node:test";

import { baseDePrueba, migracion } from "./base-de-prueba.ts";

test("v290: una fila por día y moneda, y solo la toca el servidor", async () => {
  const db = await baseDePrueba();
  await db.exec(migracion("20261224132000"));

  const guardar = (fecha: string, moneda: string, valor: number) =>
    db.query(
      `insert into public.eos_cotizaciones_bcp_v290 (fecha, moneda, guaranies) values ($1, $2, $3)
       on conflict (fecha, moneda) do update set guaranies = excluded.guaranies`,
      [fecha, moneda, valor],
    );

  await db.exec("set role service_role");
  await guardar("2026-12-23", "USD", 6197.9);
  await guardar("2026-12-24", "USD", 6190);
  await guardar("2026-12-24", "USD", 6189.21);
  const { rows } = await db.query<{ guaranies: string }>(
    "select guaranies from public.eos_cotizaciones_bcp_v290 order by fecha",
  );
  assert.deepEqual(rows.map((r) => Number(r.guaranies)), [6197.9, 6189.21]);

  await assert.rejects(guardar("2026-12-24", "USD", 0));
  await assert.rejects(guardar("2026-12-24", "PYG", 1));

  for (const rol of ["anon", "authenticated"]) {
    await db.exec(`reset role; set role ${rol}`);
    await assert.rejects(db.query("select * from public.eos_cotizaciones_bcp_v290"), /permission denied/);
  }
});
