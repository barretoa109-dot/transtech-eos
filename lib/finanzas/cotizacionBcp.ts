/**
 * La cotización referencial diaria del Banco Central del Paraguay (v290).
 *
 * El BCP no publica una API: se lee la tabla de su página. Por eso la lectura
 * es desconfiada: si la página cambia de forma, `leerPlanillaBcp` devuelve
 * `null` y queda la última cotización buena, con su fecha a la vista.
 *
 * Es informativa. Ningún saldo se convierte con ella (ver `monedas.ts`).
 */

import { hoyEnParaguay } from "../fecha.ts";
import type { ClienteSinTipos } from "../supabase/sin-tipos.ts";

export const URL_BCP = "https://www.bcp.gov.py/webapps/web/cotizacion/monedas";

/** Las que van primero, en este orden. Sin alguna de ellas la planilla no se guarda. */
export const MONEDAS_PRINCIPALES = ["USD", "BRL", "ARS", "EUR"];

/** El BCP también publica el oro y los derechos especiales de giro del FMI, que no son monedas. */
const NO_SON_MONEDAS = ["XAU", "DEG", "XDR"];

/**
 * Con más de cinco días, algo falló: el feriado más largo es Semana Santa, y
 * la del miércoles santo sigue vigente hasta el lunes al mediodía.
 */
const DIAS_HASTA_ATRASADA = 5;

/** `guaranies`: cuántos vale UNA unidad de la moneda. */
export type CotizacionBcp = { moneda: string; guaranies: number };
export type PlanillaBcp = { fecha: string; cotizaciones: CotizacionBcp[] };

export type CotizacionesDelDia =
  | { disponible: false }
  | {
      disponible: true;
      fuente: { codigo: "bcp"; nombre: string; url: string };
      /** El día al que corresponde, según el BCP (AAAA-MM-DD). */
      fecha: string;
      /** Cuándo la leyó EOS. */
      obtenida_en: string;
      es_de_hoy: boolean;
      atrasada: boolean;
      /** Las principales primero; después el resto, por código. */
      cotizaciones: (CotizacionBcp & { principal: boolean })[];
    };

const MESES = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
];

