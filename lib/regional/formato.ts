import { esFechaISOValida } from "../fecha.ts";
import { decimalesDe, simboloDe } from "../finanzas/monedas.ts";
import type { FormatoRegional, Idioma } from "./idiomas.ts";

/**
 * Escribir y leer plata, números y fechas según el formato elegido.
 *
 * Lo delicado es LEER: "1.500" es mil quinientos en Paraguay y uno y medio en
 * Estados Unidos. Por eso `leerDinero` acepta solo lo que en ese formato se
 * entiende de una única manera, y ante la duda devuelve `null`: un error a la
 * vista se corrige, un monto mil veces menor guardado en silencio no.
 */
export type Formato = {
  dinero(valor: number, moneda: string): string;
  /** Guaraníes por unidad de otra moneda: "₲ 6.189,20", siempre con dos decimales. */
  cotizacion(valor: number): string;
  /** `decimales` es el máximo; no agrega ceros. */
  numero(valor: number, decimales?: number): string;
  /** 70 se escribe "70%". */
  porcentaje(valor: number, decimales?: number): string;
  /** "AAAA-MM-DD", sin pasar por la zona horaria del equipo. */
  fecha(iso: string, estilo?: "corta" | "larga"): string;
  /** `null` si es ambiguo o no es un monto de esa moneda. Nunca adivina. */
  leerDinero(texto: string, moneda: string): number | null;
  /** Para precargar una casilla: `leerDinero` lo vuelve a leer igual. */
  paraEditar(valor: number | string | null | undefined, moneda: string): string;
};

const SEPARADORES: Record<FormatoRegional, { miles: string; decimal: string }> = {
  "es-PY": { miles: ".", decimal: "," },
  "en-US": { miles: ",", decimal: "." },
  "pt-BR": { miles: ".", decimal: "," },
  "de-DE": { miles: ".", decimal: "," },
  "zh-CN": { miles: ",", decimal: "." },
};

/** Con qué región se escriben los nombres de días y meses de cada idioma. */
export const REGION: Record<Idioma, FormatoRegional> = {
  es: "es-PY",
  en: "en-US",
  pt: "pt-BR",
  de: "de-DE",
  zh: "zh-CN",
};

/** Cómo puede venir escrita cada moneda al lado del número. */
const MARCAS: Record<string, string[]> = {
  PYG: ["₲", "gs.", "gs", "pyg"],
  USD: ["us$", "u$s", "usd", "$"],
  BRL: ["r$", "brl"],
  ARS: ["ar$", "ars", "$"],
  EUR: ["€", "eur"],
};

function sinMarca(texto: string, moneda: string): string {
  const minusculas = texto.toLowerCase();
  for (const marca of MARCAS[moneda] ?? [moneda.toLowerCase()]) {
    if (minusculas.startsWith(marca)) return texto.slice(marca.length).trim();
    if (minusculas.endsWith(marca)) return texto.slice(0, -marca.length).trim();
  }
  return texto;
}

const escapar = (s: string) => (s === "." ? "\\." : s);

/**
 * @param idioma En qué idioma van los nombres de los meses. Sin él, el del
 *   formato. Son dos ajustes separados: alguien puede usar EOS en inglés con
 *   los números como en Paraguay.
 */
export function crearFormato(formato: FormatoRegional, idioma?: Idioma): Formato {
  const { miles, decimal } = SEPARADORES[formato];
  const palabras = idioma && REGION[idioma] !== formato ? REGION[idioma] : formato;
  const m = escapar(miles);
  const d = escapar(decimal);
  const patron = new RegExp(`^(0|[1-9]\\d*|[1-9]\\d{0,2}(?:${m}\\d{3})+)(?:${d}(\\d+))?$`);

  const numero = (valor: number, decimales = 2) =>
    new Intl.NumberFormat(formato, { maximumFractionDigits: decimales }).format(valor);

  return {
    numero,

    dinero(valor, moneda) {
      const codigo = (moneda || "PYG").toUpperCase();
      const decimales = decimalesDe(codigo);
      const escrito = new Intl.NumberFormat(formato, {
        minimumFractionDigits: decimales,
        maximumFractionDigits: decimales,
      }).format(decimales === 0 ? Math.round(valor) : valor);
      return `${simboloDe(codigo)} ${escrito}`.trim();
    },

    cotizacion(valor) {
      const escrito = new Intl.NumberFormat(formato, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(valor);
      return `${simboloDe("PYG")} ${escrito}`;
    },

    porcentaje: (valor, decimales = 1) => `${numero(valor, decimales)}${formato === "de-DE" ? "\u00a0%" : "%"}`,

    fecha(iso, estilo = "corta") {
      const dia = iso.slice(0, 10);
      if (!esFechaISOValida(dia)) return iso;
      const momento = new Date(`${dia}T00:00:00Z`);
      return estilo === "larga"
        ? new Intl.DateTimeFormat(palabras, { dateStyle: "long", timeZone: "UTC" }).format(momento)
        : new Intl.DateTimeFormat(formato, {
            day: "2-digit",
            month: "2-digit",
            year: "numeric",
            timeZone: "UTC",
          }).format(momento);
    },

    leerDinero(texto, moneda) {
      const codigo = (moneda || "PYG").toUpperCase();
      // NFKC: los dígitos de ancho completo de un teclado chino y los espacios duros.
      const partes = patron.exec(sinMarca(texto.normalize("NFKC").trim(), codigo));
      if (!partes) return null;

      const [, entero, fraccion = ""] = partes;
      const decimales = decimalesDe(codigo);
      // "1.500.000,00" en guaraníes es un monto redondo; "1,5" es un error.
      if (decimales === 0 ? /[^0]/.test(fraccion) || fraccion.length > 2 : fraccion.length > decimales) return null;

      const valor = Number(`${entero.replaceAll(miles, "")}.${fraccion || "0"}`);
      return valor <= Number.MAX_SAFE_INTEGER ? valor : null;
    },

    paraEditar(valor, moneda) {
      if (valor === null || valor === undefined || valor === "" || !Number.isFinite(Number(valor))) return "";
      return numero(Number(valor), decimalesDe((moneda || "PYG").toUpperCase()));
    },
  };
}

/**
 * Una casilla de plata con algo que no se entiende. Una pantalla traducida
 * muestra `common.monto.ilegible_texto` con estos dos datos.
 */
export class MontoIlegible extends Error {
  readonly texto: string;
  readonly ejemplo: string;

  constructor(texto: string, ejemplo: string) {
    super(`No entendí el monto “${texto}”. Escribilo así: ${ejemplo}.`);
    this.texto = texto;
    this.ejemplo = ejemplo;
  }
}

/** Lo escrito en una casilla: `null` si está vacía, y error si no es un monto. */
export function leerCasilla(f: Formato, texto: string, moneda: string): number | null {
  if (texto.trim() === "") return null;
  const valor = f.leerDinero(texto, moneda);
  if (valor === null) {
    throw new MontoIlegible(texto.trim(), f.numero(1500000));
  }
  return valor;
}
