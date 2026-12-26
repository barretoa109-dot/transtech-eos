import assert from "node:assert/strict";
import { test } from "node:test";

import type { LecturaComprobante } from "../pagos/comprobante-ia.ts";
import { baseDePrueba, migracion } from "../sql/base-de-prueba.ts";
import type { DocumentoCartera } from "./cartera.ts";
import { armarCierre } from "./cierre.ts";
import { leerCartera } from "./cartera-leer.ts";
import { normalizarNumero, reservarComprobante } from "./comprobante-usado.ts";
import { conciliarComprobante, mismoNombre } from "./conciliar-cobro.ts";
import { leerPeriodo } from "./leer-libro.ts";
import { armarLibro } from "./libro-contador.ts";
import { armarRecordatorios } from "./recordatorios.ts";

const HOY = "2026-12-24";
const venta = (extra: Partial<DocumentoCartera> = {}): DocumentoCartera => ({
  id: "v1",
  fecha: "2026-11-20",
  vence_el: "2026-12-20",
  moneda: "PYG",
  total: 500_000,
  cobrado: 0,
  contacto_id: "c1",
  contacto_nombre: "Juan Pérez",
  contacto_telefono: "0981 123 456",
  ...extra,
});
const lectura = (extra: Partial<LecturaComprobante> = {}): LecturaComprobante => ({
  es_comprobante: true,
  banco_destino: "ueno",
  cuenta_destino: null,
  titular_destino: "Mi Negocio",
  documento_destino: null,
  entidad_origen: "Itaú",
  tipo_entidad_origen: "banco",
  senales_de_edicion: [],
  monto: 500_000,
  moneda: "PYG",
  fecha: "2026-12-23",
  numero_operacion: "123456",
  estado_operacion: "exitosa",
  titular_origen: "PEREZ GOMEZ JUAN",
  ...extra,
});

const armar = (documentos: DocumentoCartera[], ultimos = new Map<string, string>()) =>
  armarRecordatorios({ hoy: HOY, documentos, ultimos, formatear: (m) => `Gs. ${m}` });

test("un recordatorio por cliente, con todo lo que debe, el más atrasado primero", () => {
  const r = armar([
    venta(),
    venta({ id: "v2", vence_el: "2026-12-26", total: 200_000, cobrado: 50_000 }),
    venta({ id: "v3", contacto_id: "c2", contacto_nombre: "Ana", contacto_telefono: "021 555", vence_el: HOY }),
    venta({ id: "v4", contacto_id: "c3", vence_el: "2027-01-10" }),
    venta({ id: "v5", contacto_id: "c4", vence_el: null }),
    venta({ id: "v6", contacto_id: "c5", cobrado: 500_000 }),
  ]);
  assert.deepEqual(r.map((x) => [x.contacto_id, x.total, x.situacion]), [["c1", 650_000, "vencido"], ["c2", 500_000, "vence_hoy"]]);
  assert.match(r[0].mensaje, /^Hola Juan, .*\n• Gs\. 500000, vencimiento 20\/12\n• Gs\. 150000, vencimiento 26\/12\nTotal: Gs\. 650000/);
  assert.ok(r[0].enlace?.startsWith("https://wa.me/595981123456?text=Hola%20Juan"));
  assert.equal(r[1].enlace, null, "a un número que no es celular no se arma enlace");
  assert.match(r[1].mensaje, /que vence hoy/);
});

test("a un negocio se lo saluda por su nombre entero", () => {
  assert.match(armar([venta({ contacto_nombre: "Ferretería López" })])[0].mensaje, /^Hola Ferretería López, ¿cómo estás\?/);
  assert.match(armar([venta({ contacto_nombre: "Kuarahy Tech", contacto_tipo: "empresa" })])[0].mensaje, /^Hola Kuarahy Tech, /);
});

test("si se le escribió hace menos de una semana, conviene esperar", () => {
  assert.equal(armar([venta()], new Map([["c1", "2026-12-20"]]))[0].esperar, true);
  assert.equal(armar([venta()], new Map([["c1", "2026-12-17"]]))[0].esperar, false);
  assert.match(armar([venta({ contacto_nombre: null })])[0].mensaje, /^Hola, ¿cómo estás\?/);
});

test("el nombre coincide aunque venga al revés o con tilde", () => {
  assert.ok(mismoNombre("PEREZ GOMEZ JUAN", "Juan Pérez"));
  assert.ok(mismoNombre("Ferretería López", "LOPEZ"));
  assert.ok(!mismoNombre("Juan Gómez", "Juan Pérez"));
  assert.ok(!mismoNombre(null, "Juan"));
});

