import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import ts from "typescript";

/*
 * iOS agranda la pantalla al tocar un campo con letra de menos de 16px, y en
 * la app queda así. Las hojas de estilo ya los ponen en 16; lo que se escapaba
 * era el tamaño escrito en el componente, que le gana a la hoja.
 */
const raiz = join(import.meta.dirname, "../../app/eos");

function tamanosDe(nodo: ts.Node): number[] {
  const hallados: number[] = [];
  const mirar = (n: ts.Node) => {
    if (ts.isPropertyAssignment(n) && n.name.getText() === "fontSize") {
      for (const numero of n.initializer.getText().match(/\d+(\.\d+)?/g) ?? []) hallados.push(Number(numero));
      return;
    }
    ts.forEachChild(n, mirar);
  };
  mirar(nodo);
  return hallados;
}

test("ningún campo de la app escribe una letra de menos de 16px", () => {
  const archivos = readdirSync(raiz, { recursive: true, encoding: "utf8" }).filter((a) => a.endsWith(".tsx"));
  const chicos: string[] = [];
  let campos = 0;

  for (const archivo of archivos) {
    const texto = readFileSync(join(raiz, archivo), "utf8");
    const fuente = ts.createSourceFile(archivo, texto, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);

    const mirar = (n: ts.Node) => {
      const esCampo =
        (ts.isJsxSelfClosingElement(n) || ts.isJsxOpeningElement(n)) &&
        /^(input|textarea|select)$/.test(n.tagName.getText());
      // `campo(ancho)` es el estilo compartido de los formularios de Finanzas.
      const esEstilo = ts.isFunctionDeclaration(n) && n.name?.text === "campo";
      if (esCampo) campos += 1;
      if ((esCampo || esEstilo) && tamanosDe(n).some((px) => px < 16)) {
        chicos.push(`${archivo}:${fuente.getLineAndCharacterOfPosition(n.getStart()).line + 1}`);
      }
      ts.forEachChild(n, mirar);
    };
    mirar(fuente);
  }

  assert.ok(campos > 50, "no se encontraron los campos: ¿cambió la carpeta?");
  assert.deepEqual(chicos, []);
});
