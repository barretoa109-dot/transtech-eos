import assert from "node:assert/strict";
import test from "node:test";

import en from "../../mensajes/en/servidor.json" with { type: "json" };
import { formatearMonto } from "../finanzas/formato.ts";
import { crearFormato } from "./formato.ts";
import { conFrase, enEspanol, escribirFrase, frase } from "./frases.ts";
import { crearTraductor, type Textos } from "./textos.ts";

const enIngles = crearTraductor("en", "servidor", { servidor: en as unknown as Textos["servidor"] }) as unknown as Parameters<
  typeof escribirFrase
>[1];

test("una frase se escribe en español para el chat, los correos y los avisos", () => {
  assert.equal(enEspanol(frase("agenda.cobrar", { nombre: "Ana" })), "Cobrar a Ana");
});

test("el monto y la fecha viajan sin escribir, y cada idioma los pone como los dice", () => {
  const cierre = frase("seguimientos.cierre", {
    titulo: "Local 3",
    con_monto: "si",
    monto: { monto: 1500000, moneda: "PYG" },
    cuando: "paso",
    fecha: { dia: "2026-12-04" },
    dias: 1,
  });

  assert.equal(
    enEspanol(cierre),
    `«Local 3» (${formatearMonto(1500000, "PYG")}) tenía cierre estimado el 04/12, hace 1 día, y sigue abierta.`,
  );
  assert.equal(
    escribirFrase(cierre, enIngles, { ...crearFormato("en-US"), dinero: (n, m) => `${m} ${n}`, dia: () => "December 4", fecha: String }),
    "“Local 3” (PYG 1500000) was expected to close on December 4, 1 day ago, and is still open.",
  );
});

test("un nombre redactado por EOS lleva el español y la frase", () => {
  const f = frase("pagos.cuota", { nombre: "Ueno" });
  assert.deepEqual(conFrase(f), { descripcion: "Cuota — Ueno", frase: f });
});
