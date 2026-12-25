import { formatearMonto } from "../finanzas/formato.ts";
import { crearFormato, type Formato } from "./formato.ts";
import servidor from "../../mensajes/es/servidor.json" with { type: "json" };
import { crearTraductor, type Textos } from "./textos.ts";

/**
 * Lo que redacta la lógica: qué texto de `mensajes/<idioma>/servidor.json` y
 * con qué datos. La pantalla lo escribe en el idioma de la persona
 * (`useFrases`), y el chat, los correos y los avisos, en español
 * (`enEspanol`). Un monto y una fecha viajan sin escribir, porque su formato es
 * otro ajuste.
 */
export type Dato =
  | string
  | number
  | { monto: number; moneda: string }
  | { dia: string }
  /** Con el año, para lo que puede ser viejo. */
  | { fecha: string }
  | { numero: number; decimales: number }
  | { porcentaje: number; decimales: number }
  | Frase
  /** Una lista: se escribe separada con comas. */
  | (string | Frase)[];

type Hojas<T, P extends string = ""> = {
  [K in keyof T & string]: T[K] extends string ? `${P}${K}` : Hojas<T[K], `${P}${K}.`>;
}[keyof T & string];

export type ClaveDeFrase = Hojas<Textos["servidor"]>;

export type Frase = { clave: ClaveDeFrase; datos?: Record<string, Dato> };

/** Lo que tiene un nombre: el que escribió la persona o, con `frase`, el que redactó EOS. */
export type Nombrado = { descripcion: string; frase?: Frase };

/** Arma una frase. */
export const frase = (clave: ClaveDeFrase, datos?: Record<string, Dato>): Frase => (datos ? { clave, datos } : { clave });

export function escribirFrase(
  { clave, datos = {} }: Frase,
  t: (clave: ClaveDeFrase, datos: Record<string, string | number>) => string,
  formato: Pick<Formato, "dinero" | "numero" | "porcentaje"> & { dia: (iso: string) => string; fecha: (iso: string) => string },
): string {
  const escribir = (dato: Dato): string | number => {
    if (typeof dato !== "object") return dato;
    if (Array.isArray(dato)) return dato.map(escribir).join(", ");
    if ("monto" in dato) return formato.dinero(dato.monto, dato.moneda);
    if ("dia" in dato) return formato.dia(dato.dia);
    if ("fecha" in dato) return formato.fecha(dato.fecha);
    if ("numero" in dato) return formato.numero(dato.numero, dato.decimales);
    if ("porcentaje" in dato) return formato.porcentaje(dato.porcentaje, dato.decimales);
    return escribirFrase(dato, t, formato);
  };

  return t(clave, Object.fromEntries(Object.entries(datos).map(([nombre, dato]) => [nombre, escribir(dato)])));
}

const traductor = crearTraductor("es", "servidor", { servidor }) as unknown as Parameters<typeof escribirFrase>[1];

const enParaguay = crearFormato("es-PY");

const diaYMes = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/** Para lo que se lee fuera de la app: el chat, los correos y los avisos. */
export const enEspanol = (f: Frase): string => escribirFrase(f, traductor, { ...enParaguay, dinero: formatearMonto, dia: diaYMes, fecha: (iso) => `${diaYMes(iso)}/${iso.slice(0, 4)}` });

/** Un nombre que redactó EOS, en español y para traducir. */
export const conFrase = (f: Frase): Required<Nombrado> => ({ descripcion: enEspanol(f), frase: f });

/** Por qué un cálculo no es seguro del todo: en español para el chat, y para traducir. */
export type Motivos = { nivel: number; motivos: string[]; frases: Frase[] };

export const conMotivos = (nivel: number, frases: Frase[]): Motivos => ({ nivel, motivos: frases.map(enEspanol), frases });
