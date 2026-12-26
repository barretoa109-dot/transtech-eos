import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";

import bienvenida from "../../mensajes/es/bienvenida.json" with { type: "json" };
import { claseDeAdjuntos, textoPorDefecto } from "../eos/adjuntos.ts";
import { etiquetaDeAdjuntos, separarReferencia, textoSinReferenciaDeFotos } from "../eos/fotos-chat.ts";
import { RUBROS } from "../eos/rubros.ts";
import { IDIOMAS_COMPLETOS, type Idioma } from "./idiomas.ts";
import { crearTraductor, type Textos } from "./textos.ts";

const chat = (idioma: Idioma) => {
  const textos = JSON.parse(fs.readFileSync(new URL(`../../mensajes/${idioma}/chat.json`, import.meta.url), "utf8"));
  return crearTraductor(idioma, "chat", { chat: textos } as Pick<Textos, "chat">);
};

const adjunto = (tipo: string, i = 1) => ({ nombre: `a${i}.x`, tipo, base64: "x" });

test("el pedido que completa la app se reconoce y se esconde en cada idioma", () => {
  for (const idioma of IDIOMAS_COMPLETOS) {
    for (const tipos of [["image/png"], ["image/png", "image/png"], ["video/mp4"], ["video/mp4", "video/mp4"], ["image/png", "video/mp4"]]) {
      const pedido = chat(idioma)(`pedido.${claseDeAdjuntos(tipos.map((t) => adjunto(t)))}`, {
        cantidad: tipos.length,
        nombre: "a.x",
      });
      const guardado = `${pedido}\n\n[${etiquetaDeAdjuntos(tipos)}: ${tipos.map((_, i) => `a${i}.x`).join(", ")}]`;
      assert.equal(textoSinReferenciaDeFotos(guardado, tipos.length), "", `${idioma}: ${pedido}`);
    }
  }
});

test("en español el pedido es el mismo que por WhatsApp", () => {
  for (const tipos of [["image/png"], ["audio/wav"], ["application/pdf"], ["audio/wav", "audio/wav"], ["image/png", "text/csv"]]) {
    const adjuntos = tipos.map((t) => adjunto(t));
    const datos = { cantidad: adjuntos.length, nombre: adjuntos[0].nombre };
    assert.equal(chat("es")(`pedido.${claseDeAdjuntos(adjuntos)}`, datos), textoPorDefecto(adjuntos));
  }
});

test("la línea de adjuntos se separa del texto, y un corchete cualquiera no", () => {
  assert.deepEqual(separarReferencia("Mirá esto\n\n[Archivos adjuntos: a.pdf, b.png]"), {
    texto: "Mirá esto",
    etiqueta: "archivos",
    nombres: "a.pdf, b.png",
  });
  assert.equal(separarReferencia("Pagar [nota: urgente]"), null);
  assert.equal(separarReferencia("hola"), null);
});

test("los ejemplos por rubro: en español son los de siempre, y en todos se deja escrita una palabra", () => {
  for (const { clave, etiqueta, venta, compra, tercero } of RUBROS) {
    const t = chat("es");
    assert.deepEqual(
      [t(`rubros.${clave}.venta`), t(`rubros.${clave}.compra`), t(`rubros.${clave}.tercero`), t(`rubros.${clave}.tercero_relleno`)],
      [venta, compra, tercero.titulo, tercero.relleno],
    );
    assert.equal(bienvenida.rubro.nombres[clave], etiqueta);
    for (const idioma of IDIOMAS_COMPLETOS) assert.match(chat(idioma)(`rubros.${clave}.venta`), /^\S+ \S/);
  }
});
