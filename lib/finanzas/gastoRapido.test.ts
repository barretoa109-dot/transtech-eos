import assert from "node:assert/strict";
import { test } from "node:test";

import { confirmar, interpretar, leerFecha, leerMonto, noEsGastoSuelto, numeroEscrito } from "./gastoRapido.ts";

const HOY = "2026-08-25";

/* ==================== MONTOS COMO LOS ESCRIBE LA GENTE ==================== */

test("entiende 'mil'", () => {
  assert.equal(leerMonto("gasté 50 mil en nafta")?.monto, 50_000);
});

test("entiende 'millones' con decimal", () => {
  assert.equal(leerMonto("cobré 1,5 millones")?.monto, 1_500_000);
});

test("entiende 'un millón' escrito con número", () => {
  assert.equal(leerMonto("2 millones")?.monto, 2_000_000);
});

test("entiende 'lucas'", () => {
  assert.equal(leerMonto("300 lucas")?.monto, 300_000);
});

test("entiende la k", () => {
  assert.equal(leerMonto("50k de super")?.monto, 50_000);
});

test("sigue entendiendo el formato de siempre", () => {
  assert.equal(leerMonto("1.500.000")?.monto, 1_500_000);
});

test("detecta dólares", () => {
  const m = leerMonto("pagué 200 usd de hosting");
  assert.equal(m?.monto, 200);
  assert.equal(m?.moneda, "USD");
});

test("sin número no inventa un monto", () => {
  // Guardrail 3: mejor decir "no te entendí" que guardar algo inventado.
  assert.equal(leerMonto("gasté bastante en el super"), null);
  assert.equal(interpretar("gasté bastante", HOY), null);
});

/* ==================== DIRECCIÓN ==================== */

test("'gasté' es plata que sale", () => {
  const g = interpretar("gasté 50 mil en nafta", HOY)!;
  assert.equal(g.tipo, "gasto");
  assert.equal(g.monto, 50_000);
});

test("'cobré' es plata que entra", () => {
  const g = interpretar("cobré 1.200.000 de Juan", HOY)!;
  assert.equal(g.tipo, "ingreso");
  assert.equal(g.monto, 1_200_000);
});

test("'me pagaron' también es plata que entra", () => {
  assert.equal(interpretar("me pagaron 800 mil", HOY)?.tipo, "ingreso");
});

test("sin verbo asume gasto, pero con menos confianza", () => {
  const conVerbo = interpretar("gasté 50 mil en nafta", HOY)!;
  const sinVerbo = interpretar("50 mil nafta", HOY)!;

  assert.equal(sinVerbo.tipo, "gasto");
  assert.ok(sinVerbo.confianza < conVerbo.confianza);
});

/* ==================== DESCRIPCIÓN Y FECHA ==================== */

test("la descripción queda limpia de verbo, monto y relleno", () => {
  assert.equal(interpretar("gasté 50 mil en nafta", HOY)?.descripcion, "nafta");
  assert.equal(interpretar("pagué 120 mil de luz", HOY)?.descripcion, "luz");
});

test("sin descripción usable no queda vacía", () => {
  assert.equal(interpretar("gasté 50 mil", HOY)?.descripcion, "Efectivo");
});

test("'ayer' corre la fecha un día", () => {
  assert.equal(leerFecha("gasté 50 mil ayer", HOY), "2026-08-24");
  assert.equal(leerFecha("anteayer puse 100 mil", HOY), "2026-08-23");
});

test("'ayer' no queda pegado en la descripción", () => {
  const g = interpretar("ayer gasté 50 mil en nafta", HOY)!;
  assert.equal(g.descripcion, "nafta");
  assert.equal(g.fecha, "2026-08-24");
});

/* ==================== LA DEVOLUCIÓN ==================== */

test("le devuelve al usuario lo que entendió", () => {
  // Como esto se guarda sin pedir confirmación —para que cueste una línea—,
  // la única defensa contra un error de lectura es que el usuario lo VEA.
  const g = interpretar("gasté 50 mil en nafta", HOY)!;
  assert.equal(confirmar(g), "Salió ₲ 50.000 — nafta");
});

test("la devolución distingue lo que entra", () => {
  const g = interpretar("cobré 1,5 millones de Marta", HOY)!;
  assert.equal(confirmar(g), "Entró ₲ 1.500.000 — Marta");
});

