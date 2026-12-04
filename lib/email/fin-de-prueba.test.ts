import test from "node:test";
import assert from "node:assert/strict";

import {
  cuandoTermina,
  enviarFinDePrueba,
  pasoDeLaPrueba,
  redactarFinDePrueba,
  type CorreoFinDePrueba,
  type PasoFinDePrueba,
} from "./fin-de-prueba.ts";
import type { Cupo } from "../agentes/sistema.ts";

const nada = new Set<PasoFinDePrueba>();
// 29/11/2026 08:00 en Asunción (UTC-3).
const AHORA = new Date("2026-11-29T11:00:00Z");
const enDias = (d: number, hora = "15:00") => new Date(`${new Date(AHORA.getTime() + d * 86_400_000).toISOString().slice(0, 10)}T${hora}:00Z`);

test("el primer aviso sale cuando faltan 3 días o menos, no antes", () => {
  assert.equal(pasoDeLaPrueba(enDias(4), AHORA, nada), null);
  assert.equal(pasoDeLaPrueba(enDias(3), AHORA, nada), "faltan3");
  assert.equal(pasoDeLaPrueba(enDias(1), AHORA, nada), "faltan3", "si el cron falló, sale después");
  assert.equal(pasoDeLaPrueba(enDias(0), AHORA, nada), "faltan3", "vence más tarde hoy: todavía no terminó");
});

test("cuando terminó, sale el segundo, aunque se haya perdido el primero", () => {
  assert.equal(pasoDeLaPrueba(enDias(-1), AHORA, nada), "termino");
  assert.equal(pasoDeLaPrueba(enDias(-1), AHORA, new Set<PasoFinDePrueba>(["faltan3"])), "termino");
  assert.equal(pasoDeLaPrueba(enDias(-4), AHORA, nada), "termino");
  assert.equal(pasoDeLaPrueba(enDias(-6), AHORA, nada), null, "fuera de la ventana no se escribe");
});

test("nunca dos veces el mismo", () => {
  assert.equal(pasoDeLaPrueba(enDias(2), AHORA, new Set<PasoFinDePrueba>(["faltan3"])), null);
  assert.equal(pasoDeLaPrueba(enDias(-1), AHORA, new Set<PasoFinDePrueba>(["termino"])), null);
  assert.equal(pasoDeLaPrueba(enDias(2), AHORA, new Set<PasoFinDePrueba>(["termino"])), null);
});

test("la fecha se dice en palabras y en hora de Paraguay", () => {
  assert.equal(cuandoTermina(enDias(0), AHORA), "hoy");
  assert.equal(cuandoTermina(enDias(1), AHORA), "mañana");
  assert.equal(cuandoTermina(new Date("2026-12-02T15:00:00Z"), AHORA), "el 2 de diciembre");
  // 02/12 01:00 UTC es todavía 01/12 en Asunción.
  assert.equal(cuandoTermina(new Date("2026-12-02T01:00:00Z"), AHORA), "el 1 de diciembre");
});

const urls = { planes: "https://app.test/planes", baja: "https://app.test/api/correos/baja?u=1&t=2" };

test("el aviso previo: cuándo termina, qué pasa si no hace nada, y el botón a los planes de la web", () => {
  const { asunto, texto, html } = redactarFinDePrueba("faltan3", { nombre: "Carmen López", fin: new Date("2026-12-02T15:00:00Z"), ahora: AHORA }, urls);
  assert.equal(asunto, "Tu mes de prueba de EOS termina el 2 de diciembre");
  assert.match(texto, /^Hola Carmen,/);
  assert.match(texto, /no te cobramos nada/);
  assert.match(texto, /plan Gratis/);
  assert.match(texto, /Ver los planes: https:\/\/app\.test\/planes/);
  assert.match(html, /href="https:\/\/app\.test\/planes"/);
  assert.match(html, /darte de baja/);
});

test("el aviso de fin: pasó a Gratis, no perdió nada, y cómo volver", () => {
  const { asunto, texto } = redactarFinDePrueba("termino", { nombre: null, fin: enDias(-1), ahora: AHORA }, urls);
  assert.equal(asunto, "Terminó tu mes de prueba de EOS");
  assert.match(texto, /^Hola,/);
  assert.match(texto, /sigue guardado/);
  assert.match(texto, /Elegir mi plan: https:\/\/app\.test\/planes/);
});

