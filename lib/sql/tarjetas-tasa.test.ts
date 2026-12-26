import assert from "node:assert/strict";
import { test } from "node:test";

import { baseDePrueba, migracion } from "./base-de-prueba.ts";

test("v291: la tasa nace vacía, acepta la declarada y rechaza una imposible", async () => {
  const db = await baseDePrueba();
  await db.exec(`
    create table public.eos_finanzas_tarjetas (id int primary key);
    insert into public.eos_finanzas_tarjetas values (1);
  `);
  await db.exec(migracion("20261224133000"));
  // Correrla dos veces no rompe nada.
  await db.exec(migracion("20261224133000"));

  const tasa = async () => (await db.query<{ tasa_anual: string | null }>("select tasa_anual from public.eos_finanzas_tarjetas")).rows[0].tasa_anual;
  assert.equal(await tasa(), null);
  await db.exec("update public.eos_finanzas_tarjetas set tasa_anual = 45.5");
  assert.equal(Number(await tasa()), 45.5);
  await assert.rejects(db.exec("update public.eos_finanzas_tarjetas set tasa_anual = 501"), /tasa_razonable/);
});
