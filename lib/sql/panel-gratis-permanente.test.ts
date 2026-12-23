import assert from "node:assert/strict";
import { test } from "node:test";

import type { PGlite } from "@electric-sql/pglite";

import { baseDePrueba, migracion } from "./base-de-prueba.ts";

/**
 * El panel de la plata es gratis para siempre (v279), contra un Postgres de verdad.
 *
 * El caso que rompió: la prueba de un mes (v264) deja `dashboard` con
 * vencimiento, y al día 31 la cuenta Gratis perdía el panel que le prometimos.
 */

const ANA = "11111111-1111-4111-8111-111111111111";
const BETO = "22222222-2222-4222-8222-222222222222";
const NADIE = "33333333-3333-4333-8333-333333333333";

async function base(): Promise<PGlite> {
  const db = await baseDePrueba();
  await db.exec(`
    insert into auth.users (id) values ('${ANA}'), ('${BETO}');
    create table public.eos_modulos (
      codigo text primary key, nombre text, activo boolean not null default true, orden integer default 0);
    insert into public.eos_modulos (codigo, nombre) values ('dashboard', 'Panel'), ('alertas', 'Avisos'), ('erp', 'ERP');
    create table public.eos_usuario_modulos (
      usuario_id uuid, modulo_codigo text, estado text default 'activo',
      vencimiento timestamptz, origen text, unique (usuario_id, modulo_codigo));
    create table public.eos_empresa_miembros (empresa_id uuid, usuario_id uuid, rol text, activa boolean);
  `);
  await db.exec(migracion("20261201101000"));
  return db;
}

async function tiene(db: PGlite, usuario: string, modulo: string): Promise<boolean> {
  const r = await db.query<{ t: boolean }>("select public.eos_tiene_modulo($1, $2) as t", [usuario, modulo]);
  return r.rows[0].t;
}

async function lista(db: PGlite, usuario: string) {
  const r = await db.query<{ codigo: string; vencimiento: Date | null; origen: string }>(
    "select codigo, vencimiento, origen from public.eos_modulos_de_usuario($1)",
    [usuario],
  );
  return r.rows;
}

test("al vencer la prueba, el panel sigue y lo pago se apaga", async () => {
  const db = await base();
  await db.exec(`
    insert into public.eos_usuario_modulos values
      ('${ANA}', 'dashboard', 'activo', now() - interval '1 day', 'prueba'),
      ('${ANA}', 'alertas', 'activo', now() - interval '1 day', 'prueba')`);

  assert.equal(await tiene(db, ANA, "dashboard"), true);
  assert.equal(await tiene(db, ANA, "alertas"), false);
  assert.deepEqual(await lista(db, ANA), [{ codigo: "dashboard", vencimiento: null, origen: "cortesia" }]);
});

test("también lo tiene quien no tiene ninguna fila", async () => {
  const db = await base();
  assert.equal(await tiene(db, BETO, "dashboard"), true);
  assert.equal(await tiene(db, BETO, "erp"), false);
});

test("con un plan vigente se ve una sola vez, con el vencimiento del plan", async () => {
  const db = await base();
  await db.exec(`insert into public.eos_usuario_modulos values
    ('${ANA}', 'dashboard', 'activo', now() + interval '10 days', 'pago')`);
  const filas = await lista(db, ANA);
  assert.equal(filas.length, 1);
  assert.equal(filas[0].origen, "pago");
  assert.ok(filas[0].vencimiento);
});

test("un invitado ve el panel de la empresa una sola vez", async () => {
  const db = await base();
  await db.exec(`
    insert into public.eos_usuario_modulos values
      ('${ANA}', 'dashboard', 'activo', null, 'pago'), ('${ANA}', 'erp', 'activo', null, 'pago');
    insert into public.eos_empresa_miembros values
      ('${NADIE}', '${ANA}', 'propietario', true), ('${NADIE}', '${BETO}', 'vendedor', true)`);
  assert.deepEqual(
    (await lista(db, BETO)).map((f) => [f.codigo, f.origen]),
    [["dashboard", "empresa"], ["erp", "empresa"]],
  );
});

test("no abre nada a un id que no es una cuenta, ni si el módulo está apagado", async () => {
  const db = await base();
  assert.equal(await tiene(db, NADIE, "dashboard"), false);
  await db.exec("update public.eos_modulos set activo = false where codigo = 'dashboard'");
  assert.equal(await tiene(db, ANA, "dashboard"), false);
  assert.deepEqual(await lista(db, ANA), []);
});
