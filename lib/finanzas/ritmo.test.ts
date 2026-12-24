import assert from "node:assert/strict";
import { test } from "node:test";

import { avisarRiesgos } from "./avisarRiesgos.ts";
import { sumarDias } from "../fecha.ts";
import type { MovimientoBase } from "./recurrencia.ts";
import { medirRitmo, redactarRitmo } from "./ritmo.ts";
import type { SaldoLibre } from "./saldoLibre.ts";

const HOY = "2026-12-15";
const libre = (monto: number, dias = 15): SaldoLibre => ({
  monto,
  hasta: sumarDias(HOY, dias),
  hasta_un_ingreso: true,
  dias,
  por_dia: monto > 0 ? Math.floor(monto / dias) : 0,
  pagos: { total: 0, cantidad: 0 },
  proximo_pago: null,
});
// Todos distintos: si se repitieran cada semana, EOS los tomaría como una serie prevista.
const NOMBRES = "Kiosco Super Nafta Farmacia Almuerzo Taxi Verduleria Cine Regalo Peluqueria Cafe Libro Ferreteria Pan".split(" ");
/** Un gasto por día en los últimos `dias`. */
const diarios = (monto: number, dias = 14): MovimientoBase[] =>
  Array.from({ length: dias }, (_, i) => ({ tipo: "gasto", monto, fecha: sumarDias(HOY, -i - 1), descripcion: NOMBRES[i] }));
const medir = (movimientos: MovimientoBase[], saldoLibre = libre(1_000_000), previstos: string[] = [], acreedores: string[] = []) =>
  medirRitmo({ hoy: HOY, movimientos, previstos, acreedores, saldoLibre });

test("al ritmo de 100.000 por día, 1.000.000 dura 10 de los 15 días", () => {
  const r = medir(diarios(100_000));
  assert.equal(r.estado, "no_alcanza");
  assert.equal(r.por_dia, 100_000);
  assert.equal(r.se_acaba_el, "2026-12-25");
  assert.equal(
    redactarRitmo(r, "PYG")?.replace(/\s/g, " "),
    "A este ritmo, tu Saldo Libre se termina el 25/12 y tu próximo ingreso es el 30/12. Con hasta ₲ 66.666 por día, llegás.",
  );
});

test("si llega, o le falta un solo día, no dice nada", () => {
  assert.equal(medir(diarios(60_000)).estado, "alcanza");
  assert.equal(medir(diarios(70_000)).estado, "alcanza", "14 de 15 días");
  assert.equal(redactarRitmo(medir(diarios(60_000)), "PYG"), null);
});

test("con poca historia no opina, y lo de hoy no cuenta", () => {
  assert.equal(medir(diarios(500_000, 6)).estado, "sin_datos");
  assert.equal(medir(diarios(500_000, 14).slice(10)).estado, "sin_datos", "cuatro gastos");
  const conHoy = [...diarios(60_000), { tipo: "gasto" as const, monto: 900_000, fecha: HOY, descripcion: "x" }];
  assert.equal(medir(conHoy).por_dia, 60_000);
});

test("los pagos ya descontados no se cuentan dos veces", () => {
  const extra: MovimientoBase[] = [
    { tipo: "gasto", monto: 700_000, fecha: "2026-12-05", descripcion: "Alquiler diciembre" },
    { tipo: "gasto", monto: 600_000, fecha: "2026-12-06", descripcion: "Pagué la cuota de Ueno" },
  ];
  const r = medir([...diarios(60_000), ...extra], libre(1_000_000), ["Alquiler"], ["Ueno"]);
  assert.equal(r.por_dia, 60_000);
  assert.equal(r.estado, "alcanza");
});

test("una compra grande suelta se aparta; una devolución resta", () => {
  const heladera: MovimientoBase = { tipo: "gasto", monto: 3_000_000, fecha: "2026-12-10", descripcion: "Heladera" };
  const r = medir([...diarios(60_000), heladera]);
  assert.equal(r.apartado, 3_000_000);
  assert.equal(r.estado, "alcanza");
  const conDevolucion = medir([...diarios(100_000), { tipo: "gasto", monto: -700_000, fecha: "2026-12-10", descripcion: "Devolución" }]);
  assert.equal(conDevolucion.por_dia, 50_000);
});

test("sin Saldo Libre lo dice sin prometer un monto por día", () => {
  const texto = redactarRitmo(medir(diarios(60_000), libre(-5)), "PYG");
  assert.match(texto ?? "", /^Ya no te queda Saldo Libre/);
});

test("sin un ingreso a la vista no inventa una fecha de cobro", () => {
  const texto = redactarRitmo(medir(diarios(100_000), { ...libre(1_000_000), hasta_un_ingreso: false }), "PYG");
  assert.match(texto ?? "", /no veo cuándo te vuelve a entrar plata.*te dura hasta el 30\/12\.$/);
});

/** Una cuenta con sueldo el 30 y gasto diario; lo demás vacío. */
function base(historial: unknown[], gasto = 100_000) {
  const reservas: Record<string, unknown>[] = [];
  const filas: Record<string, unknown[]> = {
    eos_finanzas_politica: [
      { usuario_id: "u1", moneda: "PYG", saldo_inicial: 2_400_000, saldo_inicial_fecha: "2026-11-30", reserva_minima: 0, porcentaje_ahorro: 0 },
    ],
    eos_movimientos_financieros: diarios(gasto).map((m, i) => ({ ...m, id: String(i), moneda: "PYG", categoria: null, recurrente: false })),
    eos_finanzas_fijos: [{ tipo: "ingreso", descripcion: "Sueldo", monto: 5_000_000, moneda: "PYG", dia_del_mes: 30, pagado_hasta: null }],
    eos_avisos_historial_v217: historial,
    usuarios: [{ email: "a@b.c" }],
  };
  const admin = {
    rpc: async (nombre: string, args: Record<string, unknown>) => {
      if (nombre === "eos_tiene_modulo") return { data: true, error: null };
      reservas.push(args);
      return { data: "reserva", error: null };
    },
    from: (tabla: string) => {
      const lista = filas[tabla] ?? [];
      const q: Record<string, unknown> = {
        then: (ok: (v: unknown) => unknown) => ok({ data: lista, error: null }),
        range: async (d: number, h: number) => ({ data: lista.slice(d, h + 1), error: null }),
        maybeSingle: async () => ({ data: lista[0] ?? null, error: null }),
      };
      for (const m of ["select", "eq", "neq", "in", "is", "gt", "gte", "lte", "order", "limit", "update", "upsert", "delete"]) q[m] = () => q;
      return q;
    },
  };
  return { admin, reservas };
}

test("el cron avisa una vez, con su registro, y no repite en dos semanas", async () => {
  const enviados: string[] = [];
  const enviarCorreo = async (c: { texto: string }) => void enviados.push(c.texto);

  const nuevo = base([]);
  const r = await avisarRiesgos(nuevo.admin, { hoy: HOY, enviarCorreo });
  assert.equal(r.avisados, 1);
  assert.match(enviados[0], /^A este ritmo, tu Saldo Libre se termina el 25\/12/);
  assert.equal(nuevo.reservas[0].p_tipo, "ritmo_gasto");

  const yaAvisado = await avisarRiesgos(base([{ id: "h" }]).admin, { hoy: HOY, enviarCorreo });
  assert.equal(yaAvisado.omitidos_por_repetido, 1);
  assert.equal(enviados.length, 1);

  const tranquilo = await avisarRiesgos(base([], 50_000).admin, { hoy: HOY, enviarCorreo });
  assert.equal(tranquilo.con_riesgo, 0);
});
