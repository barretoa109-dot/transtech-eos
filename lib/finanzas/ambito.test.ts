import assert from "node:assert/strict";
import { test } from "node:test";

import { baseDePrueba, comoUsuario, migracion } from "../sql/base-de-prueba.ts";
import { aprendizajes, comercioDe, etiquetar, leerRegla, type ReglaAmbito } from "./ambito.ts";
import { etiquetarAviso } from "./reglasAmbito.ts";

const ANA = "11111111-1111-4111-8111-111111111111";
const BETO = "22222222-2222-4222-8222-222222222222";

const regla = (extra: Partial<ReglaAmbito>): ReglaAmbito => ({
  id: "r",
  clase: "comercio",
  patron: "ferreteria lopez",
  ambito: "negocio",
  origen: "persona",
  veces: 1,
  dias: null,
  desde: null,
  hasta: null,
  ...extra,
});
const mov = (descripcion: string, fecha: string | null = "2026-12-23", hora: string | null = null) => ({ descripcion, fecha, hora });

test("una descripción que no nombra a nadie no es un comercio", () => {
  assert.equal(comercioDe("Transferencia enviada SIPAP 00123"), null);
  assert.equal(comercioDe("Compra POS"), null);
  assert.equal(comercioDe(""), null);
  assert.equal(comercioDe("FERRETERÍA López 0045"), "ferreteria lopez");
  assert.equal(comercioDe("Transferencia a Juan Pérez"), "transferencia a juan perez");
});

test("manda el comercio, después la palabra más larga, después el horario", () => {
  const reglas = [
    regla({}),
    regla({ clase: "palabra", patron: "uber", ambito: "personal" }),
    regla({ clase: "palabra", patron: "uber eats", ambito: "negocio" }),
    regla({ clase: "horario", patron: "3 todo el día", dias: [3], ambito: "personal" }),
  ];
  assert.equal(etiquetar(mov("Ferretería López 99"), reglas)?.por, "comercio");
  assert.equal(etiquetar(mov("UBER 123"), reglas)?.ambito, "personal");
  assert.equal(etiquetar(mov("Uber Eats almuerzo"), reglas)?.ambito, "negocio");
  assert.equal(etiquetar(mov("Uberlandia SA"), reglas)?.por, "horario", "la palabra va entera");
  assert.equal(etiquetar(mov("Kiosco", "2026-12-24"), reglas), null, "sin regla no se adivina");
});

test("dos reglas que se contradicen no etiquetan", () => {
  const reglas = [
    regla({ clase: "palabra", patron: "nafta" }),
    regla({ clase: "palabra", patron: "shell", ambito: "personal" }),
  ];
  assert.equal(etiquetar(mov("nafta shell"), reglas), null);
});

test("horario: exige la hora, y un turno que cruza la medianoche es del día en que empezó", () => {
  const dia = [regla({ clase: "horario", patron: "x", dias: [3], desde: "08:00", hasta: "18:00" })]; // 23/12/2026 es miércoles
  assert.ok(etiquetar(mov("a", "2026-12-23", "08:00"), dia));
  assert.equal(etiquetar(mov("a", "2026-12-23", "18:00"), dia), null);
  assert.equal(etiquetar(mov("a", "2026-12-23"), dia), null);
  assert.equal(etiquetar(mov("a", null, "09:00"), dia), null);
  const noche = [regla({ clase: "horario", patron: "x", dias: [3], desde: "20:00", hasta: "02:00" })];
  assert.ok(etiquetar(mov("a", "2026-12-23", "23:00"), noche));
  assert.ok(etiquetar(mov("a", "2026-12-24", "01:00"), noche));
  assert.equal(etiquetar(mov("a", "2026-12-23", "01:00"), noche), null);
});

test("lo aprendido se aplica solo desde la segunda vez", () => {
  assert.equal(etiquetar(mov("Ferreteria Lopez"), [regla({ origen: "aprendida" })])?.automatica, false);
  assert.equal(etiquetar(mov("Ferreteria Lopez"), [regla({ origen: "aprendida", veces: 2 })])?.automatica, true);
});

test("de un comercio que quedó en los dos lados no se aprende", () => {
  assert.deepEqual(
    aprendizajes([
      { descripcion: "Shell 1", ambito: "personal" },
      { descripcion: "Shell 2", ambito: "negocio" },
      { descripcion: "Shell 3", ambito: "personal" },
      { descripcion: "Biggie 1", ambito: "personal" },
      { descripcion: "Biggie 2", ambito: "personal" },
      { descripcion: "Transferencia", ambito: "negocio" },
    ]),
    [{ patron: "biggie", ambito: "personal" }],
  );
});

