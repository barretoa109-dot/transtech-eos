/**
 * Los productos de Polar ↔ los planes de EOS.
 *
 *   npm run polar:productos                 muestra qué hay en Polar y qué falta (no cambia nada)
 *   npm run polar:productos -- --crear      crea en Polar los productos que faltan
 *   npm run polar:productos -- --guardar    anota en la base (eos_productos_tienda) los que están bien
 *
 * Variables (las mismas de Vercel; en la terminal, con $env:NOMBRE = "…"):
 *   POLAR_ACCESS_TOKEN, POLAR_SERVER (sandbox o nada)
 *   NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY  (solo para --guardar)
 *
 * Cada producto de Polar se reconoce por su metadata `paquete` (finanzas_personales,
 * inicial, emprendedor, full) y `periodicidad` (mensual, anual). Antes de anotarlo,
 * se comprueba que el intervalo y el precio en dólares sean los aprobados
 * (`lib/suscripciones/precios-usd.ts`): un producto con otro precio NO se anota,
 * así no se vende nada a un precio que nadie aprobó.
 */

import { createClient } from "@supabase/supabase-js";

import { PLANES } from "../lib/modulos/planes.ts";
import { configPolar, ErrorPolar, listarProductosPolar, POLAR_VERSION, type ProductoPolar } from "../lib/suscripciones/polar-api.ts";
import { formatoUsd, precioUsdCentavos } from "../lib/suscripciones/precios-usd.ts";

type Periodicidad = "mensual" | "anual";
const PERIODICIDADES: Periodicidad[] = ["mensual", "anual"];
const INTERVALO: Record<Periodicidad, string> = { mensual: "month", anual: "year" };

const args = new Set(process.argv.slice(2));

/** ¿Es el texto de ejemplo de la guía y no un token de verdad? */
export function pareceEjemplo(token: string): boolean {
  return /\.\.\.|…|<|>/.test(token) || token.length < 20;
}

/**
 * Lo que se le dice al dueño cuando algo falla, en vez de la pila de Node.
 * Los 401/403 casi siempre son el token: el de ejemplo, uno del otro entorno
 * (sandbox contra producción) o uno sin los permisos.
 */
export function explicarError(error: unknown, entorno: "production" | "sandbox"): string {
  if (error instanceof ErrorPolar) {
    if (error.status === 401) {
      const otro = entorno === "sandbox" ? "polar.sh" : "sandbox.polar.sh";
      const donde = entorno === "sandbox" ? "sandbox.polar.sh" : "polar.sh";
      return [
        "Polar rechazó el token (401).",
        `  · Tiene que ser un token creado en ${donde} (estás en ${entorno}). Uno de ${otro} no sirve acá.`,
        "  · Puede estar vencido o revocado: creá otro en Settings → Developers → New token.",
      ].join("\n");
    }
    if (error.status === 403) {
      return [
        "El token no tiene permiso para esto (403).",
        "  · Creá uno nuevo con products:read, products:write, checkouts:write,",
        "    subscriptions:read y customer_sessions:write.",
      ].join("\n");
    }
    return `Polar contestó HTTP ${error.status} en ${error.ruta}.\n  ${error.cuerpo}`;
  }
  return `Falló: ${error instanceof Error ? error.message : String(error)}`;
}

