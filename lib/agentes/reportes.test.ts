import assert from "node:assert/strict";
import { test } from "node:test";

import { cambioFuerte, filasDelReporte, leerSemanaAgente, redactarReporte, trabajoDeReportes } from "./reportes.ts";

const base = {
  reales: 7,
  nuevas: 2,
  cohorte_24h: 2,
  activadas_24h: 1,
  activas: 3,
  acciones_ok: 20,
  acciones_error: 0,
  pagando: 3,
  base_30d: 4,
  retenidas_30d: 2,
  mensajes: 50,
  mensajes_whatsapp: 10,
  pruebas_iniciadas: 2,
  mrr_pyg: 230000,
  pagando_al_inicio: 3,
  churn: 0,
  cobros_fallidos: 0,
  reembolsos: 0,
  escalamientos_abiertos: 0,
  escalamientos_urgentes: 0,
  escalamientos_nuevos: 0,
  costo_agentes_usd: 0.12,
  mensajes_agentes: 4,
  mensajes_sistema: 9,
  frenados_por_tope: 3,
};

test("cambioFuerte: 25 % y por encima del ruido, las dos cosas", () => {
  // Con pocas cuentas, de 1 a 2 es +100 % y no dice nada.
  assert.equal(cambioFuerte(2, 1, 3), false);
  assert.equal(cambioFuerte(8, 4, 3), true);
  // Mucho en números absolutos pero menos de 25 %.
  assert.equal(cambioFuerte(110, 100, 3), false);
  // Desde cero, cualquier subida por encima del mínimo.
  assert.equal(cambioFuerte(3, 0, 3), true);
  assert.equal(cambioFuerte(0, 0, 3), false);
  // Las bajas también cuentan.
  assert.equal(cambioFuerte(100_000, 300_000, 100_000), true);
});

test("marca el MRR que se cayó y deja tranquilo lo que se movió poco", () => {
  const a = leerSemanaAgente({ ...base, mrr_pyg: 100000, nuevas: 3 });
  const b = leerSemanaAgente({ ...base, mrr_pyg: 230000, nuevas: 2 });
  const filas = filasDelReporte(a, b);
  const de = (n: string) => filas.find((f) => f.nombre.startsWith(n))!;
  assert.equal(de("MRR").cambio, true);
  assert.equal(de("MRR").valor, "Gs. 100.000");
  assert.equal(de("Altas").cambio, false);
});

test("un escalamiento urgente siempre se marca; reembolsos solo aparecen si hubo", () => {
  const sin = filasDelReporte(leerSemanaAgente(base), leerSemanaAgente(base));
  assert.ok(!sin.some((f) => f.nombre.startsWith("Reembolsos")));

  const con = filasDelReporte(
    leerSemanaAgente({ ...base, escalamientos_abiertos: 1, escalamientos_urgentes: 1, reembolsos: 1 }),
    leerSemanaAgente(base),
  );
  assert.equal(con.find((f) => f.nombre.startsWith("Escalamientos"))!.cambio, true);
  assert.equal(con.find((f) => f.nombre.startsWith("Reembolsos"))!.cambio, true);
});

test("están todos los números que pidió el dueño", () => {
  const nombres = filasDelReporte(leerSemanaAgente(base), leerSemanaAgente(base)).map((f) => f.nombre).join(" | ");
  for (const pedido of ["Altas", "Pruebas iniciadas", "Activación", "MRR", "Churn", "Cobros fallidos", "Escalamientos", "Costo de los agentes"]) {
    assert.match(nombres, new RegExp(pedido), pedido);
  }
});

test("el correo cuenta los cambios fuertes en el asunto y escapa el HTML", () => {
  const { asunto, texto, html } = redactarReporte(
    leerSemanaAgente({ ...base, mrr_pyg: 0 }),
    leerSemanaAgente(base),
    "2026-11-30",
  );
  assert.equal(asunto, "EOS · tu semana al 2026-11-30 · 1 cambio fuerte");
  assert.match(texto, /^!! MRR: Gs\. 0 \(semana anterior: Gs\. 230\.000\)$/m);
  assert.doesNotMatch(html, /<script/);
});

test("la corrida lee dos semanas, manda una vez al dueño y nombra el reporte por su lunes", async () => {
  const llamadas: unknown[][] = [];
  const pedidos: { plantilla: string; canal: string }[] = [];
  const correos: { para: string[]; asunto: string }[] = [];

  const salida = await trabajoDeReportes(
    {
      enviarAlDueno: async (p) => {
        pedidos.push({ plantilla: p.plantilla, canal: p.canal });
        const r = await p.mandar();
        return r.ok ? "enviado" : "fallado";
      },
    },
    {
      llamar: async (fn, args) => {
        llamadas.push([fn, ...args]);
        return base;
      },
      ahora: new Date("2026-11-30T11:00:00Z"),
      lunes: "2026-11-30",
      destinos: ["dueno@test.py"],
      mandarCorreo: async (c) => {
        correos.push(c);
        return { id: "re_1" };
      },
    },
  );

  assert.deepEqual(llamadas, [
    ["reportes_semana", "2026-11-30T11:00:00.000Z"],
    ["reportes_semana", "2026-11-23T11:00:00.000Z"],
  ]);
  assert.deepEqual(pedidos, [{ plantilla: "reportes/semana@2026-11-30", canal: "email" }]);
  assert.deepEqual(correos.map((c) => c.para), [["dueno@test.py"]]);
  assert.equal(salida.envio, "enviado");
});

test("sin ADMIN_EMAILS la corrida falla en voz alta en vez de no mandar en silencio", async () => {
  await assert.rejects(
    trabajoDeReportes(
      { enviarAlDueno: async () => "enviado" },
      { llamar: async () => base, ahora: new Date(), lunes: "2026-11-30", destinos: [], mandarCorreo: async () => ({}) },
    ),
    /ADMIN_EMAILS/,
  );
});
