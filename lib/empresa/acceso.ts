import type { ClienteSinTipos } from "../supabase/sin-tipos.ts";
import { monedaConocida } from "../finanzas/monedas.ts";
import {
  movimientosDeCaja,
  saldoDeHoy,
  type Caja,
  type DocumentoDeCaja,
  type MovimientoCaja,
  type SaldoMoneda,
} from "./caja.ts";

/**
 * De qué empresa son los datos que una ruta puede tocar.
 *
 * ============================================================
 * POR QUÉ UNA FUNCIÓN Y NO UN `eq("empresa_id", ...)` EN CADA RUTA
 * ============================================================
 *
 * Son 59 rutas filtrando por `usuario_id` con `adminSinTipos()`, que usa
 * `service_role` y NO pasa por RLS. Eso significa que el filtro de cada ruta
 * ES la seguridad: una que se olvide de filtrar devuelve datos de otro, y
 * ninguna policy lo va a impedir.
 *
 * Con la regla acá, el día que cambie —un usuario en varias empresas, una
 * empresa seleccionada desde la interfaz— cambia en un archivo en vez de en
 * cincuenta y nueve. Y `grep empresaDe` da la lista completa de quién la usa,
 * igual que `grep adminSinTipos` da la de quién saltea los tipos.
 *
 * ============================================================
 * FALLA CERRADO
 * ============================================================
 *
 * Si la empresa no se puede resolver, devuelve `null` y quien llama TIENE que
 * cortar. Nunca devuelve un valor de relleno: un filtro con una empresa
 * inventada no devuelve menos datos, devuelve los equivocados.
 */

/** La empresa principal del usuario, o null si no se pudo resolver. */
export async function empresaDe(
  admin: ClienteSinTipos,
  usuarioId: string,
): Promise<string | null> {
  const { data, error } = await admin.rpc("eos_empresa_de_v109", { p_usuario_id: usuarioId });

  if (error) {
    console.error("Empresa: no se pudo resolver la del usuario:", error);
    return null;
  }

  return typeof data === "string" && data.length > 0 ? data : null;
}

/**
 * La empresa del usuario de la SESIÓN, con el cliente de sesión.
 *
 * Para las rutas que no usan `adminSinTipos()`: ahí la RLS sí está activa y
 * `eos_mi_empresa_v109()` resuelve sola quién pregunta, sin que la ruta tenga
 * que pasarle un id. Es la versión más segura de las dos, porque no hay forma
 * de que la ruta pida la empresa de otro por error.
 */
export async function miEmpresa(supabase: ClienteSinTipos): Promise<string | null> {
  const { data, error } = await supabase.rpc("eos_mi_empresa_v109");

  if (error) {
    console.error("Empresa: no se pudo resolver la de la sesión:", error);
    return null;
  }

  return typeof data === "string" && data.length > 0 ? data : null;
}

/**
 * Ninguna fila tiene este id. Es la forma de decir "no devuelvas nada" en un
 * filtro que tiene que ser una expresión válida igual.
 */
const NADA = "00000000-0000-0000-0000-000000000000";

/**
 * El filtro que va en una consulta de tabla de negocio.
 *
 * ============================================================
 * SOLO POR EMPRESA, DESDE LA ETAPA 4 (v119)
 * ============================================================
 *
 * Hasta la v119 devolvía las dos condiciones, igual que las policies: era la
 * red mientras `empresa_id` se rellenaba. Ahora las policies quedaron solo con
 * `empresa_id`, y esto tiene que decir lo mismo.
 *
 * No es una preferencia de estilo. Estas rutas usan `adminSinTipos()`, que
 * **no pasa por RLS**: este filtro es la única frontera que tienen. Si dijera
 * algo más permisivo que las policies, las mismas filas se verían o no según
 * qué ruta las pidiera, y esa clase de diferencia no se descubre mirando la
 * pantalla.
 *
 * En la práctica no cambia qué se devuelve: se comprobó contra producción que
 * `eos_empresa_discrepancias_v111()` da cero en las ocho tablas, así que las
 * filas cuyo `usuario_id` coincide son exactamente las de su empresa.
 *
 * ============================================================
 * SIN EMPRESA NO SE DEVUELVE NADA
 * ============================================================
 *
 * Antes, sin empresa se caía a `usuario_id` y la persona igual veía lo suyo.
 * Eso ahora sería MÁS permisivo que la RLS, que no le mostraría nada. Falla
 * cerrado: si la empresa no se puede resolver hay un problema que hay que
 * arreglar —`eos_empresa_sin_activa_v118()` lo encuentra— y taparlo con un
 * acceso más ancho es la peor forma de no enterarse.
 *
 * Postgrest no permite un OR entre columnas con `.eq()` encadenados, así que
 * se arma la expresión textual que entiende `.or()`.
 */
