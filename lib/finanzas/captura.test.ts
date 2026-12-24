import assert from "node:assert/strict";
import { test } from "node:test";

import { corregibleAMano, idDeMovimiento, interpretarCaptura, marcarRepetidos, proponer, type Anotado } from "./captura.ts";
import { importe, leerCsvDeExtracto } from "./csvExtracto.ts";
import { guardarCaptura, leerPedido, type Pedido } from "./guardarCaptura.ts";
import { leerCaptura, tipoReal } from "./leerCaptura.ts";

const HOY = "2026-12-24";
const ANA = "11111111-1111-4111-8111-111111111111";
const CAPTURA = "33333333-3333-4333-8333-333333333333";
const b64 = (t: string) => Buffer.from(t).toString("base64");

const mov = (extra: Record<string, unknown> = {}) => ({
  tipo: "gasto",
  monto: 50000,
  moneda: "PYG",
  fecha: "2026-12-20",
  descripcion: "Super",
  ...extra,
});
const anotado = (extra: Partial<Anotado> = {}): Anotado => ({
  id: "a1",
  tipo: "gasto",
  monto: 50000,
  moneda: "PYG",
  descripcion: "Supermercado",
  fecha: "2026-12-21",
  ambito: "personal",
  ...extra,
});

test("lo mal leído se descarta y se avisa; una fecha futura o imposible queda en blanco", () => {
  const c = interpretarCaptura(
    JSON.stringify({
      clase: "extracto",
      incompleto: false,
      movimientos: [mov(), mov({ monto: "1.500" }), mov({ monto: -3 }), mov({ fecha: "2026-12-31" }), mov({ fecha: "2026-02-30" })],
    }),
    HOY,
  );
  assert.equal(c?.incompleta, true);
  assert.deepEqual(c?.movimientos.map((m) => m.fecha), ["2026-12-20", null, null]);
  assert.equal(interpretarCaptura('{"clase":"otro"}', HOY), null);
  assert.equal(interpretarCaptura("hola", HOY), null);
});

test("un anotado tapa una sola línea, y gana el de fecha más cercana", () => {
  const base = { clase: "extracto" as const, incompleta: false };
  const m = { tipo: "gasto" as const, monto: 50000, moneda: "PYG" as const, fecha: "2026-12-20", hora: null, descripcion: "x", entre_cuentas_propias: false };
  const p = proponer({ ...base, movimientos: [m, m, { ...m, fecha: null }, { ...m, monto: 1, entre_cuentas_propias: true }] }, [anotado()]);
  assert.deepEqual(p.map((x) => [x.repetido?.id ?? null, x.incluir]), [["a1", false], [null, true], [null, false], [null, false]]);

  const [cerca] = marcarRepetidos([m], [anotado(), anotado({ id: "a2", fecha: "2026-12-20" })]);
  assert.equal(cerca.repetido?.id, "a2");
  const [lejos] = marcarRepetidos([m], [anotado({ fecha: "2026-12-23" })]);
  assert.equal(lejos.repetido, null);
});

test("CSV de banco: encabezado abajo, comillas, débito y crédito, saldos afuera", () => {
  const csv = [
    "Titular;ANA",
    "Fecha;Concepto;Débito;Crédito;Saldo",
    "01/12/2026;Saldo anterior;;;900.000",
    '02/12/2026;"Super; Centro";150.000;;750.000',
    "03/12/2026 10:22;SIPAP recibida;0;1.500.000,00;2.250.000",
    "04/12/26;Raro;12,50;;1",
    ";Totales;150.000;1.500.000;",
  ].join("\r\n");
  const c = leerCsvDeExtracto(csv, HOY);
  assert.deepEqual(c?.movimientos.map((m) => [m.tipo, m.monto, m.fecha, m.descripcion]), [
    ["gasto", 150000, "2026-12-02", "Super; Centro"],
    ["ingreso", 1500000, "2026-12-03", "SIPAP recibida"],
  ]);
  assert.equal(c?.incompleta, true);
  assert.deepEqual(c?.movimientos.map((m) => m.hora), [null, "10:22"]);
});

