/**
 * El efectivo: la única entrada manual que la doctrina permite.
 *
 * La hoja de ruta lo dice sin vueltas: el efectivo es el punto ciego real, y la
 * salida es "entrada mínima por excepción, nunca como flujo principal". Este
 * módulo es esa excepción, y su único requisito de diseño es que cueste una
 * línea de texto.
 *
 * Si registrar un gasto en efectivo lleva más que escribir "gasté 50 mil en
 * nafta", el usuario no lo va a hacer, y EOS va a seguir mostrando un
 * disponible más alto del real. La capa de conciliación tapa ese agujero
 * después; esto lo evita antes.
 *
 * ============================================================
 * POR QUÉ ENTIENDE "50 MIL" Y NO SOLO "50.000"
 * ============================================================
 *
 * `parsearImporte` lee lo que escribe un banco. Esto lee lo que escribe una
 * persona apurada en la caja de una estación de servicio, y una persona en
 * Paraguay escribe "50 mil", "1,5 millones", "300 lucas". Un parser que exija
 * "50.000" hace que la vía de escape no se use, y una vía de escape que no se
 * usa es igual a no tenerla.
 */

import { decimalesDe, simboloDe } from "./monedas.ts";
import { leerNumeroLocal } from "./numeroLocal.ts";

/** Las que se saben escribir en pantalla (`MONEDAS`), por si alguien paga en reales. */
export type MonedaRapida = "PYG" | "USD" | "BRL" | "ARS" | "EUR";

export type GastoRapido = {
  tipo: "ingreso" | "gasto";
  monto: number;
  moneda: MonedaRapida;
  descripcion: string;
  fecha: string;
  /** Qué tan seguro está EOS de haber entendido. La UI lo devuelve en palabras. */
  confianza: number;
};

/** Multiplicadores tal como se dicen, no como se escriben en un extracto. */
const MILLONES = "millones|millon|millions?|milhoes|milhao|palos?";
const MILES = "mil|lucas?|thousand|k";

/** Cómo se nombra cada moneda, sin acentos y en minúsculas. */
const NOMBRES_DE_MONEDA: [MonedaRapida, string][] = [
  ["PYG", "gs|guaranies|guarani|pyg|₲"],
  ["USD", "us\\$|u\\$s|usd|dolares|dolar|dollars?"],
  ["BRL", "r\\$|brl|reales|reais"],
  ["ARS", "ar\\$|ars|pesos"],
  ["EUR", "€|eur|euros?"],
  // Al final: "R$" y "US$" también llevan el signo solo.
  ["USD", "\\$"],
];

const MONEDA_ANTES = NOMBRES_DE_MONEDA.map(
  ([moneda, n]) => [moneda, new RegExp(`(?<![a-z$])(?:${n})\\.?\\s*$`)] as const,
);
const MONEDA_DESPUES = NOMBRES_DE_MONEDA.map(
  ([moneda, n]) => [moneda, new RegExp(`^\\s*(?:de )?(?:${n})(?![a-z$])\\.?`)] as const,
);
const MONEDA_SUELTA = NOMBRES_DE_MONEDA.map(
  ([moneda, n]) => [moneda, new RegExp(`(?<![a-z$])(?:${n})(?![a-z$])`)] as const,
);

/** Primera persona: es alguien contando lo que hizo, no un aviso del banco. */
const VERBOS_DE_SALIDA = [
  "gaste", "gasté", "pague", "pagué", "compre", "compré", "puse", "cargue",
  "cargué", "salio", "salió", "me costo", "me costó", "di", "abone", "aboné",
  "preste", "devolvi",
  "spent", "paid", "bought", "cost", "gastei", "paguei", "comprei", "custou",
];

const VERBOS_DE_ENTRADA = [
  "cobre", "cobré", "me pagaron", "vendi", "vendí", "entro", "entró",
  "recibi", "recibí", "me dieron", "ingreso", "ingresos", "ingresó",
  // Plata que otro me manda. Sin esto, "me depositaron 2 millones" se restaba.
  "me depositaron", "me deposito", "me transfirieron", "me transfirio", "me acreditaron",
  "me devolvieron", "me devolvio", "me reembolsaron", "me mandaron", "me mando",
  "me enviaron", "me envio", "me giraron", "me giro", "me pago", "me prestaron",
  "me presto", "me regalaron", "gane", "vendimos", "cobramos", "recibimos",
  "received", "earned", "sold", "got paid", "recebi", "ganhei", "me pagaram", "entrou",
];