test("un texto larguísimo se rechaza en vez de recortarse", () => {
  // Esta vía es para una línea. Un párrafo entero es otra cosa y adivinar
  // cuál es el gasto adentro sería inventar.
  assert.equal(interpretar("a".repeat(250), HOY), null);
});

// El caso real del 2026-09-25: "gasté 14.550gs en Punto Farma" se guardó como
// ₲ 14 con "550gs Punto Farma" de descripción.
test("la moneda pegada al número no corta el importe", () => {
  const g = interpretar("gasté 14.550gs en Punto Farma", "2026-09-25");
  assert.equal(g?.monto, 14_550);
  assert.equal(g?.descripcion, "Punto Farma");
});

test("el punto separa miles, también con ₲ adelante o 'gs' separado", () => {
  assert.equal(leerMonto("₲14.550 farmacia")?.monto, 14_550);
  assert.equal(leerMonto("pagué 14.550 gs de luz")?.monto, 14_550);
  assert.equal(leerMonto("pagué 14.550 de luz")?.monto, 14_550);
});

test("coma con tres dígitos sin multiplicador son miles", () => {
  assert.equal(numeroEscrito("14,550"), 14_550);
  assert.equal(numeroEscrito("1,5", true), 1.5);
  assert.equal(numeroEscrito("14.550"), 14_550);
  assert.equal(numeroEscrito("2.500.000"), 2_500_000);
  assert.equal(numeroEscrito("abc"), null);
});

test("la k pegada sigue siendo mil", () => {
  assert.equal(leerMonto("50k de super")?.monto, 50_000);
});

/* ==================== LO QUE NO ES UN GASTO SUELTO ==================== */

test("caso real del 27/09: una corrección de un fijo no se guarda como gasto nuevo", () => {
  assert.ok(noEsGastoSuelto("OpenAI y Claude Pro son 120.000gs mensuales, no 120gs"));
  assert.ok(noEsGastoSuelto("donde dice 120 en Claude cambiá a 120.000"));
  assert.ok(noEsGastoSuelto("el de la farmacia estaba mal, eran 22 mil"));
});

test("un gasto que se repite va al chat, que lo anota como fijo", () => {
  assert.ok(noEsGastoSuelto("Netflix 60 mil por mes"));
  assert.ok(noEsGastoSuelto("alquiler 2 millones cada mes"));
});

test("un gasto normal pasa", () => {
  assert.equal(noEsGastoSuelto("gasté 50 mil en nafta"), null);
  assert.equal(noEsGastoSuelto("almuerzo 35.000"), null);
  assert.equal(noEsGastoSuelto("cobré 1,5 millones de Juan"), null);
  assert.equal(noEsGastoSuelto("super 120 mil, no incluye la carne"), null);
});

/* ==================== PALABRAS ENTERAS, Y EN INGLÉS Y PORTUGUÉS ==================== */

test("un verbo adentro de otra palabra no decide si entró o salió", () => {
  assert.equal(interpretar("almuerzo en el centro 50 mil", HOY)?.tipo, "gasto");
  assert.equal(interpretar("me pagaron el día 200 mil", HOY)?.tipo, "ingreso");
});

test("un punto con una o dos cifras detrás es decimal", () => {
  assert.equal(leerMonto("12.50 usd")?.monto, 12.5);
  assert.equal(leerMonto("cobré 1.5 millones")?.monto, 1_500_000);
  assert.equal(leerMonto("$1,250.75")?.monto, 1250.75);
  assert.equal(leerMonto("gasté 12.50"), null);
});

test("entiende los ejemplos que muestra la app en inglés y en portugués", () => {
  for (const [texto, tipo, monto, descripcion] of [
    ["Spent 35 thousand on lunch", "gasto", 35_000, "lunch"],
    ["Received my salary 3.500.000", "ingreso", 3_500_000, "salary"],
    ["got paid 2 million", "ingreso", 2_000_000, "Efectivo"],
    ["Gastei 35 mil no almoço", "gasto", 35_000, "almoço"],
    ["Recebi o salário 3.500.000", "ingreso", 3_500_000, "salário"],
    ["Paguei 2 milhões", "gasto", 2_000_000, "Efectivo"],
  ] as const) {
    const g = interpretar(texto, HOY);
    assert.deepEqual([g?.tipo, g?.monto, g?.descripcion], [tipo, monto, descripcion], texto);
  }
  assert.equal(leerFecha("bought bread yesterday", HOY), leerFecha("ayer", HOY));
  assert.equal(leerFecha("comprei pão anteontem", HOY), leerFecha("anteayer", HOY));
  assert.ok(noEsGastoSuelto("Netflix 60 thousand monthly"));
  assert.ok(noEsGastoSuelto("academia 200 mil todo mês"));
});

