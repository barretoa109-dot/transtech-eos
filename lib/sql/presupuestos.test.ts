import assert from "node:assert/strict";
import { test } from "node:test";

import { baseDePrueba, comoUsuario, migracion } from "./base-de-prueba.ts";

const id = (n: number) => `${String(n).repeat(8)}-1111-4111-8111-111111111111`;
const DUENIO = id(1);
const CONTADOR = id(2);
const VENDEDOR = id(3);
const AJENO = id(4);
const EMPRESA = id(5);
const LECTOR = id(6);

test("v289: roles, versión y lotes de presupuestos", async () => {
  const db = await baseDePrueba();
  await db.exec(`
    insert into auth.users (id) values ('${DUENIO}'), ('${CONTADOR}'), ('${VENDEDOR}'), ('${AJENO}'), ('${LECTOR}');
    create table public.eos_empresas (id uuid primary key);
    create table public.eos_empresa_miembros (empresa_id uuid, usuario_id uuid, rol text);
    insert into public.eos_empresas values ('${EMPRESA}');
    insert into public.eos_empresa_miembros values
      ('${EMPRESA}', '${DUENIO}', 'propietario'),
      ('${EMPRESA}', '${CONTADOR}', 'contabilidad'),
      ('${EMPRESA}', '${LECTOR}', 'solo_lectura'),
      ('${EMPRESA}', '${VENDEDOR}', 'ventas');
  `);
  await db.exec(migracion("20261224131000"));
  await db.exec("grant usage on schema auth to authenticated; grant execute on function auth.uid() to authenticated");

  const crear = async (empresa: string | null, mes: string, partidas: object[] = []) =>
    (await db.query<{ id: string }>(
      "select public.eos_presupuesto_crear_v289('Presupuesto', $1, 'PYG', $2, 'borrador', $3) as id",
      [empresa, mes, JSON.stringify(partidas)],
    )).rows[0].id;
  const cambiar = async (presupuesto: string, version: number, accion: string, partidas: object[] = []) =>
    (await db.query<{ v: number }>("select public.eos_presupuesto_cambiar_v289($1, $2, $3, $4) as v", [
      presupuesto, version, accion, JSON.stringify(partidas),
    ])).rows[0].v;
  type P = { id: string; nombre: string; categoria: string | null; costo_unitario: string; origen: string; orden: number };
  const partidasDe = async (presupuesto: string) =>
    (await db.query<P>("select * from public.eos_presupuesto_partidas_v289 where presupuesto_id = $1 order by orden", [presupuesto])).rows;
  const cabecera = async (presupuesto: string) =>
    (await db.query<{ estado: string; version: number; desde: string; hasta: string }>(
      "select estado, version, desde::text, hasta::text from public.eos_presupuestos_v289 where id = $1", [presupuesto],
    )).rows[0];
  const ver = async () => (await db.query("select 1 from public.eos_presupuestos_v289")).rows.length;
  const gasto = (nombre: string, categoria: string | null, costo_unitario: number) => ({ clase: "gasto", nombre, categoria, costo_unitario });

  await db.exec("set session authorization authenticated");
  await comoUsuario(db, DUENIO);
  const personal = await crear(null, "2028-02-01", [{ ...gasto("Mercado", "mercado", 100), origen: "propuesto" }, gasto("Netflix", null, 5)]);
  const negocio = await crear(EMPRESA, "2027-01-01", [gasto("Compras", "compras", 100)]);
  let c = await cabecera(personal);
  assert.deepEqual([c.estado, c.desde, c.hasta], ["borrador", "2028-02-01", "2028-02-29"]);
  await assert.rejects(crear(null, "2028-02-01"), /mes_personal/, "uno por mes");

  // La versión: activar la sube, y con la vieja no se pisa nada.
  assert.equal(await cambiar(personal, c.version, "activar"), c.version + 1);
  await assert.rejects(cambiar(personal, c.version, "sumar", [gasto("Tarde", null, 1)]), /version_vieja/);
  c = await cabecera(personal);
  assert.equal(c.estado, "activo");

  // Cambiar toca solo lo que viene; un lote con algo malo no entra ni mueve la versión.
  const [mercado, netflix] = await partidasDe(personal);
  await cambiar(personal, c.version, "cambiar", [{ id: mercado.id, costo_unitario: 150 }]);
  const cambiada = (await partidasDe(personal))[0];
  assert.deepEqual([cambiada.categoria, Number(cambiada.costo_unitario), cambiada.origen], ["mercado", 150, "persona"]);
  c = await cabecera(personal);
  const ajena = (await partidasDe(negocio))[0].id;
  await assert.rejects(cambiar(personal, c.version, "cambiar", [{ id: mercado.id, costo_unitario: 1 }, { id: ajena, costo_unitario: 1 }]), /partida_no_encontrada/);
  await assert.rejects(cambiar(personal, c.version, "sumar", [gasto("Nueva", null, 1), gasto("NETFLIX", null, 1)]), /duplicate key/);
  await assert.rejects(cambiar(personal, c.version, "sumar", [gasto("Súper", "mercado", 1)]), /duplicate key/);
  assert.equal(Number((await partidasDe(personal))[0].costo_unitario), 150);
  assert.equal((await cabecera(personal)).version, c.version);
  await cambiar(personal, c.version, "quitar", [{ id: netflix.id }]);
  assert.deepEqual((await partidasDe(personal)).map((p) => p.nombre), ["Mercado"]);

  await assert.rejects(db.query("update public.eos_presupuestos_v289 set moneda = 'USD'"), /permission denied/);
  await assert.rejects(db.query("delete from public.eos_presupuesto_partidas_v289"), /permission denied/);

  const acceso = async (presupuesto: string) =>
    (await db.query<{ permiso: string }>("select permiso from public.eos_presupuesto_acceso_v289($1)", [presupuesto])).rows[0]?.permiso;
  assert.equal(await acceso(negocio), "editar");
  const borrar = async () => (await db.query("delete from public.eos_presupuestos_v289 returning id")).rows.length;

  for (const [usuario, permiso] of [[CONTADOR, "ver"], [LECTOR, "ver"], [VENDEDOR, undefined], [AJENO, undefined]] as const) {
    await comoUsuario(db, usuario);
    assert.equal(await acceso(negocio), permiso);
    assert.equal(await acceso(personal), undefined, "lo personal no lo ve el equipo");
    assert.equal(await ver(), permiso ? 1 : 0);
    assert.equal((await partidasDe(negocio)).length, permiso ? 1 : 0);
    assert.equal((await partidasDe(personal)).length, 0);
    await assert.rejects(cambiar(negocio, 2, "activar"), /sin_permiso/);
    await assert.rejects(cambiar(personal, c.version + 1, "activar"), /sin_permiso/);
    await assert.rejects(crear(EMPRESA, "2027-02-01"), /sin_permiso/);
    assert.equal(await borrar(), 0);
  }

  await comoUsuario(db, DUENIO);
  assert.equal(await borrar(), 2);
  await db.exec("set session authorization postgres; set session authorization anon");
  await assert.rejects(ver(), /permission denied/);
  await assert.rejects(crear(null, "2027-02-01"), /permission denied/);
  await db.exec("set session authorization postgres");
});