/**
 * Como palabras enteras: buscados como pedazo, "almuerzo en el centro" se
 * guardaba como ingreso por el "entró" de adentro, y "me pagaron el día" como
 * gasto por el "di".
 */
const comoPalabras = (lista: string[]) => new RegExp(`\\b(${lista.map(sinAcentos).join("|")})\\b`);
const SALE = comoPalabras(VERBOS_DE_SALIDA);
const ENTRA = comoPalabras(VERBOS_DE_ENTRADA);

const MESES = "enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre";

/**
 * "Sueldo 4 millones" es plata que entra. Solo cuando la línea no dice nada
 * más: "sueldo de María" o "sueldo empleada" es alguien pagando un sueldo.
 */
const ES_MI_SUELDO = new RegExp(
  `^(?:mi |el |cobro de |cobro )?(?:sueldo|salario|aguinaldo|jubilacion)(?: (?:de|del|este|mes|hoy|ayer|\\d{4}|${MESES}))*$`,
);

/** Palabras que solo describen la operación y ensucian la descripción. */
const RELLENO = new Set([
  "de", "en", "por", "para", "a", "el", "la", "los", "las", "un", "una",
  "gs", "guaranies", "guaraníes", "pyg", "usd", "dolares", "reales", "pesos", "euros", "₲", "$", "y", "con", "al", "del",
  "got", "on", "for", "the", "at", "my", "of", "in", "o", "os", "as", "no", "na", "em", "do", "da", "meu", "minha", "com",
]);

function sinAcentos(texto: string): string {
  return texto.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

function sumarDias(iso: string, dias: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + dias * 86_400_000).toISOString().slice(0, 10);
}

/**
 * Separa la moneda pegada al número: "14.550gs" → "14.550 gs".
 *
 * Así se escribe en Paraguay, y sin el espacio el número no tenía dónde
 * terminar: la búsqueda retrocedía hasta "14." y guardaba ₲ 14 con "550gs"
 * como descripción. La "k" no se separa: "50k" ya se entiende sola.
 */
function separarUnidad(texto: string): string {
  // La "g" sola, únicamente con miles adelante: "14.550g" es plata, "500g" es peso.
  return texto
    .replace(/(\d)(gs|₲|pyg|guaranies|guaraníes|usd|dolares|dólares|reales|euros|€)(?![a-z])/gi, "$1 $2")
    .replace(/(\d\.\d{3})g(?![a-z])/gi, "$1 gs");
}

/**
 * Un número como se escribe en Paraguay: el punto separa miles y la coma es
 * decimal. "14.550" son catorce mil quinientos cincuenta, no 14,55. La regla
 * entera está en `leerNumeroLocal`, la misma que usan correos y documentos.
 */
export function numeroEscrito(crudo: string, conMultiplicador = false): number | null {
  const texto = crudo.trim();
  // "1,250 millones" es uno coma veinticinco: ahí la coma sigue siendo decimal.
  if (conMultiplicador && /^\d+,\d+$/.test(texto)) return Number(texto.replace(",", "."));
  return leerNumeroLocal(texto);
}

type Candidato = { monto: number; moneda: MonedaRapida; fuerza: number; inicio: number; fin: number };

/** Lo que tiene cifras y no es plata: fechas, horas, porcentajes, medidas. */
const NO_ES_PLATA = [
  /(?<![\d.,])\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?(?![\d/])/g,
  /\b\d{1,2}:\d{2}\b/g,
  /\d[\d.,]*\s*%/g,
  /\d[\d.,]*\s*(?:kg|kgs|kilos?|g|gr|grs|gramos?|km|kms|kilometros?|m|mts?|metros?|cm|mm|ml|cc|l|lts?|litros?|gb|mb)\b/g,
  // Lo que se cuenta va de a pocos: "6 cuotas". "840.000 cuota de facultad" es plata.
  /(?<![\d.,]|\d )\d{1,3}(?:,\d+)?\s*(?:cuotas?|unidades|unid|hs|horas?|min|minutos?|dias?|semanas?|meses|anos?|personas)\b/g,
  new RegExp(`\\b\\d{1,2}\\s+de\\s+(?:${MESES})(?:\\s+(?:de |del )?\\d{4})?\\b`, "g"),
];