test("CSV: con signo o con tipo se lee; en la duda no se adivina", () => {
  assert.deepEqual(
    leerCsvDeExtracto("Fecha,Detalle,Monto\n2026-12-01,Luz,-90000\n2026-12-02,Sueldo,5000000", HOY)?.movimientos.map((m) => m.tipo),
    ["gasto", "ingreso"],
  );
  assert.equal(leerCsvDeExtracto("Fecha,Detalle,Monto,Tipo\n01/12/2026,Luz,90000,D", HOY)?.movimientos[0].tipo, "gasto");
  assert.equal(leerCsvDeExtracto("Fecha,Detalle,Monto\n01/12/2026,Luz,90000", HOY), null, "sin signo");
  assert.equal(leerCsvDeExtracto("Fecha,Detalle,Monto USD\n01/12/2026,Luz,-9", HOY), null, "otra moneda");
  assert.equal(leerCsvDeExtracto("Fecha,Detalle,Monto\n12/20/2026,Luz,-9000", HOY), null, "mes y día al revés");
  assert.equal(leerCsvDeExtracto("Producto,Precio\nPan,5000", HOY), null);
  assert.deepEqual(["1.500.000", "1500000.00", "(2.000)", "3000-", "1.50", "abc", ""].map(importe), [1500000, 1500000, -2000, -3000, null, null, 0]);
});

test("el CSV claro no llama al modelo; el resto sí, y sin clave no se lee", async () => {
  const nunca = (() => assert.fail("no tenía que llamar")) as unknown as typeof fetch;
  const csv = b64("Fecha,Detalle,Monto\n01/12/2026,Luz,-90000");
  assert.equal((await leerCaptura({ mime: "text/csv", base64: csv }, { hoy: HOY, env: {}, fetcher: nunca })).estado, "leida");
  assert.equal((await leerCaptura({ mime: "image/png", base64: "x" }, { hoy: HOY, env: {}, fetcher: nunca })).estado, "sin_lectura");

  const con = (cuerpo: unknown, ok = true) =>
    (async () => ({ ok, status: ok ? 200 : 500, json: async () => cuerpo })) as unknown as typeof fetch;
  const env = { OPENAI_API_KEY: "k" };
  const foto = { mime: "image/png", base64: "x" };
  const ticket = { output_text: JSON.stringify({ clase: "ticket", movimientos: [mov()] }) };
  const leida = await leerCaptura(foto, { hoy: HOY, env, fetcher: con(ticket) });
  assert.equal(leida.estado === "leida" && leida.captura.movimientos[0].monto, 50000);
  assert.equal((await leerCaptura(foto, { hoy: HOY, env, fetcher: con({ output_text: '{"clase":"otro"}' }) })).estado, "no_sirve");
  assert.equal((await leerCaptura(foto, { hoy: HOY, env, fetcher: con({}, false) })).estado, "sin_lectura");

  assert.equal(tipoReal("application/vnd.ms-excel", csv), "text/csv");
  assert.equal(tipoReal("application/vnd.ms-excel", "0M8R4KGx"), "application/vnd.ms-excel");
});

test("confirmar exige ámbito, fecha y renglones distintos", () => {
  const uno = { ...mov(), indice: 0, ambito: "personal" };
  const error = (m: unknown[]) => "error" in leerPedido({ captura: CAPTURA, movimientos: m }, HOY);
  assert.equal(error([uno]), false);
  assert.equal(error([{ ...uno, ambito: undefined }]), true);
  assert.equal(error([{ ...uno, fecha: null }]), true);
  assert.equal(error([uno, uno]), true);
  assert.equal(error([{ ...uno, indice: "0" }]), true);
  assert.equal(error([]), true);
  assert.equal("error" in leerPedido({ captura: "x", movimientos: [uno] }, HOY), true);
});

