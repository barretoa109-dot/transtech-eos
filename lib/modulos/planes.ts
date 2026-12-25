/**
 * Los planes que se venden (v263).
 *
 * El 20/11/2026 el dueño cambió "armá tu EOS" por cuatro planes cerrados:
 * Gratis, Finanzas Personales, Emprendedor / Empresas y Full. El 21/11/2026
 * sumó Emprendedor Inicial (Gs. 70.000, v266) para el micronegocio de una
 * persona: el negocio sin equipo, sin CRM y sin comprobantes. La pantalla de
 * planes los muestra desde acá para que se vean sin esperar a la base (la
 * página se prerenderiza entera).
 *
 * ESTE ARCHIVO NO COBRA. El precio que se cobra sale de `eos_paquetes`, en la
 * base, y lo copia `eos_guardar_paquete_v263` a la compra. `planes.test.ts`
 * compara estos números con los de la migración para que no se separen.
 *
 * El nombre, a quién le habla y lo que incluye cada uno están en
 * `mensajes/<idioma>/planes.json`, por código. Ninguno dice "ilimitado", "sin
 * tope" ni "sin límite": todo plan tiene tope interno y al cliente no se le
 * promete lo contrario.
 */

export type CodigoPlan = "finanzas_personales" | "inicial" | "emprendedor" | "full";

export type ClaveIncluye =
  | "hablar"
  | "panel"
  | "lectura"
  | "avisos"
  | "ventas"
  | "clientes"
  | "contador"
  | "resumen"
  | "documentos"
  | "todo_inicial"
  | "equipo"
  | "oportunidades"
  | "comprobantes"
  | "todo_personales"
  | "todo_emprendedor";

export type Plan = {
  codigo: CodigoPlan;
  precio_mensual_pyg: number;
  precio_anual_pyg: number;
  /** Los módulos que activa. Tienen que ser los mismos que en `eos_paquetes`. */
  modulos: readonly string[];
  /** Lo que se lista en la tarjeta: claves de `incluye` en `mensajes/<idioma>/planes.json`. */
  incluye: readonly ClaveIncluye[];
  destacado?: boolean;
};

/** Los mensajes por día del plan Gratis. La autoridad es `planes.limite_mensajes` de `free`. */
export const MENSAJES_GRATIS_POR_DIA = 10;

const PERSONALES = ["panel", "lectura", "avisos"] as const;

const NEGOCIO_EXTRA = ["equipo", "oportunidades", "comprobantes"] as const;

const COMUNES = ["resumen", "documentos"] as const;

export const PLANES: readonly Plan[] = [
  {
    codigo: "finanzas_personales",
    precio_mensual_pyg: 50_000,
    precio_anual_pyg: 500_000,
    modulos: ["conversaciones_full", "dashboard", "lectura", "alertas", "briefing", "decisiones", "documentos"],
    incluye: ["hablar", ...PERSONALES, ...COMUNES],
  },
  {
    codigo: "inicial",
    precio_mensual_pyg: 70_000,
    precio_anual_pyg: 700_000,
    modulos: ["conversaciones_full", "dashboard", "erp", "briefing", "decisiones", "documentos"],
    incluye: [
      "hablar",
      "ventas",
      "clientes",
      "contador",
      ...COMUNES,
    ],
  },
  {
    codigo: "emprendedor",
    precio_mensual_pyg: 100_000,
    precio_anual_pyg: 1_000_000,
    modulos: [
      "conversaciones_full",
      "dashboard",
      "erp",
      "crm",
      "facturacion",
      "equipo",
      "briefing",
      "decisiones",
      "documentos",
    ],
    incluye: ["todo_inicial", ...NEGOCIO_EXTRA],
    destacado: true,
  },
  {
    codigo: "full",
    precio_mensual_pyg: 130_000,
    precio_anual_pyg: 1_300_000,
    modulos: [
      "conversaciones_full",
      "dashboard",
      "lectura",
      "alertas",
      "erp",
      "crm",
      "facturacion",
      "equipo",
      "briefing",
      "decisiones",
      "documentos",
    ],
    incluye: ["todo_personales", "todo_emprendedor"],
  },
];

export function esCodigoPlan(valor: unknown): valor is CodigoPlan {
  return typeof valor === "string" && PLANES.some((p) => p.codigo === valor);
}

export function planPorCodigo(codigo: string | null | undefined): Plan | null {
  return PLANES.find((p) => p.codigo === codigo) ?? null;
}

export function precioDelPlan(plan: Plan, periodicidad: "mensual" | "anual"): number {
  return periodicidad === "anual" ? plan.precio_anual_pyg : plan.precio_mensual_pyg;
}