const NUMERO = "\\d(?:[\\d.,]*\\d)?";
const IMPORTE = new RegExp(
  // "1 500 000", con espacios, o el número de siempre.
  // Con la moneda adelante alcanza un solo grupo: "Gs 1 500" no es ₲ 1.
  `(?<![\\d.,])(?:((?:(?<=(?:gs\\.?|₲|pyg)\\s*)\\d{1,3}(?: \\d{3})+|\\d{1,3}(?: \\d{3}){2,}))(?![\\d.,]*\\d)|(${NUMERO}|\\b(?:un|medio)(?=\\s+millon\\b)))` +
    `(?:\\s*(${MILLONES}|${MILES})\\b)?` +
    // "2 millones y medio", "1 millón 500 mil".
    `(?:(?<=\\b(?:${MILLONES}|${MILES}))\\s+(y medi[oa])\\b|(?<=(?:${MILLONES}))\\s+(?:y |con )?(${NUMERO})\\s*(?:${MILES})\\b)?`,
  "g",
);

/**
 * Todos los importes de la línea, con qué tan claro es que cada uno es plata.
 *
 * 4: trae la moneda o el "mil" pegados. 3: tiene puntos de miles. 2: un número
 * grande suelto. 1: podría ser un año. 0: un número chico ("3 remeras").
 */
function importesEn(plano: string, porDefecto: MonedaRapida): Candidato[] {
  // Se tapa con espacios para que las posiciones sigan valiendo.
  const tapado = NO_ES_PLATA.reduce((t, re) => t.replace(re, (x) => " ".repeat(x.length)), plano);
  const global = MONEDA_SUELTA.find(([, re]) => re.test(plano))?.[0] ?? porDefecto;
  const candidatos: Candidato[] = [];

  for (const m of tapado.matchAll(IMPORTE)) {
    const [tramo, conEspacios, escrito, palabra = "", medio, segundo] = m;
    const inicio = m.index;
    let fin = inicio + tramo.length;

    const antes = MONEDA_ANTES.find(([, re]) => re.test(tapado.slice(0, inicio)));
    // Cifras pegadas a una letra son un código o un modelo: "N95", "4x4".
    if (!antes && /[a-z]$/.test(tapado.slice(0, inicio))) continue;
    if (/^[a-z]/.test(tapado.slice(fin))) continue;
    const crudo = conEspacios?.replace(/ /g, "") ?? escrito;
    if (/^0\d/.test(crudo)) continue; // Un teléfono o un comprobante.

    const enMillones = new RegExp(`^(?:${MILLONES})$`).test(palabra);
    const factor = enMillones ? 1_000_000 : palabra ? 1_000 : 1;
    const base = crudo === "un" ? 1 : crudo === "medio" ? 0.5 : numeroEscrito(crudo, palabra !== "");
    if (base === null || base <= 0) continue;

    let monto = base * factor;
    if (palabra && medio) monto += factor / 2;
    if (segundo) {
      const resto = numeroEscrito(segundo, true);
      if (resto === null) continue;
      monto += resto * 1_000;
    }

    const despues = MONEDA_DESPUES.map(([moneda, re]) => [moneda, tapado.slice(fin).match(re)] as const).find(
      ([, hallada]) => hallada,
    );
    const pegada = antes?.[0] ?? despues?.[0];
    if (!antes && despues?.[1]) fin += despues[1][0].length;

    monto = Math.round(monto * 100) / 100;
    const fuerza =
      pegada || palabra
        ? 4
        : conEspacios || /[.,]\d{3}(?!\d)/.test(crudo)
          ? 3
          : monto < 1_000
            ? 0
            : /^(?:19|20)\d{2}$/.test(crudo)
              ? 1
              : 2;

    candidatos.push({ monto, moneda: pegada ?? global, fuerza, inicio, fin });
  }

  return candidatos;
}

/**
 * Encuentra el importe, resolviendo los multiplicadores hablados.
 *
 * Antes se quedaba con el PRIMER número de la línea: "compré 3 remeras por 150
 * mil" se guardaba como ₲ 3. Ahora gana el que más claramente es plata, y si
 * hay dos igual de claros ("50.000 de pan y 20.000 de leche") no se elige uno:
 * se pide de nuevo.
 *
 * Devuelve también el tramo de texto que ocupó, para poder sacarlo de la
 * descripción: "gasté 50 mil en nafta" tiene que quedar en "nafta", no en
 * "50 mil nafta".
 */