/* ==================== CUÁL DE LOS NÚMEROS ES LA PLATA ==================== */

test("gana el número que es plata, no el primero de la línea", () => {
  for (const [texto, monto] of [
    ["compré 3 remeras por 150 mil", 150_000],
    ["2 kg de carne 90.000", 90_000],
    ["cuota 3 de 12 500 mil", 500_000],
    ["25/12 regalo 50 mil", 50_000],
    ["nafta 95 200 mil", 200_000],
    ["1 500 000 alquiler", 1_500_000],
    ["Gs 1 500 pan", 1_500],
    ["500g de queso 25.000", 25_000],
    ["10% de descuento 90.000 zapatillas", 90_000],
    ["2 millones y medio", 2_500_000],
    ["1 millón 500 mil heladera", 1_500_000],
    ["gasté medio millón", 500_000],
    ["gasté un millón y medio", 1_500_000],
    ["2 palos", 2_000_000],
    ["agua 2000", 2_000],
  ] as const) {
    assert.equal(leerMonto(texto)?.monto, monto, texto);
  }
});

test("si no queda claro cuál es, no elige", () => {
  for (const texto of [
    "50.000 pan y 20.000 leche",
    "2 remeras de 150 mil cada una",
    "cien mil nafta 95",
    "2 millones 300 moto",
    "almuerzo 50",
    "regalo 1.50.000",
  ]) {
    assert.equal(leerMonto(texto), null, texto);
  }
  // Con la moneda escrita sí: dijo que son quinientos.
  assert.equal(leerMonto("caramelo 500 gs")?.monto, 500);
});

test("cada moneda es la suya", () => {
  for (const [texto, moneda, monto] of [
    ["50 reales almuerzo", "BRL", 50],
    ["R$ 120 hotel", "BRL", 120],
    ["20 euros taxi", "EUR", 20],
    ["3000 pesos remís", "ARS", 3_000],
    ["pagué 100 dólares de hosting", "USD", 100],
    ["$20 uber", "USD", 20],
  ] as const) {
    const g = interpretar(texto, HOY);
    assert.deepEqual([g?.moneda, g?.monto], [moneda, monto], texto);
  }
  assert.equal(confirmar(interpretar("50 reales almuerzo", HOY)!), "Salió R$ 50 — almuerzo");
  assert.equal(leerMonto("200", "USD")?.moneda, "USD");
});

test("la plata que me mandan entra", () => {
  for (const texto of [
    "me depositaron 2 millones",
    "me transfirieron 200 mil de Juan",
    "me devolvieron 50 mil",
    "gané 300 mil",
    "sueldo 4 millones",
    "sueldo de diciembre 4.500.000",
    "aguinaldo 3 millones",
  ]) {
    assert.equal(interpretar(texto, HOY)?.tipo, "ingreso", texto);
  }
  // Pagarle el sueldo a otro es un gasto.
  assert.equal(interpretar("sueldo de María 2 millones", HOY)?.tipo, "gasto");
  assert.equal(interpretar("me transfirieron 200 mil de Juan", HOY)?.descripcion, "Juan");
});

test("un importe seguido de algo que se cuenta sigue siendo plata", () => {
  for (const [texto, monto] of [
    ["840.000 cuota de facultad", 840_000],
    ["1 500 000 cuota del auto", 1_500_000],
    ["50.000 horas extras", 50_000],
    ["heladera 6 cuotas de 500.000", 500_000],
    ["150 mil cuota del club", 150_000],
  ] as const) {
    assert.equal(leerMonto(texto)?.monto, monto, texto);
  }
  // Una cantidad sola no es un importe.
  assert.equal(leerMonto("me faltan 6 cuotas"), null);
});
