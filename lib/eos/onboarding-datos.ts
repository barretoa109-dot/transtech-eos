import { numeroEscrito } from "../finanzas/gastoRapido.ts";
import { enEspanol, frase, type Frase } from "../regional/frases.ts";

/**
 * Lo que la persona escribió en el onboarding, listo para guardar.
 *
 * Los montos se escriben como en Paraguay: "1.500.000". Con `Number()` eso da
 * NaN y el renglón se descartaba en silencio, así que acá se leen con la misma
 * regla que el alta rápida, y lo que no se entiende se dice en vez de perderse.
 */

export type CuentaEscrita = {
  nombre: string;
  tipo: string;
  saldo: string;
  moneda: "PYG" | "USD";
  /** De cuándo es el saldo ya guardado. Si la persona corrige el monto, pasa a ser de hoy. */
  saldo_el?: string | null;
  institucion?: string | null;
  recibe_avisos: boolean;
};

export type FijoEscrito = {
  /** Con su id, el fijo conserva el registro de qué mes ya está pago. */
  id?: string;
  tipo: "ingreso" | "gasto";
  descripcion: string;
  monto: string;
  dia_del_mes: string;
};

/** Cómo se llama una cuenta a la que la persona no le puso nombre. */
export const nombrePorTipo = (tipo: string): Frase => frase("carga.cuenta", { tipo });

/** Lo que falta o no se entiende, para decirlo en el idioma de la persona. */
export class DatoIncompleto extends Error {
  readonly frase: Frase;
  constructor(f: Frase) {
    super(enEspanol(f));
    this.frase = f;
  }
}

/** Un número guardado, escrito como acá ("1.500.000") y que `leerMontoEscrito` vuelve a leer igual. */
export function aTextoEditable(valor: number | null | undefined): string {
  if (valor === null || valor === undefined) return "";
  const [entero, decimales] = String(valor).split(".");
  const conMiles = entero.replace(/\B(?=(\d{3})+$)/g, ".");
  return decimales ? `${conMiles},${decimales}` : conMiles;
}

/** `null` si está vacío. Tira un error legible si hay algo que no es un monto. */
export function leerMontoEscrito(crudo: string, deQue: string | Frase): number | null {
  const texto = crudo.replace(/₲|gs\.?|\s/gi, "");
  if (texto === "") return null;
  const valor = numeroEscrito(texto);
  if (valor === null) throw new DatoIncompleto(frase("carga.monto", { de: deQue }));
  return valor;
}

/**
 * La lista completa, porque la ruta la reemplaza entera: lo que no viaje acá se
 * pierde. Rehacer el onboarding borraba los saldos y la moneda de cada cuenta.
 */
export function cuentasParaGuardar(cuentas: CuentaEscrita[], escribir: (f: Frase) => string = enEspanol) {
  return cuentas.flatMap((c) => {
    // Una tarjeta no es plata que se tiene: un saldo recién escrito ahí no se toma.
    const crudo = c.tipo === "tarjeta_credito" && !c.saldo_el ? "" : c.saldo;
    const saldo = leerMontoEscrito(crudo, c.nombre.trim() || frase("carga.tu_cuenta"));
    const escrito = c.nombre.trim();
    // Con el saldo alcanza: no se pierde un dato porque falte ponerle nombre.
    const nombre = escrito.length >= 2 ? escrito : saldo !== null ? escribir(nombrePorTipo(c.tipo)) : "";
    if (!nombre) return [];
    return [
      {
        nombre,
        tipo: c.tipo,
        institucion: c.institucion ?? null,
        recibe_avisos: c.recibe_avisos,
        moneda: c.moneda,
        saldo_declarado: saldo,
        saldo_declarado_el: saldo === null ? null : (c.saldo_el ?? null),
      },
    ];
  });
}

export function fijosParaGuardar(fijos: FijoEscrito[]) {
  return fijos.flatMap((f) => {
    const descripcion = f.descripcion.trim();
    // Un renglón sin tocar no es un error.
    if (!descripcion && !f.monto.trim() && !f.dia_del_mes.trim()) return [];
    const deQue = descripcion || frase(f.tipo === "ingreso" ? "carga.ese_ingreso" : "carga.ese_gasto");
    if (descripcion.length < 2) throw new DatoIncompleto(frase("carga.sin_nombre"));
    const monto = leerMontoEscrito(f.monto, deQue);
    if (!monto) throw new DatoIncompleto(frase("carga.sin_monto", { de: deQue }));
    const dia = Number(f.dia_del_mes);
    if (!Number.isInteger(dia) || dia < 1 || dia > 31) throw new DatoIncompleto(frase("carga.dia", { de: deQue }));
    return [{ ...(f.id ? { id: f.id } : {}), tipo: f.tipo, descripcion, monto, dia_del_mes: dia }];
  });
}
