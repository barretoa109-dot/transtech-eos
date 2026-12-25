import assert from "node:assert/strict";
import { test } from "node:test";

import { baseDePrueba, comoUsuario, migracion } from "./base-de-prueba.ts";

const id = (n: number) => `${String(n).repeat(8)}-1111-4111-8111-111111111111`;
const DUENIO = id(1);
const CONTADOR = id(2);
const VENDEDOR = id(3);
const AJENO = id(4);
const EMPRESA = id(5);

test("v287: cada rol ve y toca solo lo que le corresponde", async () => {
  const db = await baseDePrueba();
  await db.exec(`
    insert into auth.users (id) values ('${DUENIO}'), ('${CONTADOR}'), ('${VENDEDOR}'), ('${AJENO}');
    create table public.eos_empresas (id uuid primary key);
    create table public.eos_empresa_miembros (empresa_id uuid, usuario_id uuid, rol text);
    insert into public.eos_empresas values ('${EMPRESA}');
    insert into public.eos_empresa_miembros values
      ('${EMPRESA}', '${DUENIO}', 'propietario'),
      ('${EMPRESA}', '${CONTADOR}', 'contabilidad'),
      ('${EMPRESA}', '${VENDEDOR}', 'ventas');
  `);
  await db.exec(migracion("20261224125000"));
  await db.exec("grant usage on schema auth to authenticated; grant execute on function auth.uid() to authenticated");

  const guardar = (ambito: string, usuario: string | null, empresa: string | null) =>
    db.query<{ id: string; version: number }>(
      `insert into public.eos_prestamo_ofertas_v287
         (ambito, usuario_id, empresa_id, entidad, moneda, capital, tasa_valor, tasa_tipo, plazo_meses, sistema, primera_cuota)
       values ($1, $2, $3, 'Banco', 'PYG', 10000000, 24, 'TNA', 12, 'frances', '2027-01-31') returning id, version`,
      [ambito, usuario, empresa],
    );
  const ver = async () => (await db.query("select 1 from public.eos_prestamo_ofertas_v287")).rows.length;
  const editar = async () =>
    (await db.query<{ version: number }>("update public.eos_prestamo_ofertas_v287 set entidad = 'Otro' returning version")).rows;
  const borrar = async () => (await db.query("delete from public.eos_prestamo_ofertas_v287 returning id")).rows.length;

  await db.exec("set session authorization authenticated");
  await comoUsuario(db, DUENIO);
  await guardar("personal", DUENIO, null);
  await guardar("negocio", null, EMPRESA);
  assert.equal(await ver(), 2);
  await assert.rejects(guardar("personal", AJENO, null), /row-level security/);
  await assert.rejects(guardar("negocio", DUENIO, EMPRESA), /duenio/);
  await assert.rejects(guardar("personal", DUENIO, EMPRESA), /duenio/);
  assert.deepEqual((await editar()).map((f) => f.version), [2, 2], "la versión la sube la base");
  await assert.rejects(
    db.query("update public.eos_prestamo_ofertas_v287 set usuario_id = $1", [AJENO]),
    /permission denied/,
  );

  await comoUsuario(db, CONTADOR);
  assert.equal(await ver(), 1, "contabilidad ve la del negocio y no la personal");
  assert.equal((await editar()).length, 0);
  assert.equal(await borrar(), 0);
  await assert.rejects(guardar("negocio", null, EMPRESA), /row-level security/);

  for (const sinPermiso of [VENDEDOR, AJENO]) {
    await comoUsuario(db, sinPermiso);
    assert.equal(await ver(), 0);
    assert.equal(await borrar(), 0);
    await assert.rejects(guardar("negocio", null, EMPRESA), /row-level security/);
  }

  await assert.rejects(
    db.query("insert into public.eos_tasas_tope_v287 (mes, moneda, tope_anual, fuente) values ('2026-12-01', 'PYG', 27.22, 'BCP')"),
    /permission denied/,
  );

  await db.exec("set session authorization postgres; set session authorization anon");
  await assert.rejects(ver(), /permission denied/);
  await db.exec("set session authorization postgres");
});