export function filtroDeEmpresa(_usuarioId: string, empresaId: string | null): string {
  return `empresa_id.eq.${empresaId ?? NADA}`;
}

/**
 * El saldo de caja del negocio, por moneda (v120).
 *
 * Vive acá y no en cada ruta porque lo usan varias —las cajas, contabilidad, el
 * pronóstico, el saldo libre y la API pública— y si cada una lo leyera a su
 * manera, un día mostrarían saldos distintos del mismo día.
 *
 * Devuelve una lista vacía cuando el negocio todavía no cargó ninguna caja, o
 * cuando no se pudo leer. Vacío NO es cero: quien llama tiene que distinguir
 * "no hay plata" de "no se sabe cuánta hay", y de esa diferencia depende que la
 * liquidez sea un número o un piso.
 */
export async function saldosDeCaja(
  admin: ClienteSinTipos,
  empresaId: string | null,
  hoy: string,
): Promise<SaldoMoneda[]> {
  if (empresaId === null) return [];

  try {
    return await leerSaldosDeCaja(admin, empresaId, hoy);
  } catch (error) {
    // Sin caja los números salen como salían antes: un piso, declarado como
    // tal. Devolver un saldo a medias sería peor que no devolver ninguno.
    console.error("Caja: no se pudo leer el saldo:", error);
    return [];
  }
}

/** Igual que `saldosDeCaja`, pero tira el error en vez de devolver vacío. */
export async function leerSaldosDeCaja(
  admin: ClienteSinTipos,
  empresaId: string,
  hoy: string,
): Promise<SaldoMoneda[]> {
  const { data, error } = await admin
    .from("eos_empresa_cajas_v120")
    .select("id,nombre,tipo,moneda,saldo_declarado,saldo_declarado_el,activa")
    .eq("empresa_id", empresaId);
  if (error) throw error;

  const cajas: Caja[] = (data ?? []).map((c: Record<string, unknown>) => ({
    id: String(c.id),
    nombre: String(c.nombre),
    tipo: String(c.tipo),
    moneda: monedaConocida(c.moneda as string | null),
    saldo_declarado: c.saldo_declarado === null ? null : Number(c.saldo_declarado),
    saldo_declarado_el: (c.saldo_declarado_el as string | null) ?? null,
    activa: c.activa === true,
  }));

  // Nada anterior a la declaración más vieja se arrastra: no hace falta leerlo.
  const desde = cajas
    .filter((c) => c.activa && c.saldo_declarado !== null && c.saldo_declarado_el !== null)
    .map((c) => c.saldo_declarado_el as string)
    .sort()
    .at(0);
  if (desde === undefined) return saldoDeHoy(cajas, [], hoy);

  return saldoDeHoy(cajas, await leerMovimientosDeCaja(admin, empresaId, desde), hoy);
}