export function leerMonto(
  texto: string,
  /** En qué moneda está un número pelado. */
  porDefecto: MonedaRapida = "PYG",
): { monto: number; moneda: MonedaRapida; tramo: string } | null {
  const separado = separarUnidad(texto.normalize("NFC"));
  const plano = sinAcentos(separado);

  const candidatos = importesEn(plano, porDefecto);
  if (candidatos.length === 0) return null;

  const mejor = candidatos.reduce((a, b) => (b.fuerza > a.fuerza ? b : a));
  const dudoso = candidatos.some(
    (c) =>
      c !== mejor &&
      (c.fuerza >= 3 || c.fuerza === mejor.fuerza) &&
      (c.monto !== mejor.monto || c.moneda !== mejor.moneda),
  );
  if (dudoso) return null;

  // "2 remeras de 150 mil cada una": el total no está escrito.
  if (candidatos.length > 1 && /\bc\/u\b|\bcada un[oa]?\b/.test(plano)) return null;

  // "2 millones 300": ¿trescientos o trescientos mil? Se pregunta.
  const resto = plano.slice(mejor.inicio, mejor.fin);
  if (/millon(es)?$/.test(resto) && /^\s+\d{3}(?![\d.,])/.test(plano.slice(mejor.fin))) return null;

  // Un "mil" o "millones" sin número delante es un importe en palabras que acá
  // no se lee ("cien mil"). Quedarse con otro número de la línea sería inventar.
  const sueltos = [...plano.matchAll(/\b(?:mil|millon|millones)\b/g)];
  if (sueltos.some((p) => !candidatos.some((c) => p.index >= c.inicio && p.index < c.fin))) return null;

  if (mejor.moneda === "PYG") {
    // No hay fracciones de guaraní: "12.50" sin moneda no se sabe qué quiso decir.
    if (!Number.isInteger(mejor.monto)) return null;
    // Ni nada que cueste ₲ 50: "almuerzo 50" quiso decir 50 mil, o no es el
    // importe. Con la moneda escrita ("500 gs") sí se toma.
    if (mejor.fuerza === 0) return null;
  }

  return { monto: mejor.monto, moneda: mejor.moneda, tramo: separado.slice(mejor.inicio, mejor.fin) };
}

/** Ayer, anteayer, o hoy. Nadie carga un gasto en efectivo de hace un mes. */
export function leerFecha(texto: string, hoy: string): string {
  const plano = sinAcentos(texto);
  if (/\b(anteayer|anteontem|day before yesterday)\b/.test(plano)) return sumarDias(hoy, -2);
  if (/\b(ayer|ontem|yesterday)\b/.test(plano)) return sumarDias(hoy, -1);
  return hoy;
}

function leerDireccion(texto: string): { tipo: "ingreso" | "gasto"; seguro: boolean } {
  const plano = sinAcentos(texto);

  const entra = ENTRA.test(plano);
  // "Got paid" trae adentro un "paid" que no es un gasto.
  const sale = SALE.test(plano.replace(/\bgot paid\b/g, ""));

  if (entra && !sale) return { tipo: "ingreso", seguro: true };
  if (sale && !entra) return { tipo: "gasto", seguro: true };

  if (!entra && !sale && ES_MI_SUELDO.test(plano.replace(/[.,;:!]/g, " ").replace(/\s+/g, " ").trim())) {
    return { tipo: "ingreso", seguro: false };
  }

  // Sin verbo o con los dos, se asume gasto: es lo que el usuario viene a
  // registrar el 95% de las veces. Pero baja la confianza, y la pantalla lo
  // muestra para que el error se vea en el momento y no un mes después.
  return { tipo: "gasto", seguro: false };
}

function limpiarDescripcion(sinMonto: string): string {
  // Los verbos de varias palabras se sacan enteros: "me depositaron".
  const plano = sinAcentos(sinMonto);
  const verbos = [...plano.matchAll(new RegExp(`${ENTRA.source}|${SALE.source}`, "g"))].filter((v) =>
    v[0].includes(" "),
  );
  const sinVerbos = verbos.reduce(
    (t, v) => t.slice(0, v.index) + " ".repeat(v[0].length) + t.slice(v.index + v[0].length),
    sinMonto,
  );

  const palabras = sinVerbos
    .split(/\s+/)
    .map((p) => p.replace(/[.,;:!¡?¿]+$/g, "").trim())
    .filter(Boolean)
    .filter((p) => {
      const plano = sinAcentos(p);
      if (RELLENO.has(plano)) return false;
      if (VERBOS_DE_SALIDA.some((v) => sinAcentos(v) === plano)) return false;
      if (VERBOS_DE_ENTRADA.some((v) => sinAcentos(v) === plano)) return false;
      if (/^(ayer|anteayer|hoy|mil|millones|millon|lucas|luca|millions?|thousand|milhao|milhoes|yesterday|today|ontem|anteontem|hoje)$/.test(plano)) return false;
      if (/^\d+$/.test(plano)) return false;
      if (/^(us|u|r|ar)?\$s?$/.test(plano)) return false;
      return true;
    });

  return palabras.join(" ").trim();
}