test("sugiere una sola venta cuando no hay dudas, y ninguna cuando las hay", () => {
  const otra = venta({ id: "v2", contacto_id: "c2", contacto_nombre: "Ana Ruiz" });
  assert.equal(conciliarComprobante(lectura(), [venta(), otra], HOY).sugerida, "v1", "monto y nombre");
  assert.equal(conciliarComprobante(lectura({ titular_origen: null }), [venta(), otra], HOY).sugerida, null, "dos con el mismo monto");
  assert.equal(conciliarComprobante(lectura({ titular_origen: null }), [venta()], HOY).sugerida, "v1");
  // El monto justo es de Ana, pero pagó Juan, que debe otra cosa.
  const duda = conciliarComprobante(lectura(), [venta({ total: 900_000 }), otra], HOY);
  assert.equal(duda.sugerida, null);
  assert.equal(duda.candidatas.length, 2);
  const parcial = conciliarComprobante(lectura({ monto: 100_000 }), [venta(), otra], HOY);
  assert.deepEqual(parcial.candidatas.map((c) => [c.venta_id, c.monto, c.exacta]), [["v1", 100_000, false]]);
});

test("un pago por varias ventas del mismo cliente se reparte de la más vieja a la más nueva", () => {
  const ventas = [venta({ id: "nueva", fecha: "2026-12-01", total: 400_000 }), venta({ id: "vieja", total: 300_000 })];
  assert.deepEqual(conciliarComprobante(lectura(), ventas, HOY).reparto, [
    { venta_id: "vieja", monto: 300_000 },
    { venta_id: "nueva", monto: 200_000 },
  ]);
  assert.equal(conciliarComprobante(lectura({ monto: 800_000 }), ventas, HOY).reparto, null, "pagó de más");
  assert.equal(conciliarComprobante(lectura({ monto: 100_000 }), ventas, HOY).reparto, null, "alcanza para una sola");
});

test("una operación rechazada no propone nada; lo dudoso se advierte", () => {
  const r = conciliarComprobante(lectura({ estado_operacion: "rechazada" }), [venta()], HOY);
  assert.equal(r.candidatas.length, 0);
  const d = conciliarComprobante(lectura({ estado_operacion: "pendiente", numero_operacion: null, senales_de_edicion: ["x"] }), [venta()], HOY);
  assert.equal(d.advertencias.length, 3);
  assert.equal(conciliarComprobante(lectura({ moneda: "USD" }), [venta()], HOY).candidatas.length, 0);
});

test("el número de operación se compara sin adornos", () => {
  assert.equal(normalizarNumero("Op. N° 00123-A"), "00123A");
  assert.equal(normalizarNumero("Referencia: 998877"), "998877");
  assert.equal(normalizarNumero("12"), null);
  assert.equal(normalizarNumero(null), null);
});

test("v284: el mismo comprobante no entra dos veces en una venta, y revertir el cobro lo libera", async () => {
  const db = await baseDePrueba();
  const [E, V, W, C, K] = ["1", "2", "3", "4", "5"].map((n) => `${n.repeat(8)}-1111-4111-8111-111111111111`);
  await db.exec(`
    create table public.eos_empresas (id uuid primary key);
    create table public.eos_crm_contactos (id uuid primary key);
    create table public.eos_erp_ventas (id uuid primary key);
    create table public.eos_erp_cuenta_movimientos_v107 (id uuid primary key);
    insert into public.eos_empresas values ('${E}');
    insert into public.eos_crm_contactos values ('${K}');
    insert into public.eos_erp_ventas values ('${V}'), ('${W}');
    insert into public.eos_erp_cuenta_movimientos_v107 values ('${C}');
  `);
  await db.exec(migracion("20261224122000"));
  const cargar = (v: string, c: string | null = null) =>
    db.query("insert into public.eos_erp_comprobantes_v284 (empresa_id, numero, venta_id, cobranza_id) values ($1, '123456', $2, $3)", [E, v, c]);

  await cargar(V, C);
  await assert.rejects(cargar(V), /duplicate key/);
  await cargar(W);
  await db.query("delete from public.eos_erp_cuenta_movimientos_v107");
  await cargar(V);

  await db.query("insert into public.eos_erp_recordatorios_v284 (empresa_id, contacto_id) values ($1, $2)", [E, K]);
  for (const rol of ["anon", "authenticated"]) {
    await db.exec(`set session authorization ${rol}`);
    await assert.rejects(db.query("select 1 from public.eos_erp_comprobantes_v284"), /permission denied/);
    await assert.rejects(db.query("select 1 from public.eos_erp_recordatorios_v284"), /permission denied/);
    await db.exec("set session authorization postgres");
  }
});