/** Todo lo que entró y salió del negocio DESPUÉS de esa fecha, con signo. Tira el error. */
export async function leerMovimientosDeCaja(
  admin: ClienteSinTipos,
  empresaId: string,
  desde: string,
): Promise<MovimientoCaja[]> {
  const usuarios = await usuariosDeLaCaja(admin, empresaId);

  const documentos = (tabla: "eos_erp_ventas" | "eos_erp_compras") =>
    leerTodo((a, b) =>
      admin
        .from(tabla)
        .select("fecha,moneda,total,condicion,movimiento_id,cobros:eos_erp_cuenta_movimientos_v107(id)")
        .eq("empresa_id", empresaId)
        .eq("condicion", "contado")
        .neq("estado", "anulada")
        .not("movimiento_id", "is", null)
        .gt("fecha", desde)
        .order("id")
        .range(a, b),
    );

  const [cuenta, ventas, compras, directos] = await Promise.all([
    // La dirección sale de qué documento cuelga: una venta cobrada entra, una
    // compra pagada sale.
    leerTodo((a, b) =>
      admin
        .from("eos_erp_cuenta_movimientos_v107")
        .select("fecha,monto,moneda,venta_id")
        .eq("empresa_id", empresaId)
        .gt("fecha", desde)
        .order("id")
        .range(a, b),
    ),
    documentos("eos_erp_ventas"),
    documentos("eos_erp_compras"),
    // Lo del ERP ya entró por las tres lecturas de arriba.
    usuarios.length === 0
      ? []
      : leerTodo((a, b) =>
          admin
            .from("eos_movimientos_financieros")
            .select("fecha,monto,moneda,tipo,descripcion,categoria")
            .in("usuario_id", usuarios)
            .eq("ambito", "negocio")
            .neq("origen", "erp")
            .in("tipo", ["ingreso", "gasto"])
            .gt("fecha", desde)
            .order("id")
            .range(a, b),
        ),
  ]);

  const conSigno = (m: Fila, entra: boolean): MovimientoCaja => ({
    fecha: String(m.fecha),
    moneda: monedaConocida(m.moneda as string | null),
    monto: (entra ? 1 : -1) * Number(m.monto ?? 0),
    clase: entra ? "ingreso" : "gasto",
  });

  return movimientosDeCaja({
    cuentaCorriente: cuenta.map((m) => ({
      ...conSigno(m, Boolean(m.venta_id)),
      categoria: m.venta_id ? "ventas" : "compras",
    })),
    ventas: ventas.map(comoDocumento),
    compras: compras.map(comoDocumento),
    directos: directos.map((m) => ({
      ...conSigno(m, m.tipo === "ingreso"),
      descripcion: (m.descripcion as string | null) ?? null,
      categoria: (m.categoria as string | null) ?? null,
    })),
  });
}

type Fila = Record<string, unknown>;

function comoDocumento(d: Fila): DocumentoDeCaja {
  return {
    fecha: String(d.fecha),
    moneda: monedaConocida(d.moneda as string | null),
    total: Number(d.total ?? 0),
    condicion: String(d.condicion),
    movimiento_id: (d.movimiento_id as string | null) ?? null,
    cobros: Array.isArray(d.cobros) ? d.cobros.length : 0,
  };
}

/**
 * De quiénes son los gastos directos de esta empresa.
 *
 * `eos_movimientos_financieros` guarda la persona y no la empresa. Alguien
 * invitado a este negocio puede tener además el suyo, y sus gastos son de ese:
 * solo cuentan los miembros cuya empresa principal es esta.
 */
export async function usuariosDeLaCaja(admin: ClienteSinTipos, empresaId: string): Promise<string[]> {
  const { data, error } = await admin
    .from("eos_empresa_miembros")
    .select("usuario_id")
    .eq("empresa_id", empresaId);
  if (error) throw error;

  const ids: string[] = (data ?? []).map((m: Fila) => String(m.usuario_id));
  const principales = await Promise.all(ids.map((id) => empresaDe(admin, id)));
  return ids.filter((_, i) => principales[i] === empresaId);
}

const PAGINA = 1000;
const MAX_PAGINAS = 50;

/**
 * Lee todas las filas, de a mil: la base corta ahí aunque se le pida más, y un
 * saldo sumado sobre una lista cortada está mal sin que nada avise.
 */
async function leerTodo(
  consulta: (desde: number, hasta: number) => PromiseLike<{ data: Fila[] | null; error: unknown }>,
): Promise<Fila[]> {
  const filas: Fila[] = [];
  for (let pagina = 0; pagina < MAX_PAGINAS; pagina += 1) {
    const { data, error } = await consulta(pagina * PAGINA, (pagina + 1) * PAGINA - 1);
    if (error) throw error;
    filas.push(...(data ?? []));
    if ((data ?? []).length < PAGINA) return filas;
  }
  throw new Error("Caja: hay más movimientos de los que se pueden sumar.");
}
