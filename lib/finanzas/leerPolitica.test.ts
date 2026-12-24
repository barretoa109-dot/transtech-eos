import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";

import { leerPanoramaPersonal } from "./leerCalendario.ts";
import { leerPoliticaPersonal } from "./leerPolitica.ts";
import type { ClienteSinTipos } from "../supabase/sin-tipos.ts";

const HOY = "2026-12-24";

/** Un cliente que contesta cada tabla con lo que se le da. */
function cliente(tablas: Record<string, unknown[] | "error">): ClienteSinTipos {
  return {
    from(tabla: string) {
      const filas = tablas[tabla] ?? [];
      const respuesta = filas === "error" ? { data: null, error: { message: "caída" } } : { data: filas, error: null };
      const consulta: Record<string, unknown> = {
        maybeSingle: async () => ({ ...respuesta, data: respuesta.data?.[0] ?? null }),
        then: (listo: (r: unknown) => unknown) => Promise.resolve(respuesta).then(listo),
      };
      for (const m of ["select", "eq", "neq", "gte", "lte", "order", "range"]) consulta[m] = () => consulta;
      return consulta;
    },
  } as unknown as ClienteSinTipos;
}

const CUENTA = { usuario_id: "u", moneda: "PYG", saldo_declarado: 5_000_000, saldo_declarado_el: "2026-12-20" };
// Ocho pagos que ya vencieron este mes, como la cuenta en que se vio.
const FIJOS = Array.from({ length: 8 }, (_, i) => ({
  tipo: "gasto",
  descripcion: `Pago ${"abcdefgh"[i].repeat(4)}`,
  monto: 100_000,
  dia_del_mes: i + 1,
  pagado_hasta: null,
}));

test("sin datos base, el calendario parte del saldo de las cuentas y muestra los pagos que vienen", async () => {
  const leido = await leerPanoramaPersonal(
    cliente({ eos_finanzas_cuentas: [CUENTA], eos_finanzas_fijos: FIJOS }),
    "u",
    HOY,
    "2027-01-31",
  );
  assert.ok(leido.configurado);
  assert.equal(leido.panorama.saldoActual, 5_000_000);
  assert.equal(leido.panorama.egresos.length, 8);
  assert.ok(leido.panorama.egresos.every((e) => e.fecha.startsWith("2027-01")));
});

test("con datos base mandan los datos base", async () => {
  const p = await leerPoliticaPersonal(
    cliente({
      eos_finanzas_politica: [
        { moneda: "PYG", saldo_inicial: "900", saldo_inicial_fecha: "2026-12-01", reserva_minima: "50", porcentaje_ahorro: "10" },
      ],
      eos_finanzas_cuentas: [CUENTA],
    }),
    "u",
    HOY,
  );
  assert.deepEqual(p, {
    moneda: "PYG",
    saldo_inicial: 900,
    saldo_inicial_fecha: "2026-12-01",
    reserva_minima: 50,
    porcentaje_ahorro: 10,
    desde_cuentas: false,
  });
});

test("sin datos base ni saldo declarado no se inventa un punto de partida", async () => {
  assert.equal(await leerPoliticaPersonal(cliente({}), "u", HOY), null);
  assert.equal(
    await leerPoliticaPersonal(cliente({ eos_finanzas_cuentas: [{ ...CUENTA, saldo_declarado: null }] }), "u", HOY),
    null,
  );
});

test("si los datos base no se pudieron leer, no se supone que la reserva es 0", async (t) => {
  t.mock.method(console, "error", () => undefined);
  const caida = cliente({ eos_finanzas_politica: "error", eos_finanzas_cuentas: [CUENTA] });
  assert.equal(await leerPoliticaPersonal(caida, "u", HOY), null);
});

test("ninguna ruta de Personal que proyecta vuelve a exigir los datos base por su cuenta", () => {
  // Estas leen la tabla por algo propio: editarla, sumar campos que nadie más usa o tener su propio respaldo.
  const PROPIAS = ["politica", "estado", "objetivos", "patrimonio", "tarjetas"];
  const raiz = new URL("../../app/api/finanzas/", import.meta.url);
  const malas = readdirSync(raiz, { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith("route.ts") && !PROPIAS.includes(f.split(/[\\/]/)[0]))
    .filter((f) => readFileSync(new URL(f.replaceAll("\\", "/"), raiz), "utf8").includes('from("eos_finanzas_politica")'));
  assert.deepEqual(malas, []);
});
