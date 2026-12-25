import { formatearMonto } from "../finanzas/formato.ts";
import servidor from "../../mensajes/es/servidor.json" with { type: "json" };
import { crearTraductor, type Textos } from "./textos.ts";

/**
 * Lo que redacta la lógica: qué texto de `mensajes/<idioma>/servidor.json` y
 * con qué datos. La pantalla lo escribe en el idioma de la persona
 * (`useFrases`), y el chat, los correos y los avisos, en español
 * (`enEspanol`). Un monto y una fecha viajan sin escribir, porque su formato es
 * otro ajuste.
 */
export type Dato = string | number | { monto: number; moneda: string } | { dia: string };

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
  formato: { dinero: (monto: number, moneda: string) => string; dia: (iso: string) => string },
): string {
  return t(
    clave,
    Object.fromEntries(
      Object.entries(datos).map(([nombre, dato]) => [
        nombre,
        typeof dato !== "object" ? dato : "monto" in dato ? formato.dinero(dato.monto, dato.moneda) : formato.dia(dato.dia),
      ]),
    ),
  );
}

const traductor = crearTraductor("es", "servidor", { servidor }) as unknown as Parameters<typeof escribirFrase>[1];

const diaYMes = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/** Para lo que se lee fuera de la app: el chat, los correos y los avisos. */
export const enEspanol = (f: Frase): string => escribirFrase(f, traductor, { dinero: formatearMonto, dia: diaYMes });

/** Un nombre que redactó EOS, en español y para traducir. */
export const conFrase = (f: Frase): Required<Nombrado> => ({ descripcion: enEspanol(f), frase: f });