test("ningún aviso dice que un plan no tiene tope ni muestra el tope", () => {
  for (const paso of ["faltan3", "termino"] as const) {
    const { texto } = redactarFinDePrueba(paso, { nombre: "Ana", fin: enDias(2), ahora: AHORA }, urls);
    assert.doesNotMatch(texto, /ilimitad|sin tope|sin l[ií]mite|mensajes por d[ií]a/i);
    assert.doesNotMatch(texto, /App Store|Apple ID/, "nada de la tienda de Apple: el pago es por la web");
  }
});

test("el nombre se escapa en el HTML", () => {
  const { html } = redactarFinDePrueba("termino", { nombre: "<b>Ana</b>", fin: enDias(-1), ahora: AHORA }, urls);
  assert.doesNotMatch(html, /<b>Ana/);
});

/* ------------------------------------------------------------------------ */
/* El orquestador, contra un cliente falso.                                  */
/* ------------------------------------------------------------------------ */

type Fila = Record<string, unknown>;
type Tablas = Record<string, Fila[]>;

function clienteFalso(tablas: Tablas, opciones: { fallaReclamo?: string } = {}) {
  return {
    from(tabla: string) {
      const condiciones: ((f: Fila) => boolean)[] = [];
      let op: "select" | "insert" | "delete" = "select";
      let nueva: Fila = {};
      const q: Record<string, unknown> = {
        select: () => q,
        limit: () => q,
        eq: (c: string, v: unknown) => (condiciones.push((f) => f[c] === v), q),
        neq: (c: string, v: unknown) => (condiciones.push((f) => f[c] !== v), q),
        in: (c: string, vs: unknown[]) => (condiciones.push((f) => vs.includes(f[c])), q),
        gte: (c: string, v: string) => (condiciones.push((f) => String(f[c]) >= v), q),
        lte: (c: string, v: string) => (condiciones.push((f) => String(f[c]) <= v), q),
        insert: (f: Fila) => ((op = "insert"), (nueva = f), q),
        delete: () => ((op = "delete"), q),
        then: (ok: (r: unknown) => unknown) => {
          const filas = (tablas[tabla] ??= []);
          const coincide = (f: Fila) => condiciones.every((c) => c(f));
          let r: { data?: unknown; error: unknown };
          if (op === "insert") {
            if (opciones.fallaReclamo) r = { error: { code: opciones.fallaReclamo } };
            else if (filas.some((f) => f.usuario_id === nueva.usuario_id && f.paso === nueva.paso)) r = { error: { code: "23505" } };
            else {
              filas.push(nueva);
              r = { error: null };
            }
          } else if (op === "delete") {
            tablas[tabla] = filas.filter((f) => !coincide(f));
            r = { error: null };
          } else {
            r = { data: filas.filter(coincide), error: null };
          }
          return Promise.resolve(r).then(ok);
        },
      };
      return q;
    },
  };
}

function cupoFalso(sinCupo: string[] = []): Cupo & { entregas: [string, boolean][] } {
  const entregas: [string, boolean][] = [];
  return {
    entregas,
    pedir: async ({ usuarioId }) => (sinCupo.includes(usuarioId) ? null : `m-${usuarioId}`),
    entregado: async (id, ok) => void entregas.push([id, ok]),
  };
}

const prueba = (usuario_id: string, dias: number): Fila[] =>
  ["finanzas", "erp"].map((modulo_codigo) => ({ usuario_id, modulo_codigo, origen: "prueba", estado: "activo", vencimiento: enDias(dias).toISOString() }));

