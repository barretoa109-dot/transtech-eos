#!/usr/bin/env node
/**
 * Que EOS se pueda usar en otro idioma, y que siga pudiéndose.
 *
 *     npm run idiomas                   revisa
 *     npm run idiomas -- --actualizar   baja los topes que ya se cumplieron
 *
 * Falla si:
 *
 *  1. a un idioma de `IDIOMAS_COMPLETOS` le falta una clave, o en cualquiera los datos entre
 *     llaves no son los mismos que en español;
 *  2. un texto pasa el largo declarado para su clave en `mensajes/largos.json`;
 *  3. un archivo de pantalla tiene más textos sueltos que su tope en
 *     `mensajes/sueltos.json`. Un archivo que no está en la lista tiene tope 0:
 *     lo nuevo nace traducible.
 *
 * El punto 3 es un trinquete, como `lint:tope`: la deuda solo baja. Va por
 * archivo y no con un total para que dos PRs que tocan pantallas distintas no
 * se choquen, y para decir en qué línea está el texto nuevo. Cambiarle las
 * palabras a un texto que ya existe no suma.
 *
 * Qué cuenta como texto suelto: lo que se escribe entre etiquetas, los
 * atributos que se leen (`placeholder`, `aria-label`...) y los avisos que se
 * pasan a `setError` y parecidos. NO ve los textos guardados en objetos o
 * constantes, ni los que devuelve `lib/`: que dé 0 no prueba que una pantalla
 * esté traducida entera.
 *
 * `app/admin` queda afuera: la usa solo el dueño.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { parse, TYPE } from "@formatjs/icu-messageformat-parser";
import ts from "typescript";

import { ARCHIVOS, IDIOMAS, IDIOMAS_COMPLETOS } from "../lib/regional/idiomas.ts";

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SUELTOS = path.join(RAIZ, "mensajes", "sueltos.json");
const actualizar = process.argv.includes("--actualizar");
const problemas = [];

// ------------------------------------------------------------
// 1 y 2. Los archivos de textos
// ------------------------------------------------------------

function aplanar(rama, prefijo, salida = new Map()) {
  for (const [clave, valor] of Object.entries(rama)) {
    const ruta = `${prefijo}.${clave}`;
    if (typeof valor === "string") salida.set(ruta, valor);
    else aplanar(valor, ruta, salida);
  }
  return salida;
}

function leerIdioma(idioma) {
  const textos = new Map();
  for (const archivo of ARCHIVOS) {
    const ruta = path.join(RAIZ, "mensajes", idioma, `${archivo}.json`);
    if (fs.existsSync(ruta)) aplanar(JSON.parse(fs.readFileSync(ruta, "utf8")), archivo, textos);
  }
  return textos;
}

/** Los datos que pide un texto: `{monto}`, `{meses, plural, …}`, y también los de adentro. */
function datosDe(texto) {
  const datos = new Set();
  const recorrer = (partes) => {
    for (const parte of partes) {
      if (parte.type === TYPE.literal || parte.type === TYPE.pound) continue;
      datos.add(`${TYPE[parte.type]} ${parte.value}`);
      if (parte.options) for (const opcion of Object.values(parte.options)) recorrer(opcion.value);
      if (parte.children) recorrer(parte.children);
    }
  };
  recorrer(parse(texto));
  return [...datos].sort().join(", ");
}

const espanol = leerIdioma("es");
const largos = JSON.parse(fs.readFileSync(path.join(RAIZ, "mensajes", "largos.json"), "utf8"));

for (const clave of Object.keys(largos)) {
  if (!espanol.has(clave)) problemas.push(`mensajes/largos.json: "${clave}" no existe en español.`);
}

for (const idioma of IDIOMAS) {
  const textos = leerIdioma(idioma);
  const completo = IDIOMAS_COMPLETOS.includes(idioma);

  for (const clave of espanol.keys()) {
    if (completo && !textos.get(clave)?.trim()) problemas.push(`${idioma}: falta "${clave}".`);
  }

  for (const [clave, texto] of textos) {
    if (!espanol.has(clave)) {
      problemas.push(`${idioma}: "${clave}" no existe en español.`);
      continue;
    }
    try {
      const [aca, alla] = [datosDe(texto), datosDe(espanol.get(clave))];
      if (aca !== alla) problemas.push(`${idioma}: "${clave}" usa {${aca}} y en español {${alla}}.`);
    } catch (error) {
      problemas.push(`${idioma}: "${clave}" está mal escrita (${error.message}).`);
    }
    if (largos[clave] && [...texto].length > largos[clave]) {
      problemas.push(`${idioma}: "${clave}" tiene ${[...texto].length} letras y entran ${largos[clave]}: "${texto}".`);
    }
  }
}

// ------------------------------------------------------------
// 3. Los textos sueltos en las pantallas
// ------------------------------------------------------------

const ATRIBUTOS = new Set([
  "placeholder", "title", "alt", "label", "aria-label", "aria-description", "aria-placeholder", "aria-roledescription",
  "aria-valuetext",
]);
const AVISOS = /^(set(Error|Aviso|Mensaje)\w*|alFallar)$/;
/** Se escriben igual en todos los idiomas. */
const NOMBRES = /\b(EOS|Pay|TransTech|WhatsApp|Bancard|Google|Apple|Gmail|Excel|Word|PDF|CSV|RUC|IVA|SIPAP|PYG|USD|BRL|ARS|EUR|Gs|US|AR)\b/g;