test("la reserva perdida contra otro toque devuelve null; otro error se lanza", async () => {
  const con = (error: unknown) => {
    const q: Record<string, unknown> = { then: (ok: (v: unknown) => unknown) => ok({ error: null }), single: async () => ({ data: error ? null : { id: "r1" }, error }) };
    for (const m of ["delete", "eq", "is", "lt", "insert", "select"]) q[m] = () => q;
    return { from: () => q };
  };
  const clave = { empresaId: "e", usuarioId: "u", numero: "123456", ventaId: "v" };
  assert.equal(await reservarComprobante(con(null), clave), "r1");
  assert.equal(await reservarComprobante(con({ code: "23505" }), clave), null);
  await assert.rejects(async () => reservarComprobante(con({ code: "42P01" }), clave));
});

test("la cartera lee todos los cobros, no los primeros mil", async () => {
  const cobros = Array.from({ length: 1500 }, (_, i) => ({ id: String(i), venta_id: "v1", compra_id: null, monto: 1000, moneda: "PYG", fecha: HOY }));
  const filas: Record<string, unknown[]> = {
    eos_erp_ventas: [{ id: "v1", fecha: "2026-11-01", vence_el: null, moneda: "PYG", total: 1_500_000, estado: "emitida", movimiento_id: null, contacto: null }],
    eos_erp_cuenta_movimientos_v107: cobros,
  };
  const admin = {
    rpc: async () => ({ data: "e1", error: null }),
    from: (tabla: string) => {
      const q: Record<string, unknown> = { range: async (d: number, h: number) => ({ data: filas[tabla].slice(d, Math.min(h + 1, d + 1000)), error: null }) };
      for (const m of ["select", "or", "neq", "order"]) q[m] = () => q;
      return q;
    },
  };
  const { documentos } = await leerCartera(admin, "u1", "cobrar");
  assert.equal(documentos[0].cobrado, 1_500_000);
});

test("el cierre dice qué falta y cuánto IVA se está perdiendo", () => {
  const libro = armarLibro({
    desde: "2026-11-01",
    hasta: "2026-11-30",
    ventas: [{ id: "v", fecha: "2026-11-05", moneda: "PYG", condicion: "contado", estado: "cobrada", total: 1_100_000, items: [{ iva: 10, total: 1_100_000 }] }],
    compras: [{ id: "c", fecha: "2026-11-06", moneda: "PYG", condicion: "contado", estado: "pagada", total: 220_000, numero_comprobante: null, items: [{ iva: 10, total: 220_000 }] }],
    movimientos: [],
    otros: [{ id: "o", fecha: "2026-11-07", tipo: "gasto", monto: 30_000, moneda: "PYG", descripcion: "Peaje", categoria: null }],
  });
  const c = armarCierre(libro, { hoy: HOY, facturasPorConfirmar: 2 });
  assert.equal(c.listo, false);
  assert.deepEqual(c.pendientes.map((p) => [p.tipo, p.cantidad, p.iva]), [
    ["facturas_por_confirmar", 2, undefined],
    ["compras_sin_comprobante", 1, 20_000],
    ["gastos_sin_compra", 1, undefined],
  ]);
  assert.equal(c.totales.iva_a_pagar, 100_000);
  assert.equal(armarCierre({ ...libro, compras: [], otros: [] }, { hoy: HOY, facturasPorConfirmar: 0 }).listo, true);
  assert.equal(armarCierre({ ...libro, compras: [], otros: [], hasta: HOY }, { hoy: HOY, facturasPorConfirmar: 0 }).pendientes[0].tipo, "mes_en_curso");
});

test("sin fechas es el mes pasado; un período al revés o de más de un año no sirve", () => {
  assert.deepEqual(leerPeriodo(new URLSearchParams(), "2027-01-05"), { desde: "2026-12-01", hasta: "2026-12-31" });
  assert.equal(leerPeriodo(new URLSearchParams("desde=2026-12-10&hasta=2026-12-01"), HOY), null);
  assert.equal(leerPeriodo(new URLSearchParams("desde=2025-01-01&hasta=2026-12-01"), HOY), null);
});