async function principal(): Promise<number> {
  const config = configPolar();
  if (!config) {
    console.error('Falta el token de Polar. Cargalo con:\n  $env:POLAR_ACCESS_TOKEN = Read-Host "Pegá el token de Polar"');
    return 1;
  }
  if (pareceEjemplo(config.token)) {
    console.error(
      'POLAR_ACCESS_TOKEN tiene el texto de ejemplo, no un token de verdad. Cargalo con:\n  $env:POLAR_ACCESS_TOKEN = Read-Host "Pegá el token de Polar"',
    );
    return 1;
  }

  console.log(`Polar: ${config.entorno} (${config.base})\n`);

  function precioFijoUsd(p: ProductoPolar): number | null {
    const fijo = p.prices.find((x) => x.amount_type === "fixed" && !x.is_archived && String(x.price_currency).toLowerCase() === "usd");
    return typeof fijo?.price_amount === "number" ? fijo.price_amount : null;
  }

  function problemas(p: ProductoPolar, plan: string, periodicidad: Periodicidad): string[] {
    const salida: string[] = [];
    if (p.recurring_interval !== INTERVALO[periodicidad]) salida.push(`intervalo ${p.recurring_interval}, debería ser ${INTERVALO[periodicidad]}`);
    const esperado = precioUsdCentavos(plan, periodicidad);
    const cargado = precioFijoUsd(p);
    if (cargado === null) salida.push("sin precio fijo en USD");
    else if (cargado !== esperado) salida.push(`precio ${formatoUsd(cargado)}, el aprobado es ${formatoUsd(esperado ?? 0)}`);
    return salida;
  }

  async function crear(plan: (typeof PLANES)[number], periodicidad: Periodicidad): Promise<ProductoPolar> {
    const respuesta = await fetch(`${config!.base}/v1/products/`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${config!.token}`,
        "content-type": "application/json",
        accept: "application/json",
        "polar-version": POLAR_VERSION,
      },
      body: JSON.stringify({
        name: `EOS ${plan.nombre} (${periodicidad})`,
        description: plan.para,
        recurring_interval: INTERVALO[periodicidad],
        prices: [{ amount_type: "fixed", price_currency: "usd", price_amount: precioUsdCentavos(plan.codigo, periodicidad) }],
        metadata: { paquete: plan.codigo, periodicidad },
      }),
    });
    if (!respuesta.ok) throw new ErrorPolar(respuesta.status, "POST /v1/products/", (await respuesta.text()).slice(0, 500));
    return (await respuesta.json()) as ProductoPolar;
  }

  let productos = await listarProductosPolar(config);
  const correctos: { product_id: string; paquete: string; periodicidad: Periodicidad }[] = [];
  let hayErrores = false;

  for (const plan of PLANES) {
    for (const periodicidad of PERIODICIDADES) {
      const etiqueta = `${plan.codigo}.${periodicidad}`.padEnd(30);
      const candidatos = productos.filter(
        (p) => !p.is_archived && p.metadata?.paquete === plan.codigo && p.metadata?.periodicidad === periodicidad,
      );

      if (candidatos.length === 0) {
        if (args.has("--crear")) {
          const nuevo = await crear(plan, periodicidad);
          productos = [...productos, nuevo];
          candidatos.push(nuevo);
          console.log(`${etiqueta} CREADO ${nuevo.id}`);
        } else {
          console.log(`${etiqueta} FALTA (correr con --crear, o crearlo en Polar con metadata paquete=${plan.codigo}, periodicidad=${periodicidad})`);
          hayErrores = true;
          continue;
        }
      }

      if (candidatos.length > 1) {
        console.log(`${etiqueta} HAY ${candidatos.length}: archivá los que sobran en Polar (${candidatos.map((c) => c.id).join(", ")})`);
        hayErrores = true;
        continue;
      }

      const producto = candidatos[0];
      const mal = problemas(producto, plan.codigo, periodicidad);
      if (mal.length > 0) {
        console.log(`${etiqueta} MAL ${producto.id}: ${mal.join("; ")}`);
        hayErrores = true;
        continue;
      }

      console.log(`${etiqueta} ok  ${producto.id}  ${formatoUsd(precioFijoUsd(producto)!)}`);
      correctos.push({ product_id: producto.id, paquete: plan.codigo, periodicidad });
    }
  }

  if (!args.has("--guardar")) {
    console.log(`\n${correctos.length} de ${PLANES.length * 2} listos. Para anotarlos en la base: --guardar`);
    return hayErrores ? 1 : 0;
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const clave = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !clave) {
    console.error("\nPara --guardar faltan NEXT_PUBLIC_SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY.");
    return 1;
  }

  const admin = createClient(url, clave, { auth: { persistSession: false } });

  for (const c of correctos) {
    // Un solo producto por plan, periodicidad y entorno: el que estaba antes se reemplaza.
    const { error: errorBorrar } = await admin
      .from("eos_productos_tienda")
      .delete()
      .eq("source", "polar")
      .eq("paquete", c.paquete)
      .eq("periodicidad", c.periodicidad)
      .eq("entorno", config.entorno)
      .neq("product_id", c.product_id);
    if (errorBorrar) throw errorBorrar;

    const { error } = await admin
      .from("eos_productos_tienda")
      .upsert({ ...c, source: "polar", entorno: config.entorno }, { onConflict: "product_id" });
    if (error) throw error;
  }

  console.log(`\nAnotados ${correctos.length} productos de Polar (${config.entorno}) en eos_productos_tienda.`);
  return hayErrores ? 1 : 0;
}

principal()
  .then((codigo) => {
    process.exitCode = codigo;
  })
  .catch((error: unknown) => {
    console.error(`\n${explicarError(error, configPolar()?.entorno ?? "production")}`);
    process.exitCode = 1;
  });
