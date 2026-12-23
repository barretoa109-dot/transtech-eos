import assert from "node:assert/strict";
import { test } from "node:test";

import { baseDePrueba, migracion } from "./base-de-prueba.ts";

const ANA = "11111111-1111-4111-8111-111111111111";

test("v280: un aviso por vencimiento y etapa, y solo lo toca el servidor", async () => {
  const db = await baseDePrueba();
  await db.exec(`insert into auth.users (id) values ('${ANA}')`);
  await db.exec(migracion("20261224100000"));

  const anotar = (etapa: string) =>
    db.query(
      `insert into public.eos_vencimientos_avisos_v280 (usuario_id, clave, etapa)
       values ($1, 'fijo:1:2026-12-31', $2) on conflict do nothing returning etapa`,
      [ANA, etapa],
    );

  assert.equal((await anotar("7_dias")).rows.length, 1);
  assert.equal((await anotar("7_dias")).rows.length, 0, "la misma etapa no se repite");
  assert.equal((await anotar("hoy")).rows.length, 1, "otra etapa sí");
  await assert.rejects(anotar("ayer"));

  for (const rol of ["anon", "authenticated"]) {
    await db.exec(`set session authorization ${rol}`);
    await assert.rejects(db.query("select * from public.eos_vencimientos_avisos_v280"), /permission denied/, rol);
    await db.exec("set session authorization postgres");
  }
});
