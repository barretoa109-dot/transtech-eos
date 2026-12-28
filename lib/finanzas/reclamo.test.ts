import assert from "node:assert/strict";
import { test } from "node:test";

import type { Hallazgo } from "./escudo.ts";
import { redactarReclamo } from "./reclamo.ts";

const h = (extra: Partial<Hallazgo>): Hallazgo => ({
  clave: "k",
  tipo: "debito_duplicado",
  descripcion: "FARMACIA  CATEDRAL\n0012",
  moneda: "PYG",
  monto: 85_000,
  por_anio: null,
  habitual: null,
  fecha: "2026-12-20",
  movimientos: ["a", "b"],
  fechas: ["2026-12-20", "2026-12-20"],
  ...extra,
});
const texto = (extra: Partial<Hallazgo>) => redactarReclamo({ hallazgo: h(extra) })?.mensaje ?? "";

test("cobro doble: fecha, monto, detalle, a quién y firma", () => {
  const r = redactarReclamo({ hallazgo: h({}), entidad: " Banco  Ejemplo ", nombreUsuario: "Ana Paz" })!;
  assert.match(r.mensaje, /^Estimados de Banco Ejemplo:\n/);
  assert.match(r.mensaje, /El 20\/12\/2026 me figuran dos cobros iguales de \S+\s85\.000 con el detalle «FARMACIA CATEDRAL 0012»/);
  assert.match(r.mensaje, /Ana Paz$/);
  assert.equal(new URL(r.enlaces.whatsapp).searchParams.get("text"), r.mensaje);
  assert.equal(new URL(r.enlaces.correo).searchParams.get("subject"), r.asunto);
});

test("sin entidad ni nombre no quedan huecos", () => {
  assert.match(texto({}), /^Estimados:\n/);
  assert.match(texto({}), /por escrito\.$/);
  assert.doesNotMatch(texto({ tipo: "comision", descripcion: "" }), /detalle|«|undefined|null/);
});

test("cobro repetido: nombra las dos fechas", () => {
  const m = texto({ tipo: "cobro_repetido", fecha: "2026-12-15", fechas: ["2026-12-05", "2026-12-15"] });
  assert.match(m, /El 15\/12\/2026 me figura/);
  assert.match(m, /ya me habían cobrado el 05\/12\/2026\./);
});

test("un cargo nuevo pide explicación; uno que subió, la diferencia", () => {
  assert.match(texto({ tipo: "comision", monto: 5_500 }), /contrato o del tarifario[^]*devuelvan \S+\s5\.500/);
  assert.match(texto({ tipo: "comision", monto: 35_000, habitual: 20_000 }), /lo habitual era \S+\s20\.000[^]*la diferencia/);
});

test("una suscripción no se reclama", () => {
  assert.equal(redactarReclamo({ hallazgo: h({ tipo: "suscripcion" }) }), null);
});