/** Lo justo de PostgREST: filtros, rango y upsert que ignora los repetidos por id. */
function base(filas: Record<string, unknown>[]) {
  return {
    from: () => ({
      select: () => {
        const filtros: ((f: Record<string, unknown>) => boolean)[] = [];
        const q = {
          eq: (c: string, v: unknown) => (filtros.push((f) => f[c] === v), q),
          gte: (c: string, v: string) => (filtros.push((f) => String(f[c]) >= v), q),
          lte: (c: string, v: string) => (filtros.push((f) => String(f[c]) <= v), q),
          order: () => q,
          range: async (d: number, h: number) => ({ data: filas.filter((f) => filtros.every((x) => x(f))).slice(d, h + 1), error: null }),
        };
        return q;
      },
      upsert: (nuevas: Record<string, unknown>[]) => ({
        select: async () => {
          const entran = nuevas.filter((n) => !filas.some((f) => f.id === n.id));
          filas.push(...entran);
          return { data: entran.map((f) => ({ id: f.id })), error: null };
        },
      }),
    }),
  };
}

test("guardar dos veces no duplica, y lo repetido espera un sí explícito", async () => {
  const filas: Record<string, unknown>[] = [{ ...anotado({ ambito: "negocio" }), usuario_id: ANA }];
  const pedido = leerPedido(
    {
      captura: CAPTURA,
      movimientos: [
        { ...mov(), indice: 0, ambito: "personal" },
        { ...mov({ monto: 7000 }), indice: 1, ambito: "personal" },
        { ...mov({ monto: 7000 }), indice: 2, ambito: "personal" },
      ],
    },
    HOY,
  ) as Pedido;

  const primera = await guardarCaptura(base(filas), ANA, pedido);
  assert.deepEqual(primera.guardados.map((m) => m.indice), [1, 2], "dos iguales del mismo papel entran los dos");
  assert.deepEqual(primera.repetidos.map((r) => [r.indice, r.con.id]), [[0, "a1"]], "lo encuentra aunque esté en el otro ámbito");

  const segunda = await guardarCaptura(base(filas), ANA, pedido);
  assert.equal(segunda.guardados.length, 0);
  assert.equal(segunda.ya_guardados, 2);
  assert.equal(filas.length, 3);

  pedido.movimientos[0].aunque_repetido = true;
  assert.deepEqual((await guardarCaptura(base(filas), ANA, pedido)).guardados.map((m) => m.indice), [0]);
  assert.equal(filas.length, 4);
  assert.equal(filas[3].origen, "documento");
  assert.equal(filas[3].ambito, "personal");
});

test("si no se puede mirar lo anotado, no se guarda nada", async () => {
  const roto = { from: () => ({ select: () => new Proxy({}, { get: (_, k) => (k === "range" ? async () => ({ data: null, error: new Error("x") }) : function (this: unknown) { return this; }) }) }) };
  const pedido = leerPedido({ captura: CAPTURA, movimientos: [{ ...mov(), indice: 0, ambito: "personal" }] }, HOY) as Pedido;
  await assert.rejects(guardarCaptura(roto, ANA, pedido));
});

test("el id es un uuid estable, distinto por persona y por renglón", () => {
  const id = idDeMovimiento(ANA, CAPTURA, 0);
  assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(id, idDeMovimiento(ANA, CAPTURA.toUpperCase(), 0));
  assert.notEqual(id, idDeMovimiento(ANA, CAPTURA, 1));
  assert.notEqual(id, idDeMovimiento("22222222-2222-4222-8222-222222222222", CAPTURA, 0));
});

test("lo capturado se puede corregir desde el diario; lo del banco o de un documento guardado, no", () => {
  assert.equal(corregibleAMano("documento", { captura: CAPTURA }), true);
  assert.equal(corregibleAMano("chat", null), true);
  assert.equal(corregibleAMano("documento", { finding_id: "x" }), false);
  assert.equal(corregibleAMano("correo", { captura: CAPTURA }), false);
  assert.equal(corregibleAMano("erp", null), false);
});
