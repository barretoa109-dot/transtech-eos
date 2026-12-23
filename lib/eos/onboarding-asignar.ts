import { fechaPasada } from "../finanzas/leerExtracto.ts";

/**
 * Lo que la persona cargó en el onboarding, limpio y listo para guardar en el
 * ámbito que eligió. Puro: la ruta `/api/onboarding/asignar` hace la escritura.
 */

export type Modo = "personal" | "negocio";

export type CuentaAsignada = {
  id: string | null;
  nombre: string;
  tipo: string;
  moneda: "PYG" | "USD";
  saldo_declarado: number | null;
  saldo_declarado_el: string | null;
};

export type VencimientoAsignado = { id: string | null; descripcion: string; monto: number; dia_del_mes: number };

const MAX_RENGLONES = 25;
const MAXIMO_RAZONABLE = 999_999_999_999;
// Los que aceptan las dos tablas, la personal y la del negocio.
const TIPOS = ["banco", "cooperativa", "financiera", "billetera", "efectivo"];

const objetos = (v: unknown) =>
  (Array.isArray(v) ? v : [])
    .filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === "object")
    .slice(0, MAX_RENGLONES);
const texto = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const uuid = (v: unknown) => (typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v) ? v : null);

export function limpiarCuentas(crudas: unknown, hoy: string): CuentaAsignada[] {
  return objetos(crudas).flatMap((c) => {
    const nombre = texto(c.nombre, 80);
    if (nombre.length < 2 || !TIPOS.includes(String(c.tipo))) return [];
    const n = c.saldo_declarado;
    const saldo = typeof n === "number" && n >= 0 && n <= MAXIMO_RAZONABLE ? Math.round(n * 100) / 100 : null;
    return [
      {
        id: uuid(c.id),
        nombre,
        tipo: String(c.tipo),
        moneda: c.moneda === "USD" ? ("USD" as const) : ("PYG" as const),
        saldo_declarado: saldo,
        saldo_declarado_el: saldo === null ? null : (fechaPasada(c.saldo_declarado_el, hoy) ?? hoy),
      },
    ];
  });
}

export function limpiarVencimientos(crudos: unknown): VencimientoAsignado[] {
  return objetos(crudos).flatMap((v) => {
    const descripcion = texto(v.descripcion, 120);
    const monto = Number(v.monto);
    const dia = Number(v.dia_del_mes);
    if (descripcion.length < 2 || !(monto > 0 && monto <= MAXIMO_RAZONABLE)) return [];
    if (!Number.isInteger(dia) || dia < 1 || dia > 31) return [];
    return [{ id: uuid(v.id), descripcion, monto: Math.round(monto * 100) / 100, dia_del_mes: dia }];
  });
}

/**
 * A qué fila ya guardada corresponde cada renglón, o `null` si es nuevo.
 *
 * Primero por id y después por clave (el nombre). Así, reintentar tras un corte
 * o corregir un dato actualiza lo que ya está en vez de duplicarlo. Una fila
 * no se usa dos veces: dos cuentas del mismo banco siguen siendo dos.
 */
export function emparejar<T extends { id: string | null }>(
  nuevos: T[],
  guardados: { id: string; clave: string }[],
  claveDe: (nuevo: T) => string,
): (string | null)[] {
  const pedidos = new Set(nuevos.map((n) => n.id));
  const usados = new Set<string>();
  return nuevos.map((n) => {
    const fila =
      guardados.find((g) => g.id === n.id && !usados.has(g.id)) ??
      guardados.find((g) => !usados.has(g.id) && !pedidos.has(g.id) && normalizar(g.clave) === normalizar(claveDe(n)));
    if (!fila) return null;
    usados.add(fila.id);
    return fila.id;
  });
}

function normalizar(valor: string): string {
  return valor.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}
