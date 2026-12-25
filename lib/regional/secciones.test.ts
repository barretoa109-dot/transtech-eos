import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

import { buscarFunciones, SECCIONES, TAMBIEN, type Espacio } from "../../app/eos/components/espacios.ts";
import { traducirSeccion, type TextosDeSecciones } from "./secciones.ts";

const leer = (idioma: string): NonNullable<TextosDeSecciones> =>
  JSON.parse(fs.readFileSync(new URL(`../../mensajes/${idioma}/secciones.json`, import.meta.url), "utf8"));

test("mensajes/es/secciones.json dice lo mismo que espacios.ts", () => {
  const textos = leer("es");
  for (const seccion of Object.values(SECCIONES)) {
    const propios = textos[seccion.id];
    assert.ok(propios, `falta la sección ${seccion.id}`);
    assert.deepEqual([propios.etiqueta, propios.detalle], [seccion.etiqueta, seccion.detalle], seccion.id);
    for (const parte of seccion.partes) {
      const suya: { etiqueta: string; explica?: string; busca?: string } | undefined = propios.partes[parte.clave];
      const lugar = `${seccion.id}/${parte.clave}`;
      assert.ok(suya, `falta la parte ${lugar}`);
      assert.deepEqual([suya.etiqueta, suya.explica ?? "", suya.busca], [parte.etiqueta, parte.explica, TAMBIEN[lugar]], lugar);
    }
  }
});

test("el buscador encuentra en el idioma que se está viendo", () => {
  const primera = (idioma: string, texto: string, espacio: Espacio) => {
    const [f] = buscarFunciones(texto, espacio, [], (s) => traducirSeccion(s, leer(idioma)));
    return f ? `${f.seccion.id}/${f.parte.clave}` : null;
  };
  assert.equal(primera("en", "rent", "personal"), "pagos/fijos");
  assert.equal(primera("en", "cards", "personal"), "cuentas/tarjetas");
  assert.equal(primera("pt", "salários", "negocio"), "compras/fijos");
  assert.equal(primera("pt", "estoque", "negocio"), "catalogo/inventario");
  assert.equal(primera("en", "alquiler", "personal"), null);
});

test("una parte sin traducir queda en español", () => {
  const { cuentas } = SECCIONES;
  assert.equal(traducirSeccion(cuentas, {}), cuentas);
  const traducida = traducirSeccion(cuentas, { cuentas: { etiqueta: "Accounts", detalle: "x", partes: {} } });
  assert.equal(traducida.etiqueta, "Accounts");
  assert.equal(traducida.partes[0].etiqueta, cuentas.partes[0].etiqueta);
});
