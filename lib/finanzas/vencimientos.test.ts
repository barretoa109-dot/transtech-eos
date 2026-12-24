import assert from "node:assert/strict";
import { test } from "node:test";

import type { Deuda } from "./deudas.ts";
import { avisarVencimientos, detalleDeVencimientos, redactarVencimientos } from "./avisarVencimientos.ts";
import { armarVencimientos, etapaDe, type Ambito, type FijoFila, type Vencimiento } from "./vencimientos.ts";
import type { ClienteSinTipos } from "../supabase/sin-tipos.ts";

const HOY = "2026-12-28";
const fijo = (extra: Partial<FijoFila> = {}): FijoFila => ({
  id: "f1",
  descripcion: "Alquiler",
  monto: 1_200_000,
  moneda: "PYG",
  dia_del_mes: 31,
  pagado_hasta: null,
  ...extra,
});
const deuda = (extra: Partial<Deuda> = {}): Deuda & { id: string } => ({
  id: "d1",
  acreedor: "Banco Itaú",
  tipo: "prestamo",
  moneda: "PYG",
  saldo_declarado: 5_000_000,
  saldo_declarado_el: "2026-12-01",
  cuota_monto: 500_000,
  cuota_dia: 2,
  cuotas_totales: 12,
  cuotas_pagadas: 3,
  vence_el: null,
  estado: "al_dia",
  preocupa: false,
  ...extra,
});
const armar = (d: Partial<Parameters<typeof armarVencimientos>[0]>) =>
  armarVencimientos({ hoy: HOY, ambito: "personal", fijos: [], deudas: [], tarjetas: [], ...d });

test("las tres etapas, sin huecos entre una y otra", () => {
  assert.deepEqual([-1, 0, 1, 3, 4, 7, 8].map(etapaDe), [null, "hoy", "72_horas", "72_horas", "7_dias", "7_dias", null]);
});

test("un fijo avisa por su próximo vencimiento sin pagar, cruzando el año", () => {
  assert.equal(armar({ fijos: [fijo()] })[0].vence_el, "2026-12-31");
  assert.equal(armar({ fijos: [fijo()] })[0].etapa, "72_horas");
  assert.equal(armar({ fijos: [fijo({ dia_del_mes: 4 })] })[0].vence_el, "2027-01-04");
  assert.deepEqual(armar({ fijos: [fijo({ pagado_hasta: "2026-12-01" })] }), [], "lo pagado no se avisa");
  assert.deepEqual(armar({ fijos: [fijo({ dia_del_mes: 15 })] }), [], "falta más de una semana");
});

test("cuotas, deudas de un solo pago y tarjetas también vencen", () => {
  const v = armar({
    deudas: [deuda(), deuda({ acreedor: "Tío", cuota_monto: null, cuota_dia: null, vence_el: "2026-12-28" })],
    tarjetas: [{ id: "t1", descripcion: "Tarjeta — Visa", monto: 900_000, es_piso: false, moneda: "PYG", fecha: "2027-01-03" }],
  });
  assert.deepEqual(v.map((x) => [x.origen, x.etapa]), [["deuda", "hoy"], ["cuota", "7_dias"], ["tarjeta", "7_dias"]]);
  assert.deepEqual(armar({ deudas: [deuda({ cuotas_pagadas: 12 })] }), [], "sin cuotas pendientes");
});

test("la misma cuota cargada dos veces es un aviso; dos pagos distintos del mismo monto, dos", () => {
  const cuota = fijo({ descripcion: "Cuota Itaú", monto: 500_000, dia_del_mes: 2 });
  assert.equal(armar({ deudas: [deuda()], fijos: [cuota] }).length, 1);
  assert.equal(armar({ deudas: [deuda()], fijos: [{ ...cuota, descripcion: "Colegio" }] }).length, 2);
});