test("las reglas escritas se validan", () => {
  const mal = (c: unknown) => "error" in leerRegla(c);
  assert.deepEqual(leerRegla({ clase: "palabra", valor: " Náfta ", ambito: "negocio" }), {
    clase: "palabra", patron: "nafta", ambito: "negocio", dias: null, desde: null, hasta: null,
  });
  assert.equal(mal({ clase: "palabra", valor: "pago", ambito: "negocio" }), true);
  assert.equal(mal({ clase: "palabra", valor: "nafta" }), true);
  assert.equal(mal({ clase: "horario", dias: [], ambito: "negocio" }), true);
  assert.equal(mal({ clase: "horario", dias: [7], ambito: "negocio" }), true);
  assert.equal(mal({ clase: "horario", dias: [1], desde: "08:00", ambito: "negocio" }), true);
  const h = leerRegla({ clase: "horario", dias: [5, 1, 1], desde: "08:00", hasta: "18:00", ambito: "negocio" });
  assert.equal("patron" in h && h.patron, "1,5 08:00-18:00");
});

test("un aviso del banco: busca el comercio adentro, solo con reglas firmes y solo al negocio si hay ERP", async () => {
  const cliente = (reglas: ReglaAmbito[], erp: boolean) => {
    const q = { select: () => q, eq: () => q, order: () => q, limit: async () => ({ data: reglas, error: null }) };
    return { from: () => q, rpc: async () => ({ data: erp, error: null }) };
  };
  const aviso = { texto: "Compra por Gs. 90.000 en FERRETERIA LOPEZ 3 con tu tarjeta", recibidoEn: "2026-12-23T15:00:00Z" };
  const de = async (r: ReglaAmbito[], erp = true) => (await etiquetarAviso(cliente(r, erp), ANA, aviso, [{ fecha: "2026-12-23" }]))[0]?.ambito ?? null;

  assert.equal(await de([regla({})]), "negocio");
  assert.equal(await de([regla({})], false), null);
  assert.equal(await de([regla({ origen: "aprendida" })]), null);
  assert.equal(await de([regla({ clase: "horario", patron: "x", dias: [3], desde: "11:00", hasta: "13:00" })]), "negocio", "las 15 UTC son las 12 en Asunción");
  assert.deepEqual(await etiquetarAviso(cliente([regla({})], true), ANA, { ...aviso, recibidoEn: "ayer" }, [{ fecha: "2026-12-23" }]), [null]);
});

test("v283: aprende por persona, vuelve a uno si se contradice, y nadie ve lo ajeno", async () => {
  const db = await baseDePrueba();
  await db.exec(`insert into auth.users (id) values ('${ANA}'), ('${BETO}')`);
  await db.exec(migracion("20261224121000"));
  await db.exec("grant usage on schema auth to authenticated; grant execute on function auth.uid() to authenticated");
  const aprender = (ambito: string) =>
    db.query("select public.eos_aprender_ambito_v283($1::jsonb)", [JSON.stringify([{ patron: "shell", ambito }])]);
  const leer = async () =>
    (await db.query<{ ambito: string; veces: number; origen: string }>("select ambito, veces, origen from public.eos_reglas_ambito_v283")).rows;

  await db.exec("set session authorization authenticated");
  await comoUsuario(db, ANA);
  await aprender("negocio");
  await aprender("negocio");
  assert.deepEqual(await leer(), [{ ambito: "negocio", veces: 2, origen: "aprendida" }]);
  await aprender("personal");
  assert.deepEqual(await leer(), [{ ambito: "personal", veces: 1, origen: "aprendida" }]);

  await db.query("update public.eos_reglas_ambito_v283 set origen = 'persona'");
  await aprender("personal");
  assert.equal((await leer())[0].origen, "persona", "confirmar lo que ella escribió no se lo quita");
  await aprender("negocio");
  assert.equal((await leer())[0].origen, "aprendida", "contradecirlo sí");

  await db.query("insert into public.eos_reglas_ambito_v283 (usuario_id, clase, patron, ambito, dias, desde, hasta) values ($1, 'horario', '1 08:00-18:00', 'negocio', '{1}', '08:00', '18:00')", [ANA]);
  await assert.rejects(db.query("insert into public.eos_reglas_ambito_v283 (usuario_id, clase, patron, ambito) values ($1, 'horario', 'xx', 'negocio')", [ANA]), /check/);

  await comoUsuario(db, BETO);
  assert.deepEqual(await leer(), []);
  await assert.rejects(db.query("insert into public.eos_reglas_ambito_v283 (usuario_id, clase, patron, ambito) values ($1, 'palabra', 'xx', 'negocio')", [ANA]), /row-level security/);

  await db.exec("set session authorization postgres; set session authorization anon");
  await assert.rejects(leer(), /permission denied/);
  await assert.rejects(aprender("negocio"), /permission denied/);
  await db.exec("set session authorization postgres");
});
