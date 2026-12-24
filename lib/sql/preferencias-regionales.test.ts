import assert from "node:assert/strict";
import { test } from "node:test";

import { baseDePrueba, comoUsuario, migracion } from "./base-de-prueba.ts";

const ANA = "11111111-1111-4111-8111-111111111111";
const BETO = "22222222-2222-4222-8222-222222222222";
const TABLA = "public.eos_preferencias_regionales_v286";

test("v286: cada uno ve y cambia solo sus preferencias", async () => {
  const db = await baseDePrueba();
  await db.exec(`insert into auth.users (id) values ('${ANA}'), ('${BETO}')`);
  // En una transacción, como la aplica Supabase: si no, los `set local` no valen.
  await db.exec(`begin; ${migracion("20261224124000")} commit;`);
  await db.exec("grant usage on schema auth to authenticated; grant execute on function auth.uid() to authenticated");

  const crear = (de: string, idioma: string | null = "en") =>
    db.query(`insert into ${TABLA} (usuario_id, idioma) values ($1, $2)`, [de, idioma]);
  const ver = async () => (await db.query<{ idioma: string; formato: string; version: number }>(`select * from ${TABLA}`)).rows;

  await db.exec("set session authorization authenticated");
  await comoUsuario(db, ANA);
  await assert.rejects(crear(ANA, "fr"), /check constraint/);
  await crear(ANA);
  await assert.rejects(crear(ANA), /duplicate key/);
  await assert.rejects(crear(BETO), /row-level security/);
  const [fila] = await ver();
  assert.deepEqual([fila.idioma, fila.formato, fila.version], ["en", "es-PY", 1]);

  await comoUsuario(db, BETO);
  assert.equal((await ver()).length, 0);
  await db.query(`update ${TABLA} set idioma = 'pt'`);
  await comoUsuario(db, ANA);
  assert.equal((await ver())[0].idioma, "en", "Beto no puede cambiar lo de Ana");
  await assert.rejects(db.query(`update ${TABLA} set usuario_id = $1`, [BETO]), /row-level security/);
  await assert.rejects(db.query(`delete from ${TABLA}`), /permission denied/);

  await db.exec("set session authorization postgres; set session authorization anon");
  await assert.rejects(ver(), /permission denied/);

  await db.exec("set session authorization postgres");
  await db.query("delete from auth.users where id = $1", [ANA]);
  assert.equal((await ver()).length, 0, "al borrar la cuenta se van sus preferencias");
});
