import assert from "node:assert/strict";
import test from "node:test";
import { empresaDe, filtroDeEmpresa, leerSaldosDeCaja, saldosDeCaja } from "./acceso.ts";

const USUARIO = "11111111-1111-4111-8111-111111111111";
const EMPRESA = "22222222-2222-4222-8222-222222222222";

test("desde la etapa 4 el filtro es SOLO por empresa", () => {
  // Estas rutas usan `adminSinTipos()`, que no pasa por RLS: este filtro es su
  // única frontera. Si dijera algo más permisivo que las policies, las mismas
  // filas se verían o no según qué ruta las pidiera.
  const f = filtroDeEmpresa(USUARIO, EMPRESA);
  assert.equal(f, `empresa_id.eq.${EMPRESA}`);
  assert.doesNotMatch(f, /usuario_id/, "quedó una frontera que las policies ya no aceptan");
});

test("sin empresa no devuelve nada, y NO cae al usuario", () => {
  // Caer al usuario sería más permisivo que la RLS, que no le mostraría nada.
  // Si la empresa no se resuelve hay un problema que arreglar; taparlo con un
  // acceso más ancho es la peor forma de no enterarse.
  const f = filtroDeEmpresa(USUARIO, null);
  assert.doesNotMatch(f, /usuario_id/);
  assert.match(f, /^empresa_id\.eq\.0{8}-0{4}-0{4}-0{4}-0{12}$/);
});

test("el filtro nunca queda vacío: uno vacío devolvería la tabla entera", () => {
  for (const empresa of [EMPRESA, null]) {
    const f = filtroDeEmpresa(USUARIO, empresa);
    assert.ok(f.length > 0);
    assert.match(f, /^empresa_id\.eq\./);
  }
});

test("el usuario ya no viaja en el filtro, ni siquiera de casualidad", () => {
  // Es lo que hace que un invitado vea el negocio y no lo de quien lo cargó.
  for (const empresa of [EMPRESA, null]) {
    assert.ok(!filtroDeEmpresa(USUARIO, empresa).includes(USUARIO));
  }
});

test("empresaDe devuelve null cuando la base falla, no un valor de relleno", async () => {
  const admin = {
    rpc: async () => ({ data: null, error: { message: "se cayó" } }),
  };
  assert.equal(await empresaDe(admin, USUARIO), null);
});

test("empresaDe devuelve null cuando no hay empresa, y nunca una cadena vacía", async () => {
  for (const data of [null, "", undefined]) {
    const admin = { rpc: async () => ({ data, error: null }) };
    assert.equal(await empresaDe(admin, USUARIO), null);
  }
});

test("empresaDe devuelve el id cuando lo hay", async () => {
  const admin = { rpc: async () => ({ data: EMPRESA, error: null }) };
  assert.equal(await empresaDe(admin, USUARIO), EMPRESA);
});

// ---------------------------------------------------------------------------
// El saldo de caja, leído de la base
// ---------------------------------------------------------------------------

type Fila = Record<string, unknown>;

/** Una base de mentira que aplica los filtros y corta en mil filas, como la real. */
function baseFalsa(tablas: Record<string, Fila[]>, principales: Record<string, string>, falla = "") {
  return {
    rpc: async (_: string, args: { p_usuario_id: string }) => ({
      data: principales[args.p_usuario_id] ?? null,
      error: null,
    }),
    from(tabla: string) {
      let filas = tablas[tabla] ?? [];
      const filtrar = (f: (x: Fila) => boolean) => {
        filas = filas.filter(f);
        return consulta;
      };
      const consulta = {
        select: () => consulta,
        order: () => consulta,
        eq: (c: string, v: unknown) => filtrar((x) => x[c] === v),
        neq: (c: string, v: unknown) => filtrar((x) => x[c] !== v),
        gt: (c: string, v: string) => filtrar((x) => String(x[c]) > v),
        in: (c: string, v: unknown[]) => filtrar((x) => v.includes(x[c])),
        not: (c: string) => filtrar((x) => x[c] !== null),
        range: (a: number, b: number) => {
          filas = filas.slice(a, b + 1);
          return consulta;
        },
        then: (ok: (r: unknown) => unknown) =>
          Promise.resolve(
            tabla === falla ? { data: null, error: { message: "se cayó" } } : { data: filas.slice(0, 1000), error: null },
          ).then(ok),
      };
      return consulta;
    },
  };
}

const HOY = "2026-12-23";
const AJENO = "33333333-3333-4333-8333-333333333333";

const cajaDeclarada = {
  id: "c1",
  nombre: "Caja",
  tipo: "efectivo",
  moneda: "PYG",
  saldo_declarado: 1_000_000,
  saldo_declarado_el: "2026-12-01",
  activa: true,
  empresa_id: EMPRESA,
};

const venta = (p: Fila = {}): Fila => ({
  empresa_id: EMPRESA,
  fecha: "2026-12-10",
  moneda: "PYG",
  total: 1_000,
  condicion: "contado",
  estado: "cobrada",
  movimiento_id: "m",
  cobros: [],
  ...p,
});

const gasto = (p: Fila = {}): Fila => ({
  usuario_id: USUARIO,
  ambito: "negocio",
  origen: "manual",
  tipo: "gasto",
  fecha: "2026-12-10",
  moneda: "PYG",
  monto: 100_000,
  ...p,
});

const miembros = [
  { empresa_id: EMPRESA, usuario_id: USUARIO },
  { empresa_id: EMPRESA, usuario_id: AJENO },
];

test("suma todas las ventas al contado aunque pasen de mil", async () => {
  const base = baseFalsa(
    { eos_empresa_cajas_v120: [cajaDeclarada], eos_erp_ventas: Array.from({ length: 2_300 }, () => venta()) },
    {},
  );
  const [s] = await leerSaldosDeCaja(base as never, EMPRESA, HOY);
  assert.equal(s.saldo, 3_300_000);
});

test("no suma lo de otra empresa, ni lo personal, ni dos veces lo del ERP", async () => {
  const base = baseFalsa(
    {
      eos_empresa_cajas_v120: [cajaDeclarada],
      eos_empresa_miembros: miembros,
      eos_erp_ventas: [venta(), venta({ empresa_id: "otra", total: 9_000_000 })],
      eos_movimientos_financieros: [
        gasto(),
        gasto({ ambito: "personal" }),
        gasto({ origen: "erp", tipo: "ingreso", monto: 1_000 }),
        // Está invitado a este negocio, pero su empresa principal es otra.
        gasto({ usuario_id: AJENO, monto: 7_000_000 }),
      ],
    },
    { [USUARIO]: EMPRESA, [AJENO]: "otra" },
  );
  const [s] = await leerSaldosDeCaja(base as never, EMPRESA, HOY);
  assert.equal(s.saldo, 1_000_000 + 1_000 - 100_000);
});

test("si una lectura falla no devuelve un saldo a medias", async () => {
  const base = baseFalsa({ eos_empresa_cajas_v120: [cajaDeclarada] }, {}, "eos_erp_compras");
  await assert.rejects(leerSaldosDeCaja(base as never, EMPRESA, HOY));
  assert.deepEqual(await saldosDeCaja(base as never, EMPRESA, HOY), []);
});
