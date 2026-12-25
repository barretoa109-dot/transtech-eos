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

export type GastoRapido = {
  tipo: "ingreso" | "gasto";
  monto: number;
  moneda: "PYG" | "USD";
  descripcion: string;
  fecha: string;
  /** Qué tan seguro está EOS de haber entendido. La UI lo devuelve en palabras. */
  confianza: number;
};

/** Multiplicadores tal como se dicen, no como se escriben en un extracto. */
const MULTIPLICADORES: { patron: RegExp; factor: number }[] = [
  { patron: /\b(millones|millon|millón|millions?|milhao|milhoes)\b/, factor: 1_000_000 },
  { patron: /\b(mil|lucas|luca|thousand)\b/, factor: 1_000 },
  { patron: /(\d)\s*k\b/, factor: 1_000 },
];

/** Primera persona: es alguien contando lo que hizo, no un aviso del banco. */
const VERBOS_DE_SALIDA = [
  "gaste", "gasté", "pague", "pagué", "compre", "compré", "puse", "cargue",
  "cargué", "salio", "salió", "me costo", "me costó", "di", "abone", "aboné",
  "spent", "paid", "bought", "cost", "gastei", "paguei", "comprei", "custou",
];

const VERBOS_DE_ENTRADA = [
  "cobre", "cobré", "me pagaron", "vendi", "vendí", "entro", "entró",
  "recibi", "recibí", "me dieron", "ingreso", "ingresos", "ingresó",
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

/** Palabras que solo describen la operación y ensucian la descripción. */
const RELLENO = new Set([
  "de", "en", "por", "para", "a", "el", "la", "los", "las", "un", "una",
  "gs", "guaranies", "guaraníes", "pyg", "y", "con", "al", "del",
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
  return texto.replace(/(\d)(gs|g|₲|pyg|guaranies|guaraníes|usd)(?![a-z])/gi, "$1 $2");
}

/**
 * Un número como se escribe en Paraguay: el punto separa miles y la coma es
 * decimal. "14.550" son catorce mil quinientos cincuenta, no 14,55.
 *
 * La coma seguida de exactamente tres dígitos, sin multiplicador, también se
 * lee como miles ("14,550"): nadie anota un gasto en guaraníes con tres
 * decimales. Con multiplicador sigue siendo decimal ("1,5 millones").
 *
 * Al revés, un punto con una o dos cifras detrás no puede ser de miles:
 * "12.50 usd" son doce con cincuenta y "1.5 millones", un millón y medio.
 */
export function numeroEscrito(crudo: string, conMultiplicador = false): number | null {
  const texto = crudo.trim();
  if (!/^\d[\d.,]*$/.test(texto)) return null;

  let normalizado: string;
  if (!conMultiplicador && /^\d{1,3}(,\d{3})+$/.test(texto)) {
    normalizado = texto.replace(/,/g, "");
  } else if (/^\d+\.\d{1,2}$/.test(texto) || /^\d{1,3}(,\d{3})+\.\d{1,2}$/.test(texto)) {
    normalizado = texto.replace(/,/g, "");
  } else {
    normalizado = texto.replace(/\./g, "").replace(",", ".");
  }

  const valor = Number(normalizado);
  return Number.isFinite(valor) ? valor : null;
}

/**
 * Encuentra el importe, resolviendo los multiplicadores hablados.
 *
 * Devuelve también el tramo de texto que ocupó, para poder sacarlo de la
 * descripción: "gasté 50 mil en nafta" tiene que quedar en "nafta", no en
 * "50 mil nafta".
 */
export function leerMonto(texto: string): { monto: number; moneda: "PYG" | "USD"; tramo: string } | null {
  const plano = sinAcentos(separarUnidad(texto));

  // Número, con o sin separadores, seguido opcionalmente de un multiplicador.
  // Tiene que terminar en dígito: "14." no es un número, es el principio de
  // "14.550".
  const m = plano.match(/(\d(?:[\d.,]*\d)?)\s*(millones|millon|millions?|milhoes|milhao|mil|lucas|luca|thousand|k)?\b/);
  if (!m) return null;

  const crudo = m[1];
  const palabra = m[2] ?? "";

  const base = numeroEscrito(crudo, palabra !== "");
  if (base === null || base <= 0) return null;

  let factor = 1;
  for (const { patron, factor: f } of MULTIPLICADORES) {
    if (patron.test(palabra) || (palabra === "k" && f === 1_000)) {
      factor = f;
      break;
    }
  }

  const esUSD = /\b(usd|dolares|dolar|dollars?|us\$)\b/.test(plano) || /\$/.test(texto);
  const monto = Math.round(base * factor * 100) / 100;

  if (monto <= 0) return null;
  // No hay fracciones de guaraní: "12.50" sin moneda no se sabe qué quiso decir.
  if (!esUSD && !Number.isInteger(monto)) return null;

  return { monto, moneda: esUSD ? "USD" : "PYG", tramo: m[0] };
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

  // Sin verbo o con los dos, se asume gasto: es lo que el usuario viene a
  // registrar el 95% de las veces. Pero baja la confianza, y la pantalla lo
  // muestra para que el error se vea en el momento y no un mes después.
  return { tipo: "gasto", seguro: false };
}

function limpiarDescripcion(texto: string, tramoMonto: string): string {
  const sinMonto = texto.replace(new RegExp(tramoMonto.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"), " ");

  const palabras = sinMonto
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
  const limpio = separarUnidad(original);

  const importe = leerMonto(limpio);
  if (!importe) return null;

  const direccion = leerDireccion(limpio);
  const descripcion = limpiarDescripcion(limpio, importe.tramo);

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
  const simbolo = gasto.moneda === "USD" ? "US$" : "₲";
  const monto = new Intl.NumberFormat("es-PY").format(gasto.monto);
  const verbo = gasto.tipo === "ingreso" ? "Entró" : "Salió";

  return `${verbo} ${simbolo} ${monto} — ${gasto.descripcion}`;
}
