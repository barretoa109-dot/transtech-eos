import type { SuscripcionPolar } from "./polar.ts";

/**
 * La API de Polar, solo del lado del servidor. La clave nunca llega al
 * navegador ni a la app.
 *
 * Variables:
 *   POLAR_ACCESS_TOKEN    token de organización (polar_oat_…) con checkouts:write,
 *                         subscriptions:read, customer_sessions:write y products:read
 *   POLAR_SERVER          `sandbox` para el modo de prueba; cualquier otro valor
 *                         (o nada) es producción
 *   POLAR_WEBHOOK_SECRET  el secreto del webhook (whsec_…)
 */

export const POLAR_VERSION = "2026-10";

export type ConfigPolar = {
  token: string;
  entorno: "production" | "sandbox";
  base: string;
};

export function entornoPolar(valor: string | undefined): "production" | "sandbox" {
  return String(valor ?? "").trim().toLowerCase() === "sandbox" ? "sandbox" : "production";
}

export function basePolar(entorno: "production" | "sandbox"): string {
  return entorno === "sandbox" ? "https://sandbox-api.polar.sh" : "https://api.polar.sh";
}

/** La configuración, o null si falta el token: la web no ofrece Polar sin él. */
export function configPolar(env: Record<string, string | undefined> = process.env): ConfigPolar | null {
  const token = env.POLAR_ACCESS_TOKEN?.trim();
  if (!token) return null;
  const entorno = entornoPolar(env.POLAR_SERVER);
  return { token, entorno, base: basePolar(entorno) };
}

export class ErrorPolar extends Error {
  readonly status: number;
  readonly ruta: string;
  readonly cuerpo: string;

  constructor(status: number, ruta: string, cuerpo: string) {
    super(`Polar ${ruta}: HTTP ${status}`);
    this.status = status;
    this.ruta = ruta;
    this.cuerpo = cuerpo;
  }
}

async function llamar<T>(config: ConfigPolar, metodo: "GET" | "POST", ruta: string, cuerpo?: unknown): Promise<T> {
  const respuesta = await fetch(`${config.base}${ruta}`, {
    method: metodo,
    headers: {
      authorization: `Bearer ${config.token}`,
      accept: "application/json",
      "polar-version": POLAR_VERSION,
      ...(cuerpo === undefined ? {} : { "content-type": "application/json" }),
    },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
    signal: AbortSignal.timeout(10_000),
    cache: "no-store",
  });
  if (!respuesta.ok) {
    const texto = await respuesta.text().catch(() => "");
    throw new ErrorPolar(respuesta.status, `${metodo} ${ruta}`, texto.slice(0, 500));
  }
  return (await respuesta.json()) as T;
}

export function obtenerSuscripcionPolar(config: ConfigPolar, id: string): Promise<SuscripcionPolar> {
  return llamar<SuscripcionPolar>(config, "GET", `/v1/subscriptions/${encodeURIComponent(id)}`);
}

export type NuevoCheckout = {
  productId: string;
  userId: string;
  email: string;
  plan: string;
  periodicidad: string;
  successUrl: string;
  returnUrl: string;
};

/**
 * Crea el checkout de Polar. Lleva el `user_id` de Supabase como
 * `external_customer_id` (así vuelve en cada webhook) y también en la
 * metadata, que Polar copia a la suscripción y a cada orden.
 */
export async function crearCheckoutPolar(config: ConfigPolar, c: NuevoCheckout): Promise<{ id: string; url: string }> {
  const r = await llamar<{ id: string; url: string }>(config, "POST", "/v1/checkouts/", {
    products: [c.productId],
    external_customer_id: c.userId,
    customer_email: c.email,
    success_url: c.successUrl,
    return_url: c.returnUrl,
    metadata: { user_id: c.userId, paquete: c.plan, periodicidad: c.periodicidad },
  });
  if (!r?.url) throw new Error("Polar no devolvió la dirección del checkout");
  return { id: r.id, url: r.url };
}

/** El portal del cliente (cambiar tarjeta, ver facturas, cancelar). El enlace dura una hora. */
export async function crearPortalPolar(config: ConfigPolar, userId: string, returnUrl: string): Promise<string> {
  const r = await llamar<{ customer_portal_url?: string }>(config, "POST", "/v1/customer-sessions/", {
    external_customer_id: userId,
    return_url: returnUrl,
  });
  if (!r?.customer_portal_url) throw new Error("Polar no devolvió el enlace del portal");
  return r.customer_portal_url;
}

export type ProductoPolar = {
  id: string;
  name: string;
  is_recurring: boolean;
  is_archived?: boolean;
  recurring_interval: string | null;
  metadata?: Record<string, unknown> | null;
  prices: { amount_type: string; price_amount?: number; price_currency?: string; is_archived?: boolean }[];
};

/** Los productos con suscripción de la organización (para el script que los anota). */
export async function listarProductosPolar(config: ConfigPolar): Promise<ProductoPolar[]> {
  const todos: ProductoPolar[] = [];
  for (let pagina = 1; pagina <= 10; pagina++) {
    const r = await llamar<{ items: ProductoPolar[]; pagination?: { max_page?: number } }>(
      config,
      "GET",
      `/v1/products/?is_recurring=true&is_archived=false&limit=100&page=${pagina}`,
    );
    todos.push(...(r.items ?? []));
    if (!r.pagination?.max_page || pagina >= r.pagination.max_page) break;
  }
  return todos;
}
