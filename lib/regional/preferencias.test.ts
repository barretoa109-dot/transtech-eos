import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";

import { idiomaDelDispositivo, idiomaEfectivo } from "./idiomas.ts";
import { guardarCambio, leerCambio, leerFila, PREFERENCIAS_INICIALES } from "./preferencias.ts";
import { conRespaldo, crearTraductor, type Textos } from "./textos.ts";

const leer = (idioma: string, archivo: string) =>
  JSON.parse(fs.readFileSync(new URL(`../../mensajes/${idioma}/${archivo}.json`, import.meta.url), "utf8"));

test("sin nada guardado: español de siempre y versión 0", () => {
  assert.deepEqual(leerFila(null), { preferencias: PREFERENCIAS_INICIALES, version: 0 });
});

test("un idioma o formato guardado que no está prendido no se aplica", () => {
  const { preferencias, version } = leerFila({ idioma: "de", formato: "de-DE", version: 3 });
  assert.deepEqual([preferencias.idioma, preferencias.formato, version], ["es", "es-PY", 3]);
  // Con la fila ya creada, `null` es "como el teléfono" porque la persona lo eligió.
  assert.equal(leerFila({ idioma: null, version: 3 }).preferencias.idioma, null);
  assert.equal(leerFila({ idioma: "es", version: 3 }).preferencias.idioma, "es");
});

test("EOS abre en español hasta que la persona elija, aunque el teléfono esté en inglés", () => {
  assert.equal(idiomaEfectivo(leerFila(null).preferencias.idioma, "en-US"), "es");
  assert.equal(idiomaEfectivo(leerFila({ idioma: null, version: 1 }).preferencias.idioma, "en-US"), "en");
  assert.equal(idiomaEfectivo(leerFila({ idioma: "pt", version: 1 }).preferencias.idioma, "en-US"), "pt");
});

test("un idioma que no está prendido no se aplica ni elegido ni por el dispositivo", () => {
  assert.equal(idiomaDelDispositivo("de-DE,de;q=0.9"), "es");
  assert.equal(idiomaDelDispositivo(null), "es");
  assert.equal(idiomaEfectivo("es", "en-US"), "es");
  assert.equal(idiomaEfectivo("zh", "zh-CN"), "es");
});

test("el cambio: acepta lo prendido y rechaza el resto con su código", () => {
  assert.deepEqual(leerCambio({ version: 0, idioma: "es" }), { cambio: { idioma: "es" }, version: 0 });
  assert.deepEqual(leerCambio({ version: 2, idioma: null, moneda_visual: "USD" }), {
    cambio: { idioma: null, moneda_visual: "USD" },
    version: 2,
  });
  const codigo = (c: unknown) => (leerCambio(c) as { codigo?: string }).codigo;
  assert.equal(codigo({ version: 0, idioma: "de" }), "idioma_no_disponible");
  assert.equal(codigo({ version: 0, formato: "en-US" }), "formato_no_disponible");
  assert.equal(codigo({ version: 0, moneda_visual: "toString" }), "moneda_no_disponible");
  for (const malo of [null, [], {}, { version: 0 }, { idioma: "es" }, { version: -1, idioma: "es" }, { version: 0, usuario_id: "x" }]) {
    assert.equal(codigo(malo), "cuerpo_invalido");
  }
});

test("lo que falta en una traducción se muestra en español, nunca un código", () => {
  const es = { common: leer("es", "common") } as Pick<Textos, "common">;
  const mezclado = conRespaldo(es, { common: { acciones: { guardar: "Save", cancelar: " " } } });
  const t = crearTraductor("en", "common", mezclado);
  assert.equal(t("acciones.guardar"), "Save");
  assert.equal(t("acciones.cancelar"), "Cancelar");
  assert.equal(t("monto.entendido", { monto: "₲ 1.500" }), "Leído como ₲ 1.500");
});

/** Una sola fila en memoria, con lo justo de supabase-js que usa `guardarCambio`. */
function tablaFalsa(fila: Record<string, unknown> | null) {
  const responder = (data: unknown, code?: string) => ({
    select: () => ({ maybeSingle: async () => ({ data, error: code ? { code } : null }) }),
  });
  return {
    from: () => ({
      insert: (nueva: Record<string, unknown>) => (fila ? responder(null, "23505") : responder((fila = nueva))),
      update: (cambio: Record<string, unknown>) => ({
        eq: (_: string, usuario: string) => ({
          eq: (_c: string, version: number) =>
            fila?.usuario_id === usuario && fila.version === version
              ? responder((fila = { ...fila, ...cambio }))
              : responder(null),
        }),
      }),
    }),
  };
}

test("guardar sube la versión, y quien leyó una vieja no pisa lo nuevo", async () => {
  const cliente = tablaFalsa(null);
  const primera = await guardarCambio(cliente, "ana", { moneda_visual: "USD" }, 0);
  assert.deepEqual([primera?.preferencias.moneda_visual, primera?.version], ["USD", 1]);
  assert.equal(await guardarCambio(cliente, "ana", { moneda_visual: "BRL" }, 0), null, "otro dispositivo creó la fila");

  const segunda = await guardarCambio(cliente, "ana", { moneda_visual: "BRL" }, 1);
  assert.deepEqual([segunda?.preferencias.moneda_visual, segunda?.version], ["BRL", 2]);
  assert.equal(await guardarCambio(cliente, "ana", { moneda_visual: "USD" }, 1), null);
});
