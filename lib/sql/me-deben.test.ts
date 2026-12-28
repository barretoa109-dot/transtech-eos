import assert from "node:assert/strict";
import { test } from "node:test";

import { baseDePrueba, comoUsuario, migracion } from "./base-de-prueba.ts";

const id = (n: number) => `${String(n).repeat(8)}-1111-4111-8111-111111111111`;
const [ANA, BETO] = [id(1), id(2)];

test("v293: cobrar baja el saldo, no cobra de más ni dos veces, y cada uno ve lo suyo", async () => {
  const db = await baseDePrueba();
  await db.exec(`
    insert into auth.users (id) values ('${ANA}'), ('${BETO}');
    create table public.eos_movimientos_financieros (
      id uuid primary key default gen_random_uuid(), usuario_id uuid, tipo text, monto numeric, moneda text,
      descripcion text, categoria text, fecha date, origen text, ambito text, metadata jsonb
    );
  `);
  await db.exec(migracion("20261224135000"));
  await db.exec("grant usage on schema auth to authenticated; grant execute on function auth.uid() to authenticated");
  await db.exec("set session authorization authenticated");
  await comoUsuario(db, ANA);

  const deuda = (
    await db.query<{ id: string }>(
      "insert into public.eos_me_deben_v293 (nombre, monto, fecha) values ('Juan', 500000, '2026-12-01') returning id",
    )
  ).rows[0].id;
  const cobrar = async (pago: string, monto: number, anotar = true) =>
    (
      await db.query<{ r: { saldo: number; repetido: boolean } }>(
        "select public.eos_me_deben_cobrar_v293($1, $2, $3, '2026-12-20', $4) r",
        [pago, deuda, monto, anotar],
      )
    ).rows[0].r;
  const ingresos = async () => {
    await db.exec("set session authorization postgres");
    const { rows } = await db.query<{ monto: string; usuario_id: string }>("select monto, usuario_id from public.eos_movimientos_financieros");
    await db.exec("set session authorization authenticated");
    return rows.map((r) => [Number(r.monto), r.usuario_id]);
  };

  assert.equal((await cobrar(id(5), 200000)).saldo, 300000);
  const otraVez = await cobrar(id(5), 200000);
  assert.deepEqual([otraVez.saldo, otraVez.repetido], [300000, true]);
  assert.deepEqual(await ingresos(), [[200000, ANA]]);

  await assert.rejects(cobrar(id(6), 300001), /EXCEDE_SALDO/);
  await assert.rejects(cobrar(id(6), 0), /MONTO_INVALIDO/);
  assert.equal((await cobrar(id(6), 100000, false)).saldo, 200000);
  assert.equal((await ingresos()).length, 1);

  await assert.rejects(db.exec("update public.eos_me_deben_v293 set monto = 299999"), /YA_COBRADO/);
  await assert.rejects(db.exec("update public.eos_me_deben_v293 set moneda = 'USD'"), /YA_COBRADO/);
  await db.exec("update public.eos_me_deben_v293 set monto = 300000");

  // Los pagos solo se escriben con las funciones.
  await assert.rejects(db.exec("delete from public.eos_me_deben_pagos_v293"), /permission denied/);

  await comoUsuario(db, BETO);
  assert.equal((await db.query("select 1 from public.eos_me_deben_v293")).rows.length, 0);
  assert.equal((await db.query("select 1 from public.eos_me_deben_pagos_v293")).rows.length, 0);
  await assert.rejects(cobrar(id(7), 1), /NO_EXISTE/);
  await assert.rejects(db.query("select public.eos_me_deben_deshacer_v293($1)", [id(5)]), /NO_EXISTE/);
  await assert.rejects(
    db.exec(`insert into public.eos_me_deben_v293 (usuario_id, nombre, monto, fecha) values ('${ANA}', 'x', 1, '2026-12-01')`),
    /permission denied/,
  );

  await comoUsuario(db, ANA);
  await db.query("select public.eos_me_deben_deshacer_v293($1)", [id(5)]);
  assert.deepEqual(await ingresos(), []);
  assert.equal((await db.query("select 1 from public.eos_me_deben_pagos_v293")).rows.length, 1);
});
