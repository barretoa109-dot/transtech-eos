import assert from "node:assert/strict";
import { test } from "node:test";

import { baseDePrueba, comoUsuario, migracion } from "./base-de-prueba.ts";

const ANA = "11111111-1111-4111-8111-111111111111";
const BETO = "22222222-2222-4222-8222-222222222222";

test("v281: cada uno ve, guarda y borra solo sus descartes", async () => {
  const db = await baseDePrueba();
  await db.exec(`insert into auth.users (id) values ('${ANA}'), ('${BETO}')`);
  await db.exec(migracion("20261224110000"));
  await db.exec("grant usage on schema auth to authenticated; grant execute on function auth.uid() to authenticated");

  const guardar = (de: string) =>
    db.query("insert into public.eos_escudo_descartes_v281 (usuario_id, ambito, clave) values ($1, 'personal', 'comision:1')", [de]);
  const contar = async () => (await db.query("select 1 from public.eos_escudo_descartes_v281")).rows.length;

  await db.exec("set session authorization authenticated");
  await comoUsuario(db, ANA);
  await guardar(ANA);
  await assert.rejects(guardar(BETO), /row-level security/);
  assert.equal(await contar(), 1);

  await comoUsuario(db, BETO);
  assert.equal(await contar(), 0);
  await db.query("delete from public.eos_escudo_descartes_v281");
  await comoUsuario(db, ANA);
  assert.equal(await contar(), 1, "Beto no puede borrar lo de Ana");

  await db.exec("set session authorization postgres; set session authorization anon");
  await assert.rejects(contar(), /permission denied/);
  await db.exec("set session authorization postgres");
});