const esTexto = (s) => /\p{L}{2,}/u.test(s.replace(NOMBRES, ""));

/** Los textos que una expresión puede terminar mostrando; no los que solo compara. */
function visibles(nodo) {
  if (!nodo) return [];
  if (ts.isStringLiteralLike(nodo)) return esTexto(nodo.text) ? [nodo] : [];
  if (ts.isTemplateExpression(nodo)) {
    const fijo = [nodo.head.text, ...nodo.templateSpans.map((s) => s.literal.text)].join(" ");
    return [...(esTexto(fijo) ? [nodo] : []), ...nodo.templateSpans.flatMap((s) => visibles(s.expression))];
  }
  if (ts.isParenthesizedExpression(nodo) || ts.isAsExpression(nodo) || ts.isJsxExpression(nodo)) {
    return visibles(nodo.expression);
  }
  if (ts.isConditionalExpression(nodo)) return [...visibles(nodo.whenTrue), ...visibles(nodo.whenFalse)];
  if (ts.isBinaryExpression(nodo)) {
    const op = nodo.operatorToken.kind;
    if (op === ts.SyntaxKind.AmpersandAmpersandToken) return visibles(nodo.right);
    if ([ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.PlusToken].includes(op)) {
      return [...visibles(nodo.left), ...visibles(nodo.right)];
    }
  }
  return [];
}

function textosSueltos(codigo, archivo) {
  const fuente = ts.createSourceFile(archivo, codigo, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const encontrados = [];

  const recorrer = (nodo) => {
    // El CSS de `<style jsx>` va entre etiquetas y no es un texto.
    if (ts.isJsxElement(nodo) && nodo.openingElement.tagName.getText() === "style") return;

    if (ts.isJsxText(nodo)) {
      if (esTexto(nodo.text)) encontrados.push(nodo);
    } else if (ts.isJsxAttribute(nodo)) {
      if (ATRIBUTOS.has(nodo.name.getText())) encontrados.push(...visibles(nodo.initializer));
    } else if (ts.isJsxExpression(nodo) && !ts.isJsxAttribute(nodo.parent)) {
      encontrados.push(...visibles(nodo));
    } else if (ts.isCallExpression(nodo) && ts.isIdentifier(nodo.expression) && AVISOS.test(nodo.expression.text)) {
      encontrados.push(...nodo.arguments.flatMap(visibles));
    }
    ts.forEachChild(nodo, recorrer);
  };
  recorrer(fuente);

  return encontrados.map((nodo) => {
    const inicio = nodo.getStart();
    const salto = ts.isJsxText(nodo) ? nodo.text.length - nodo.text.trimStart().length : 0;
    return {
      linea: fuente.getLineAndCharacterOfPosition(ts.isJsxText(nodo) ? nodo.pos + salto : inicio).line + 1,
      texto: nodo.getText().trim().replace(/\s+/g, " ").slice(0, 70),
    };
  });
}

function pantallas(carpeta) {
  return fs.readdirSync(path.join(RAIZ, carpeta), { withFileTypes: true }).flatMap((e) => {
    const ruta = `${carpeta}/${e.name}`;
    if (e.isDirectory()) return ruta === "app/admin" ? [] : pantallas(ruta);
    return ruta.endsWith(".tsx") ? [ruta] : [];
  });
}

const topes = JSON.parse(fs.readFileSync(SUELTOS, "utf8"));
const hoy = {};
let total = 0;

for (const archivo of [...pantallas("app"), ...pantallas("components")].sort()) {
  const sueltos = textosSueltos(fs.readFileSync(path.join(RAIZ, archivo), "utf8"), archivo);
  const tope = topes[archivo] ?? 0;
  total += sueltos.length;
  if (sueltos.length > 0) hoy[archivo] = Math.min(sueltos.length, tope);

  if (sueltos.length > tope) {
    const lista = sueltos.map((s) => `      ${archivo}:${s.linea}  ${s.texto}`);
    problemas.push(
      `${archivo}: ${sueltos.length} textos sueltos y el tope es ${tope}. Los nuevos van en mensajes/ (ver docs/idiomas.md).\n` +
        lista.slice(0, 40).join("\n") +
        (lista.length > 40 ? `\n      … y ${lista.length - 40} más` : ""),
    );
  }
}

if (actualizar) {
  const conTope = Object.fromEntries(Object.entries(hoy).filter(([, n]) => n > 0));
  fs.writeFileSync(SUELTOS, `${JSON.stringify(conTope, null, 2)}\n`);
} else {
  for (const [archivo, tope] of Object.entries(topes)) {
    if ((hoy[archivo] ?? 0) < tope) {
      problemas.push(
        `${archivo}: bajó de ${tope} a ${hoy[archivo] ?? 0} textos sueltos. ` +
          "Corré `npm run idiomas -- --actualizar` y commiteá mensajes/sueltos.json.",
      );
    }
  }
}

if (problemas.length > 0) {
  console.error(`\n${problemas.length} problema(s) de idiomas:\n`);
  for (const p of problemas) console.error(`  · ${p}`);
  process.exit(1);
}

console.log(
  `Idiomas sanos: ${espanol.size} textos en ${IDIOMAS_COMPLETOS.join(", ")}; ` +
    `quedan ${total} sueltos en ${Object.keys(hoy).length} pantallas.`,
);