test("el aviso dice qué y cuándo; los montos van solo en el correo", () => {
  const lista = armar({ fijos: [fijo({ dia_del_mes: 28 }), fijo({ id: "f2", descripcion: "Luz", dia_del_mes: 31 })] });
  assert.equal(redactarVencimientos(lista), "Hoy vence: Alquiler. En 3 días vence: Luz.");
  assert.match(detalleDeVencimientos(lista), /28\/12: Alquiler, .*1\.200\.000/);
});

test("una tarjeta sin monto se avisa igual, y lo que es un piso se dice", () => {
  const visa = { id: "t1", descripcion: "Tarjeta — Visa", monto: null, es_piso: false, moneda: "PYG", fecha: "2026-12-30" };
  assert.match(detalleDeVencimientos(armar({ tarjetas: [visa] })), /^• 30\/12: Tarjeta — Visa\n/);
  assert.match(detalleDeVencimientos(armar({ tarjetas: [{ ...visa, monto: 100_000, es_piso: true }] })), /al menos .*100\.000/);
  assert.deepEqual(armar({ tarjetas: [{ ...visa, monto: 0 }] }), [], "sin nada que pagar");
});

/** La tabla de avisos, con su clave primaria. */
function base(erp = true) {
  const filas = new Set<string>();
  const llave = (f: Record<string, unknown>) => `${f.usuario_id}|${f.clave}|${f.etapa}`;
  const admin = {
    rpc: async () => ({ data: erp, error: null }),
    from: () => ({
      upsert: (nuevas: Record<string, unknown>[]) => ({
        select: async () => ({
          data: nuevas.filter((f) => !filas.has(llave(f)) && filas.add(llave(f))),
          error: null,
        }),
      }),
      delete: () => {
        const f: Record<string, unknown> = {};
        const q = {
          eq: (c: string, v: unknown) => {
            f[c] = v;
            if (Object.keys(f).length === 3) filas.delete(llave(f));
            return q;
          },
        };
        return q;
      },
    }),
  } as unknown as ClienteSinTipos;
  return { admin, filas };
}

const quien = (...a: Ambito[]) => async () => new Map([["u1", new Set(a)]]);
const lee = (hoy: string) => async (): Promise<Vencimiento[]> => armarVencimientos({ hoy, ambito: "personal", fijos: [fijo()], deudas: [], tarjetas: [] });

test("cada etapa se avisa una vez, y la siguiente vuelve a avisar", async () => {
  const { admin } = base();
  const textos: string[] = [];
  const correr = (hoy: string) =>
    avisarVencimientos(admin, {
      hoy,
      candidatos: quien("personal"),
      leer: lee(hoy),
      entregar: async (_a, _u, texto) => Boolean(textos.push(texto)),
    });

  for (const dia of ["2026-12-24", "2026-12-24", "2026-12-26", "2026-12-28", "2026-12-29", "2026-12-31", "2026-12-31"]) await correr(dia);
  assert.deepEqual(textos, ["En 7 días vence: Alquiler.", "En 3 días vence: Alquiler.", "Hoy vence: Alquiler."]);
});

test("si no se pudo entregar, no queda como avisado", async () => {
  const { admin, filas } = base();
  const opciones = { hoy: HOY, candidatos: quien("personal"), leer: lee(HOY) };
  assert.equal((await avisarVencimientos(admin, { ...opciones, entregar: async () => false })).sin_canal, 1);
  assert.equal(filas.size, 0);
  const caida = async () => {
    throw new Error("sin red");
  };
  assert.equal((await avisarVencimientos(admin, { ...opciones, entregar: caida })).con_error, 1);
  assert.equal(filas.size, 0);
  assert.equal((await avisarVencimientos(admin, { ...opciones, entregar: async () => true })).avisados, 1);
});

test("lo del negocio pide el ERP; lo personal, ningún módulo", async () => {
  const { admin } = base(false);
  const pedidos: string[] = [];
  await avisarVencimientos(admin, {
    hoy: HOY,
    candidatos: quien("personal", "negocio"),
    leer: async (_a, _u, ambito) => {
      pedidos.push(ambito);
      return [];
    },
    entregar: async () => true,
  });
  assert.deepEqual(pedidos, ["personal"]);
});