function armar(extra: Partial<Tablas> = {}) {
  const tablas: Tablas = {
    eos_usuario_modulos: [...prueba("u1", 2), ...prueba("u2", -1), ...prueba("u3", 10)],
    usuarios: [
      { id: "u1", nombre: "Ana Paz", email: "ana@test.py" },
      { id: "u2", nombre: null, email: "dos@test.py" },
      { id: "u3", nombre: "Lejos", email: "tres@test.py" },
    ],
    eos_cuentas_v172: [
      { usuario_id: "u1", tipo: "real" },
      { usuario_id: "u2", tipo: "real" },
      { usuario_id: "u3", tipo: "real" },
    ],
    eos_followup_preferences: [],
    eos_correos_fin_de_prueba_v272: [],
    ...extra,
  };
  const enviados: CorreoFinDePrueba[] = [];
  const cupo = cupoFalso();
  const opciones = {
    appUrl: "https://app.test",
    secreto: "secreto",
    ahora: AHORA,
    cupo,
    enviar: async (c: CorreoFinDePrueba) => void enviados.push(c),
  };
  return { tablas, enviados, cupo, opciones, cliente: clienteFalso(tablas) as never };
}

test("a cada cuenta le llega el aviso que le toca, una sola vez", async () => {
  const { cliente, opciones, enviados, tablas, cupo } = armar();
  const r = await enviarFinDePrueba(cliente, opciones);

  assert.deepEqual(r.porPaso, { faltan3: 1, termino: 1 });
  assert.deepEqual(
    enviados.map((e) => [e.para, e.asunto]).sort(),
    [
      ["ana@test.py", "Tu mes de prueba de EOS termina el 1 de diciembre"],
      ["dos@test.py", "Terminó tu mes de prueba de EOS"],
    ],
  );
  assert.equal(enviados[0].replyTo, "soporte@transtech.com.py");
  assert.match(enviados[0].urlBaja, /\/api\/correos\/baja\?u=u[12]&t=/);
  assert.equal(tablas.eos_correos_fin_de_prueba_v272.length, 2);
  assert.ok(cupo.entregas.every(([, ok]) => ok));

  const otra = await enviarFinDePrueba(cliente, opciones);
  assert.equal(otra.enviados, 0, "la segunda corrida del día no repite");
});

test("no le escribe a quien ya pagó, a quien se dio de baja ni a cuentas que no son reales", async () => {
  const { cliente, opciones, enviados } = armar({
    eos_usuario_modulos: [
      ...prueba("u1", 2),
      ...prueba("u2", -1),
      ...prueba("u3", 1),
      // u1 pagó por la web: tiene un módulo pago vigente.
      { usuario_id: "u1", modulo_codigo: "finanzas", origen: "pago", estado: "activo", vencimiento: enDias(30).toISOString() },
    ],
    eos_followup_preferences: [{ usuario_id: "u2", correos_motivacionales: false }],
    eos_cuentas_v172: [
      { usuario_id: "u1", tipo: "real" },
      { usuario_id: "u2", tipo: "real" },
      { usuario_id: "u3", tipo: "prueba" },
    ],
  });
  const r = await enviarFinDePrueba(cliente, opciones);
  assert.equal(r.enviados, 0);
  assert.equal(enviados.length, 0);
});

test("un pago vencido no cuenta como acceso: el aviso sale igual", async () => {
  const { cliente, opciones, enviados } = armar({
    eos_usuario_modulos: [
      ...prueba("u1", 2),
      { usuario_id: "u1", modulo_codigo: "finanzas", origen: "pago", estado: "activo", vencimiento: enDias(-40).toISOString() },
    ],
  });
  await enviarFinDePrueba(cliente, opciones);
  assert.deepEqual(enviados.map((e) => e.para), ["ana@test.py"]);
});

test("sin cupo o si falla el envío, se suelta el reclamo para reintentar mañana", async () => {
  const { tablas, opciones } = armar();
  const cliente = clienteFalso(tablas) as never;
  const sinCupo = await enviarFinDePrueba(cliente, { ...opciones, cupo: cupoFalso(["u1"]) });
  assert.equal(sinCupo.sinCupo, 1);
  assert.deepEqual(tablas.eos_correos_fin_de_prueba_v272.map((f) => f.usuario_id), ["u2"]);

  const falla = await enviarFinDePrueba(cliente, {
    ...opciones,
    cupo: cupoFalso(),
    enviar: async () => {
      throw new Error("Resend caído");
    },
  });
  assert.equal(falla.fallidos, 1);
  assert.deepEqual(tablas.eos_correos_fin_de_prueba_v272.map((f) => f.usuario_id), ["u2"], "el de u1 se soltó");
});
