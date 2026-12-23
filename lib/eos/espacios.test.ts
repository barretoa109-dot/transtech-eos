import assert from "node:assert/strict";
import test from "node:test";

import {
  COMUNES,
  PROXIMAMENTE,
  SECCIONES,
  destinoDesdeUrl,
  espacioDe,
  parteValida,
  seccionesDe,
} from "../../app/eos/components/espacios.ts";

test("los enlaces viejos de los correos siguen llevando a la misma función", () => {
  assert.deepEqual(destinoDesdeUrl("briefing"), { destino: "numeros", parte: "briefing" });
  assert.deepEqual(destinoDesdeUrl("perfil"), { destino: "ajustes", parte: "cuenta" });
  assert.deepEqual(destinoDesdeUrl("calendario"), { destino: "agenda" });
  assert.deepEqual(destinoDesdeUrl("gastos"), { destino: "inicio", espacio: "personal" });
  assert.deepEqual(destinoDesdeUrl("negocio"), { destino: "inicio", espacio: "negocio" });
  assert.deepEqual(destinoDesdeUrl("crm"), { destino: "clientes" });
  assert.deepEqual(destinoDesdeUrl("decisions"), { destino: "decisiones" });
  assert.deepEqual(destinoDesdeUrl("n-fijos"), { destino: "compras", parte: "fijos" });
  assert.deepEqual(destinoDesdeUrl("chat"), { destino: "chat" });
  assert.equal(destinoDesdeUrl("cualquiera"), null);
  assert.equal(destinoDesdeUrl("toString"), null);
  assert.equal(destinoDesdeUrl(null), null);
});

test("un enlace a una parte que no existe abre la primera de la sección", () => {
  assert.deepEqual(destinoDesdeUrl("pagos", "curva"), { destino: "pagos", parte: "curva" });
  assert.deepEqual(destinoDesdeUrl("pagos", "inventada"), { destino: "pagos", parte: "fijos" });
  assert.equal(parteValida("numeros", undefined), "resultado");
});

test("las partes de los enlaces viejos existen de verdad", () => {
  for (const vista of ["perfil", "briefing", "learnings", "p-fijos", "p-viene", "p-ajustes", "n-compras", "n-fijos", "n-ajustes"]) {
    const llegada = destinoDesdeUrl(vista);
    assert.ok(llegada?.parte, vista);
    const seccion = SECCIONES[llegada.destino as keyof typeof SECCIONES];
    assert.ok(seccion.partes.some((p) => p.clave === llegada.parte), vista);
  }
});

test("cada destino sabe de qué espacio es", () => {
  assert.equal(espacioDe("pagos"), "personal");
  assert.equal(espacioDe("ventas"), "negocio");
  assert.equal(espacioDe("agenda"), null);
  assert.equal(espacioDe("chat"), null);
});

test("un negocio que apaga el catálogo no lo ve en el menú, y lo demás queda", () => {
  const ids = seccionesDe("negocio", ["catalogo"]).map((s) => s.id);
  assert.equal(ids.includes("catalogo"), false);
  assert.equal(ids.includes("clientes"), true);
  assert.equal(ids.includes("ventas"), true);
  assert.equal(seccionesDe("negocio").some((s) => s.id === "catalogo"), true);
});

test("todas las secciones se alcanzan desde el menú", () => {
  const alcanzables = new Set([
    ...seccionesDe("personal").map((s) => s.id),
    ...seccionesDe("negocio").map((s) => s.id),
    ...COMUNES,
    ...PROXIMAMENTE,
  ]);
  assert.deepEqual([...alcanzables].sort(), Object.keys(SECCIONES).sort());
});
