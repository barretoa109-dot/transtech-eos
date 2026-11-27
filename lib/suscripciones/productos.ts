/**
 * Los productos de EOS en las tiendas. Puro y sin dependencias de Node: lo usa
 * el webhook y también la pantalla de suscripción de la app.
 *
 * El formato (acordado el 27/11/2026) es `com.transtech.eos.<plan>.<mensual|anual>`,
 * con `<plan>` = un código de `eos_paquetes` / `lib/modulos/planes.ts`. La
 * autoridad de qué producto es qué plan es la tabla `eos_productos_tienda`
 * (v268); esto lo lee del nombre solo para mostrar y para el aviso a n8n.
 */

export const PREFIJO_PRODUCTO = "com.transtech.eos.";

export type Periodicidad = "mensual" | "anual";

export function planDelProducto(productId: string | null | undefined): { plan: string; periodicidad: Periodicidad } | null {
  // En Google Play puede venir con el plan base pegado (`id:base-plan`).
  const id = String(productId ?? "").split(":")[0];
  if (!id.startsWith(PREFIJO_PRODUCTO)) return null;
  const [plan, periodicidad, ...resto] = id.slice(PREFIJO_PRODUCTO.length).split(".");
  if (!plan || resto.length > 0 || (periodicidad !== "mensual" && periodicidad !== "anual")) return null;
  return { plan, periodicidad };
}

export function productoDelPlan(plan: string, periodicidad: Periodicidad): string {
  return `${PREFIJO_PRODUCTO}${plan}.${periodicidad}`;
}
