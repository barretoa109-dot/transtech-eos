import assert from "node:assert/strict";
import { test } from "node:test";

import { baseDePrueba, comoUsuario, migracion } from "./base-de-prueba.ts";

type Estado = { total: number; anotado: boolean; posicion: number | null; codigo: string | null; invitados: number };

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

test("v282: la fila, las invitaciones y quién puede qué", async () => {
  const db = await baseDePrueba();
  await db.exec(`insert into auth.users (id) select ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid from generate_series(1, 30) n`);
  await db.exec(migracion("20261224120000"));

  const llamar = async (n: number | null, sql: string, args: unknown[] = []) => {
    await comoUsuario(db, n === null ? null : id(n));
    return (await db.query<{ e: Estado }>(`select ${sql} as e`, args)).rows[0].e;
  };
  const unir = (n: number, codigo: string | null = null) => llamar(n, "public.eos_pay_lista_unirme_v282($1)", [codigo]);
  const ver = (n: number) => llamar(n, "public.eos_pay_lista_estado_v282()");

  assert.deepEqual(await ver(1).then((e) => [e.total, e.anotado, e.posicion]), [0, false, null]);
  for (let n = 1; n <= 20; n += 1) await unir(n);

  const antes = await ver(20);
  assert.deepEqual([antes.total, antes.posicion, antes.invitados], [20, 20, 0]);

  const traido = await unir(21, ` ${antes.codigo!.toLowerCase()} `);
  assert.equal(traido.posicion, 21, "el invitado entra último");
  const despues = await ver(20);
  assert.deepEqual([despues.posicion, despues.invitados], [11, 1], "20 menos 10 empata con el 10, que llegó antes");

  await unir(21, (await ver(5)).codigo);
  assert.equal((await ver(5)).invitados, 0, "volver a anotarse no cambia quién invitó");
  assert.equal((await ver(21)).total, 21);

  const propio = (await ver(20)).codigo;
  await llamar(20, "public.eos_pay_lista_salir_v282()");
  assert.equal((await unir(20, propio)).anotado, true, "un código que ya no existe no impide anotarse");
  await unir(22, "NOEXISTE");
  assert.equal((await ver(22)).anotado, true);

  await db.query("delete from auth.users where id = $1", [id(21)]);
  assert.equal((await ver(20)).invitados, 0, "una cuenta borrada deja de contar");

  await assert.rejects(llamar(null, "public.eos_pay_lista_unirme_v282(null)"), /Sin sesión/);

  for (const rol of ["anon", "authenticated"]) {
    await db.exec(`set session authorization ${rol}`);
    await assert.rejects(db.query("select * from public.eos_pay_lista_v282"), /permission denied/, rol);
    await assert.rejects(db.query("select public.eos_pay_lista_total_v282()"), /permission denied/, rol);
    if (rol === "anon") await assert.rejects(db.query("select public.eos_pay_lista_estado_v282()"), /permission denied/);
    else await db.query("select public.eos_pay_lista_estado_v282()");
    await db.exec("set session authorization postgres");
  }
});

test("v285: un invitado suma recién cuando confirma su correo", async () => {
  const db = await baseDePrueba();
  await db.exec(`
    alter table auth.users add column email_confirmed_at timestamptz;
    insert into auth.users (id) select ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid from generate_series(1, 13) n;
  `);
  await db.exec(migracion("20261224120000"));
  await db.exec(migracion("20261224123000"));

  const llamar = async (n: number, sql: string, args: unknown[] = []) => {
    await comoUsuario(db, id(n));
    return (await db.query<{ e: Estado }>(`select ${sql} as e`, args)).rows[0].e;
  };
  for (let n = 1; n <= 12; n += 1) await llamar(n, "public.eos_pay_lista_unirme_v282(null)");
  const ver = () => llamar(12, "public.eos_pay_lista_estado_v282()");
  await llamar(13, "public.eos_pay_lista_unirme_v282($1)", [(await ver()).codigo]);

  const sinConfirmar = await ver();
  assert.deepEqual([sinConfirmar.total, sinConfirmar.invitados, sinConfirmar.posicion], [13, 0, 12]);

  await db.query("update auth.users set email_confirmed_at = now() where id = $1", [id(13)]);
  const confirmado = await ver();
  assert.deepEqual([confirmado.total, confirmado.invitados, confirmado.posicion], [13, 1, 3], "12 menos 10 empata con el 2, que llegó antes");

  await db.exec("set session authorization anon");
  await assert.rejects(db.query("select public.eos_pay_lista_estado_v282()"), /permission denied/);
  await db.exec("set session authorization postgres");
});
