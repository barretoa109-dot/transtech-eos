/** Los idiomas y formatos de EOS, y cuáles están prendidos. */

export const IDIOMAS = ["es", "en", "pt", "de", "zh"] as const;
export type Idioma = (typeof IDIOMAS)[number];

export const FORMATOS = ["es-PY", "en-US", "pt-BR", "de-DE", "zh-CN"] as const;
export type FormatoRegional = (typeof FORMATOS)[number];

/**
 * Los que una persona puede elegir, y los que se aplican solos por el idioma
 * del dispositivo.
 *
 * Solo español mientras las pantallas viejas tengan sus textos adentro: con
 * otro, media app saldría en cada idioma. El selector muestra el resto como
 * "Pronto".
 */
export const IDIOMAS_PRENDIDOS: readonly Idioma[] = ["es"];

/**
 * A estos el CI les exige todos los textos: son los próximos en prenderse.
 *
 * Alemán y chino esperan a que alguien que los hable los revise (decisión del
 * dueño, 24/12/2026).
 */
export const IDIOMAS_COMPLETOS: readonly Idioma[] = ["es", "en", "pt"];

/**
 * Los formatos que una persona puede elegir.
 *
 * Solo `es-PY` mientras queden casillas de plata que lean siempre a la
 * paraguaya. Con otro formato elegido, "1,500.50" ahí se guardaría como 1,50.
 */
export const FORMATOS_PRENDIDOS: readonly FormatoRegional[] = ["es-PY"];

/** Cada idioma con su propio nombre: quien lo busca tiene que poder leerlo. */
export const NOMBRE_DE_IDIOMA: Record<Idioma, string> = {
  es: "Español",
  en: "English",
  pt: "Português",
  de: "Deutsch",
  zh: "中文",
};

/** Los archivos de `mensajes/<idioma>/`. Cada pantalla carga solo el suyo. */
export const ARCHIVOS = ["common", "ajustes", "loans", "marco", "secciones", "inicio", "finanzas", "agenda", "negocio", "crm", "empresa", "indicadores", "aprendizaje", "chat", "cuenta", "planes", "entrada", "pago", "servidor", "bienvenida"] as const;
export type Archivo = (typeof ARCHIVOS)[number];

/** Los que se cargan siempre: lo que se ve sin abrir ninguna sección. */
export const ARCHIVOS_BASE = ["common", "ajustes", "marco", "secciones", "inicio", "chat", "servidor"] as const satisfies readonly Archivo[];

export function esIdiomaPrendido(valor: unknown): valor is Idioma {
  return (IDIOMAS_PRENDIDOS as readonly unknown[]).includes(valor);
}

export function esFormatoPrendido(valor: unknown): valor is FormatoRegional {
  return (FORMATOS_PRENDIDOS as readonly unknown[]).includes(valor);
}

/** El primero de `Accept-Language` que EOS puede aplicar solo. */
export function idiomaDelDispositivo(aceptados: string | null | undefined): Idioma {
  const pedidos = (aceptados ?? "")
    .split(",")
    .map((parte, orden) => {
      const [codigo, ...parametros] = parte.trim().toLowerCase().split(";");
      const q = parametros.map((p) => /^\s*q=([\d.]+)\s*$/.exec(p)?.[1]).find(Boolean);
      return { idioma: codigo.split("-")[0], peso: q === undefined ? 1 : Number(q), orden };
    })
    .filter((p) => p.peso > 0)
    .sort((a, b) => b.peso - a.peso || a.orden - b.orden);

  for (const { idioma } of pedidos) {
    const encontrado = IDIOMAS_PRENDIDOS.find((i) => i === idioma);
    if (encontrado) return encontrado;
  }
  return "es";
}

/** El idioma en que se escribe la pantalla: el elegido o, si no eligió, el del dispositivo. */
export function idiomaEfectivo(elegido: Idioma | null, aceptados: string | null | undefined): Idioma {
  return esIdiomaPrendido(elegido) ? elegido : idiomaDelDispositivo(aceptados);
}

/** "PYG y USD", "PYG and USD". */
export function enumerar(partes: string[], idioma: Idioma): string {
  return new Intl.ListFormat(idioma, { type: "conjunction" }).format(partes);
}
