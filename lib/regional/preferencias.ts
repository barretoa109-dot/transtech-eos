import { MONEDAS } from "../finanzas/monedas.ts";
import type { ClienteSinTipos } from "../supabase/sin-tipos.ts";
import { esFormatoPrendido, esIdiomaPrendido, type FormatoRegional, type Idioma } from "./idiomas.ts";

export const TABLA_PREFERENCIAS = "eos_preferencias_regionales_v286";
const COLUMNAS = "idioma, formato, moneda_visual, zona_horaria, version";

export type PreferenciasRegionales = {
  /** `null` = seguir al dispositivo, si la persona lo eligió. */
  idioma: Idioma | null;
  /** Cómo se escriben números y fechas. Independiente del idioma. */
  formato: FormatoRegional;
  /** Vista extra. La moneda base sigue en `eos_finanzas_politica.moneda`. */
  moneda_visual: string | null;
  zona_horaria: string;
};

/** `version` es 0 mientras la persona nunca cambió nada. */
export type PreferenciasGuardadas = { preferencias: PreferenciasRegionales; version: number };

export type CambioRegional = Partial<Pick<PreferenciasRegionales, "idioma" | "formato" | "moneda_visual">>;

export const PREFERENCIAS_INICIALES: PreferenciasRegionales = {
  // Español hasta que la persona elija otro en su perfil (decisión del dueño, 24/12/2026).
  idioma: "es",
  formato: "es-PY",
  moneda_visual: null,
  zona_horaria: "America/Asuncion",
};

type Fila = Record<string, unknown> | null | undefined;

/** La fila de la base. Un valor que hoy no está prendido vuelve al de siempre. */
export function leerFila(fila: Fila): PreferenciasGuardadas {
  return {
    preferencias: {
      idioma: fila?.idioma === null || esIdiomaPrendido(fila?.idioma) ? fila.idioma : PREFERENCIAS_INICIALES.idioma,
      formato: esFormatoPrendido(fila?.formato) ? fila.formato : PREFERENCIAS_INICIALES.formato,
      moneda_visual: typeof fila?.moneda_visual === "string" ? fila.moneda_visual : null,
      zona_horaria:
        typeof fila?.zona_horaria === "string" ? fila.zona_horaria : PREFERENCIAS_INICIALES.zona_horaria,
    },
    version: typeof fila?.version === "number" ? fila.version : 0,
  };
}

export type CodigoDeCambio =
  | "cuerpo_invalido"
  | "idioma_no_disponible"
  | "formato_no_disponible"
  | "moneda_no_disponible";

/** Lo que mandó la pantalla: qué cambiar y sobre qué versión, o por qué no se puede. */
export function leerCambio(crudo: unknown): { cambio: CambioRegional; version: number } | { codigo: CodigoDeCambio } {
  if (typeof crudo !== "object" || crudo === null || Array.isArray(crudo)) return { codigo: "cuerpo_invalido" };
  const { version, ...resto } = crudo as Record<string, unknown>;
  if (!Number.isInteger(version) || (version as number) < 0) return { codigo: "cuerpo_invalido" };

  const claves = Object.keys(resto);
  const conocidas = ["idioma", "formato", "moneda_visual"];
  if (claves.length === 0 || claves.some((c) => !conocidas.includes(c))) return { codigo: "cuerpo_invalido" };

  const cambio: CambioRegional = {};
  if ("idioma" in resto) {
    if (resto.idioma !== null && !esIdiomaPrendido(resto.idioma)) return { codigo: "idioma_no_disponible" };
    cambio.idioma = resto.idioma;
  }
  if ("formato" in resto) {
    if (!esFormatoPrendido(resto.formato)) return { codigo: "formato_no_disponible" };
    cambio.formato = resto.formato;
  }
  if ("moneda_visual" in resto) {
    const moneda = resto.moneda_visual;
    if (moneda !== null && !(typeof moneda === "string" && Object.hasOwn(MONEDAS, moneda))) {
      return { codigo: "moneda_no_disponible" };
    }
    cambio.moneda_visual = moneda;
  }
  return { cambio, version: version as number };
}

/** Tira si la base falla: "no se pudo leer" no es lo mismo que "nunca eligió". */
export async function leerGuardadas(cliente: ClienteSinTipos, usuarioId: string): Promise<PreferenciasGuardadas> {
  const { data, error } = await cliente
    .from(TABLA_PREFERENCIAS)
    .select(COLUMNAS)
    .eq("usuario_id", usuarioId)
    .maybeSingle();
  if (error) throw error;
  return leerFila(data);
}

/**
 * Guarda el cambio si nadie guardó otro desde `version`. `null` si alguien sí:
 * el teléfono no pisa lo que se acaba de elegir en la computadora.
 */
export async function guardarCambio(
  cliente: ClienteSinTipos,
  usuarioId: string,
  cambio: CambioRegional,
  version: number,
): Promise<PreferenciasGuardadas | null> {
  const tabla = cliente.from(TABLA_PREFERENCIAS);
  const { data, error } =
    version === 0
      ? await tabla.insert({ usuario_id: usuarioId, idioma: PREFERENCIAS_INICIALES.idioma, ...cambio, version: 1 }).select(COLUMNAS).maybeSingle()
      : await tabla
          .update({ ...cambio, version: version + 1, actualizado_en: new Date().toISOString() })
          .eq("usuario_id", usuarioId)
          .eq("version", version)
          .select(COLUMNAS)
          .maybeSingle();

  if (error?.code === "23505") return null;
  if (error) throw error;
  return data ? leerFila(data) : null;
}