function textoDe(html: string): string {
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;|&#160;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** "6.189,21": siempre con coma decimal. Otra forma no se adivina. */
function numeroBcp(texto: string): number | null {
  if (!/^(\d{1,3}(\.\d{3})+|\d+),\d+$/.test(texto)) return null;
  const valor = Number(texto.replace(/\./g, "").replace(",", "."));
  return valor > 0 ? valor : null;
}

function fechaDeLaPlanilla(texto: string): string | null {
  const m = /COTIZACIONES AL (?:[^\s\d]+ )?(\d{1,2}) DE ([A-Z]+) DEL? (\d{4})/i.exec(texto);
  if (!m) return null;
  const nombre = m[2].toLowerCase().replace("setiembre", "septiembre");
  const mes = MESES.indexOf(nombre) + 1;
  const dia = Number(m[1]);
  if (mes === 0 || dia < 1 || dia > 31) return null;
  return `${m[3]}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
}

/**
 * Las dos columnas de una fila dicen lo mismo de dos formas: si no coinciden,
 * se leyó la columna equivocada. Casi todas vienen como unidades por dólar;
 * unas pocas (euro, libra), como dólares por unidad. El centésimo de más es
 * por el redondeo de las monedas que valen menos de un guaraní.
 */
function cierra(guaranies: number, porDolar: number, dolar: number): boolean {
  return [dolar / porDolar, dolar * porDolar].some(
    (esperado) => Math.abs(guaranies - esperado) <= esperado * 0.02 + 0.01,
  );
}

/** Lee la planilla del BCP. `null` si algo no cierra. */
export function leerPlanillaBcp(html: string, hoy: string = hoyEnParaguay()): PlanillaBcp | null {
  const fecha = fechaDeLaPlanilla(textoDe(html));
  if (!fecha || fecha > hoy) return null;

  const leidas = new Map<string, { porDolar: number | null; guaranies: number | null }>();
  for (const [, fila] of html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const celdas = [...fila.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(([, c]) => textoDe(c));
    const en = celdas.findIndex((c) => /^[A-Z]{3}$/.test(c));
    if (en < 0 || NO_SON_MONEDAS.includes(celdas[en])) continue;
    leidas.set(celdas[en], {
      porDolar: numeroBcp(celdas[en + 1] ?? ""),
      guaranies: numeroBcp(celdas[en + 2] ?? ""),
    });
  }

  const dolar = leidas.get("USD");
  if (dolar?.porDolar !== 1 || dolar.guaranies === null) return null;

  const cotizaciones: CotizacionBcp[] = [];
  for (const [moneda, { porDolar, guaranies }] of leidas) {
    if (porDolar !== null && guaranies !== null && cierra(guaranies, porDolar, dolar.guaranies)) {
      cotizaciones.push({ moneda, guaranies });
    } else {
      console.error(`Cotización BCP: la fila de ${moneda} no se entiende; se omite.`);
    }
  }
  if (!MONEDAS_PRINCIPALES.every((p) => cotizaciones.some((c) => c.moneda === p))) return null;

  return { fecha, cotizaciones };
}

/**
 * Cuánto vale una unidad de `desde` en `hasta`, para mostrar un equivalente al
 * lado del saldo. `null` si el BCP no publica alguna de las dos.
 */
export function convertir(cotizaciones: CotizacionBcp[], desde: string, hasta: string): number | null {
  const enGuaranies = (moneda: string) =>
    moneda === "PYG" ? 1 : cotizaciones.find((c) => c.moneda === moneda)?.guaranies;
  const origen = enGuaranies(desde);
  const destino = enGuaranies(hasta);
  return origen && destino ? origen / destino : null;
}

/** Lee la página del BCP y guarda la planilla. Repetirlo el mismo día la corrige, no la duplica. */
export async function actualizarCotizacionBcp(
  admin: ClienteSinTipos,
): Promise<{ ok: true; planilla: PlanillaBcp } | { ok: false; motivo: string }> {
  let html: string;
  try {
    const respuesta = await fetch(URL_BCP, { cache: "no-store", signal: AbortSignal.timeout(20_000) });
    if (!respuesta.ok) return { ok: false, motivo: `El BCP devolvió HTTP ${respuesta.status}.` };
    html = await respuesta.text();
  } catch (error) {
    console.error("Cotización BCP: no se pudo leer la página:", error);
    return { ok: false, motivo: "No se pudo leer la página del BCP." };
  }

  const planilla = leerPlanillaBcp(html);
  if (!planilla) return { ok: false, motivo: "La planilla del BCP no tiene la forma esperada." };

  const obtenida_en = new Date().toISOString();
  const { error } = await admin.from("eos_cotizaciones_bcp_v290").upsert(
    planilla.cotizaciones.map((c) => ({ ...c, fecha: planilla.fecha, obtenida_en })),
    { onConflict: "fecha,moneda" },
  );
  if (error) {
    console.error("Cotización BCP: no se pudo guardar:", error);
    return { ok: false, motivo: "No se pudo guardar la cotización." };
  }

  return { ok: true, planilla };
}

type Fila = { fecha: string; moneda: string; guaranies: number | string; obtenida_en: string };

/** Arma la respuesta con las filas de un mismo día. */
export function armarCotizacionesDelDia(filas: Fila[], hoy: string = hoyEnParaguay()): CotizacionesDelDia {
  if (filas.length === 0) return { disponible: false };

  const orden = (moneda: string) => {
    const lugar = MONEDAS_PRINCIPALES.indexOf(moneda);
    return lugar < 0 ? MONEDAS_PRINCIPALES.length : lugar;
  };
  const { fecha, obtenida_en } = filas[0];
  const dias = (Date.parse(hoy) - Date.parse(fecha)) / 86_400_000;

  return {
    disponible: true,
    fuente: { codigo: "bcp", nombre: "Banco Central del Paraguay", url: URL_BCP },
    fecha,
    obtenida_en,
    es_de_hoy: dias === 0,
    atrasada: dias > DIAS_HASTA_ATRASADA,
    cotizaciones: filas
      .map((f) => ({
        moneda: f.moneda,
        guaranies: Number(f.guaranies),
        principal: MONEDAS_PRINCIPALES.includes(f.moneda),
      }))
      .sort((a, b) => orden(a.moneda) - orden(b.moneda) || (a.moneda < b.moneda ? -1 : 1)),
  };
}

export async function leerCotizacionesDelDia(admin: ClienteSinTipos): Promise<CotizacionesDelDia> {
  const ultima = await admin
    .from("eos_cotizaciones_bcp_v290")
    .select("fecha")
    .order("fecha", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!ultima.error && !ultima.data) return { disponible: false };

  const { data, error } = ultima.error
    ? ultima
    : await admin
        .from("eos_cotizaciones_bcp_v290")
        .select("fecha,moneda,guaranies,obtenida_en")
        .eq("fecha", ultima.data.fecha);

  if (error) {
    console.error("Cotización BCP: no se pudo leer:", error);
    return { disponible: false };
  }
  return armarCotizacionesDelDia(data as Fila[]);
}