/**
 * Convierte una línea escrita a las apuradas en un movimiento.
 *
 * Devuelve `null` cuando no encuentra un importe: es preferible que la
 * pantalla diga "no te entendí" a guardar un movimiento inventado. Guardrail 3.
 */
export function interpretar(texto: string, hoy: string): GastoRapido | null {
  const original = (texto ?? "").trim();
  if (original.length === 0 || original.length > 200) return null;
  // El mismo texto que lee `leerMonto`, para que el tramo del importe se
  // encuentre al sacarlo de la descripción.
  const limpio = separarUnidad(original.normalize("NFC"));

  const importe = leerMonto(limpio);
  if (!importe) return null;

  const sinMonto = limpio.replace(importe.tramo, () => " ");
  const direccion = leerDireccion(sinMonto);
  const descripcion = limpiarDescripcion(sinMonto);

  // Confianza: el verbo es la señal fuerte; la descripción, la de respaldo.
  // Nunca llega a 1: es una línea escrita al paso, no un aviso del banco.
  let confianza = 0.5;
  if (direccion.seguro) confianza += 0.3;
  if (descripcion.length >= 3) confianza += 0.15;

  return {
    tipo: direccion.tipo,
    monto: importe.monto,
    moneda: importe.moneda,
    descripcion: descripcion || "Efectivo",
    fecha: leerFecha(limpio, hoy),
    confianza: Math.round(Math.min(0.95, confianza) * 100) / 100,
  };
}

/**
 * ¿Esta línea NO es un gasto suelto, aunque tenga un importe?
 *
 * Caso real (27/09/2026): en la caja rápida de Personal alguien escribió
 * "OpenAI y Claude Pro son 120.000gs mensuales, no 120gs" —estaba corrigiendo
 * un gasto fijo— y se guardó un gasto NUEVO de ₲ 120.000 llamado "OpenAI
 * Claude Pro son mensuales no". La caja no pide confirmación a propósito, así
 * que lo que no es un gasto de una vez no puede entrar por acá: una
 * corrección o algo que se repite todos los meses lo resuelve el chat, que
 * sabe buscar lo que ya está anotado y cambiarlo.
 *
 * Devuelve el motivo para mostrar, o `null` si es un gasto normal.
 */
const SE_REPITE =
  /\b(mensual(es|mente)?|monthly|(per|every|a|each) (month|week|year)|weekly|yearly|subscription|mensa(l|is|lmente)|todo mes|todos os meses|assinatura|por mes|cada mes|todos los meses|al mes|semanal(es)?|cada semana|anual(es)?|por año|cada año|suscripci[oó]n|d[eé]bito autom[aá]tico|de cada mes)\b/;
const CORRIGE =
  /\b(correg\w*|corrij\w*|cambi[aá]\w*|en vez de|en lugar de|donde dice|deber[ií]a|deb[eé]s|estaba mal|est[aá] mal|no era|no son|instead of|should be|should have been|em vez de|deveria|estava errado|was wrong|is wrong)\b|,\s*no\s+\d/;

export function noEsGastoSuelto(texto: string): string | null {
  const plano = sinAcentos((texto ?? "").toLowerCase());

  if (CORRIGE.test(plano)) {
    return "Eso parece una corrección de algo que ya está anotado. Decíselo a EOS en el chat y lo corrige ahí; esta caja solo anota gastos nuevos.";
  }
  if (SE_REPITE.test(plano)) {
    return "Eso parece un gasto que se repite. Decíselo a EOS en el chat y lo anota como fijo; esta caja solo anota gastos de una vez.";
  }
  return null;
}

/**
 * Lo que la pantalla le devuelve al usuario después de guardar.
 *
 * No es cortesía: es el mecanismo de corrección. Como esto se guarda sin pedir
 * confirmación —a propósito, para que cueste una línea—, la única defensa
 * contra un error de lectura es que el usuario VEA lo que EOS entendió, en el
 * momento, cuando todavía se acuerda de cuánto gastó.
 */
export function confirmar(gasto: GastoRapido): string {
  const simbolo = simboloDe(gasto.moneda);
  const monto = new Intl.NumberFormat("es-PY", { maximumFractionDigits: decimalesDe(gasto.moneda) }).format(gasto.monto);
  const verbo = gasto.tipo === "ingreso" ? "Entró" : "Salió";

  return `${verbo} ${simbolo} ${monto} — ${gasto.descripcion}`;
}
