import assert from "node:assert/strict";
import { test } from "node:test";

import {
  contenidoCoincide,
  extensionDeCv,
  leerPostulacion,
  MAX_BYTES_CV,
  MAX_MOTIVO,
  nombreDelAdjunto,
  problemaDelCv,
  textoDelCorreo,
} from "./postulacion.ts";

const COMPLETA = {
  nombre: "Ana Pérez",
  email: "Ana@Correo.com",
  telefono: "+595 981 000 000",
  lugar: "Encarnación, Paraguay",
  motivo: "Vendo software hace dos años.",
  mayor: "si",
  acepta: "si",
};

function formulario(cambios: Partial<Record<keyof typeof COMPLETA, string>> = {}) {
  const datos = new FormData();
  for (const [campo, valor] of Object.entries({ ...COMPLETA, ...cambios })) datos.set(campo, valor);
  return datos;
}

test("lee una postulación completa", () => {
  const lectura = leerPostulacion(formulario());
  assert.ok(lectura.ok);
  assert.equal(lectura.postulacion.email, "ana@correo.com");
  assert.equal(lectura.postulacion.lugar, "Encarnación, Paraguay");
});

test("ningún dato puede faltar ni ser solo espacios", () => {
  for (const campo of ["nombre", "email", "telefono", "lugar", "motivo"] as const) {
    assert.equal(leerPostulacion(formulario({ [campo]: "   " })).ok, false, campo);
  }
});

test("sin mayoría de edad o sin permiso no se acepta", () => {
  assert.equal(leerPostulacion(formulario({ mayor: "" })).ok, false);
  assert.equal(leerPostulacion(formulario({ acepta: "" })).ok, false);
});

test("un correo mal escrito se rechaza", () => {
  for (const email of ["ana", "ana@correo", "a@b.com, c@d.com", "Ana <ana@correo.com>"]) {
    assert.equal(leerPostulacion(formulario({ email })).ok, false, email);
  }
});

test("el nombre queda en una línea: va en el asunto del correo", () => {
  const lectura = leerPostulacion(formulario({ nombre: "Ana\r\nBcc: otro@correo.com" }));
  assert.ok(lectura.ok);
  assert.doesNotMatch(lectura.postulacion.nombre, /[\r\n]/);
});

test("el motivo se corta en el largo que muestra el formulario", () => {
  const lectura = leerPostulacion(formulario({ motivo: "a".repeat(MAX_MOTIVO + 50) }));
  assert.ok(lectura.ok);
  assert.equal(lectura.postulacion.motivo.length, MAX_MOTIVO);
});

test("el CV es PDF o Word, con contenido y hasta 4 MB", () => {
  assert.equal(problemaDelCv({ name: "cv.PDF", size: MAX_BYTES_CV }), null);
  assert.equal(problemaDelCv({ name: "mi cv.docx", size: 10 }), null);
  assert.ok(problemaDelCv({ name: "cv.pdf", size: MAX_BYTES_CV + 1 }));
  assert.ok(problemaDelCv({ name: "cv.pdf", size: 0 }));
  assert.ok(problemaDelCv({ name: "cv.pdf.exe", size: 10 }));
  assert.equal(extensionDeCv("archivo.constructor"), null);
});

test("un archivo renombrado a PDF no pasa", () => {
  const bytes = (contenido: string) => new TextEncoder().encode(contenido);
  assert.equal(contenidoCoincide(bytes("%PDF-1.7"), "pdf"), true);
  assert.equal(contenidoCoincide(bytes("MZ programa"), "pdf"), false);
  assert.equal(contenidoCoincide(bytes("%P"), "pdf"), false);
});

test("el adjunto lleva el nombre de la persona, sin rutas ni símbolos", () => {
  assert.equal(nombreDelAdjunto("Ana Pérez", "pdf"), "CV - Ana Pérez.pdf");
  assert.equal(nombreDelAdjunto("../../<b>", "docx"), "CV - ....b.docx");
  assert.equal(nombreDelAdjunto("🙂", "pdf"), "CV - Postulante.pdf");
});

test("el correo trae todos los datos", () => {
  const lectura = leerPostulacion(formulario());
  assert.ok(lectura.ok);
  const correo = textoDelCorreo(lectura.postulacion);
  for (const valor of Object.values(lectura.postulacion)) assert.ok(correo.includes(valor), valor);
});
