import { fechaValida, horaValida, MAX_MOVIMIENTOS, type Captura, type MovimientoLeido } from "./captura.ts";

/**
 * Un extracto en CSV se lee con código, no con IA: las columnas ya dicen qué es
 * cada cosa, los montos salen exactos y no cuesta nada.
 *
 * Ante cualquier duda (columnas que no se reconocen, moneda que no es
 * guaraníes, fechas al revés, montos sin signo) devuelve `null` y lo lee el
 * modelo. Adivinar acá daría un gasto por ingreso en todo el archivo.
 */

const COLUMNAS = {
  fecha: /^fecha/,
  descripcion: /descrip|concepto|detalle|movimiento|referencia|comercio/,
  debito: /^(debito|debe|cargo|egreso|salida|retiro)/,
  credito: /^(credito|haber|abono|ingreso|entrada|deposito)/,
  monto: /^(monto|importe|valor)/,
  tipo: /^(tipo|d\/c|dc|signo)/,
} as const;
type Columna = keyof typeof COLUMNAS;

const plano = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();

/** Filas y celdas, respetando las comillas (una descripción puede traer el separador adentro). */
export function celdas(texto: string, separador: string): string[][] {
  const filas: string[][] = [[]];
  let celda = "";
  let entreComillas = false;
  const cerrar = () => {
    filas[filas.length - 1].push(celda.trim());
    celda = "";
  };

  for (let i = 0; i < texto.length; i += 1) {
    const c = texto[i];
    if (entreComillas) {
      if (c !== '"') celda += c;
      else if (texto[i + 1] === '"') {
        celda += '"';
        i += 1;
      } else entreComillas = false;
    } else if (c === '"') entreComillas = true;
    else if (c === separador) cerrar();
    else if (c === "\n") {
      cerrar();
      filas.push([]);
    } else if (c !== "\r") celda += c;
  }
  cerrar();
  return filas;
}

function buscarEncabezado(filas: string[][]): { fila: number; columnas: Partial<Record<Columna, number>> } | null {
  // Los bancos ponen arriba el titular, la cuenta y el período.
  for (let fila = 0; fila < Math.min(filas.length, 30); fila += 1) {
    const columnas: Partial<Record<Columna, number>> = {};
    filas[fila].forEach((titulo, i) => {
      const t = plano(titulo);
      for (const clave of Object.keys(COLUMNAS) as Columna[]) {
        if (columnas[clave] === undefined && COLUMNAS[clave].test(t)) {
          columnas[clave] = i;
          break;
        }
      }
    });
    const hayMonto = (columnas.debito !== undefined && columnas.credito !== undefined) || columnas.monto !== undefined;
    if (columnas.fecha !== undefined && hayMonto) return { fila, columnas };
  }
  return null;
}

/** Un importe en guaraníes con su signo. 0 si está vacío; `null` si no es un número entero de guaraníes. */
export function importe(crudo: string): number | null {
  const limpio = crudo.replace(/gs\.?|₲|pyg|\s/gi, "");
  if (limpio === "" || limpio === "-") return 0;
  const partes = /^([-+]?)(\(?)(\d[\d.,]*)\)?(-?)$/.exec(limpio);
  if (!partes) return null;

  let digitos = partes[3];
  // Dos cifras detrás del último separador son centavos ("1500000.00"), no miles.
  const centavos = /[.,](\d{1,2})$/.exec(digitos);
  if (centavos) {
    if (Number(centavos[1]) !== 0) return null;
    digitos = digitos.slice(0, -centavos[0].length);
  }
  if (!/^\d+$/.test(digitos) && !/^\d{1,3}([.,]\d{3})+$/.test(digitos)) return null;

  const valor = Number(digitos.replace(/[.,]/g, ""));
  return partes[1] === "-" || partes[2] === "(" || partes[4] === "-" ? -valor : valor;
}

/** AAAA-MM-DD. `al_reves` si el mes no puede ser un mes: el archivo viene en mes/día. */
function leerFecha(crudo: string): string | "al_reves" | null {
  const iso = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})\b/.exec(crudo);
  const local = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})\b/.exec(crudo);
  const [anio, mes, dia] = iso ? [iso[1], iso[2], iso[3]] : local ? [local[3], local[2], local[1]] : ["", "", ""];
  if (!anio) return null;
  if (Number(mes) > 12) return "al_reves";
  return `${anio.length === 2 ? `20${anio}` : anio}-${mes.padStart(2, "0")}-${dia.padStart(2, "0")}`;
}

export function leerCsvDeExtracto(texto: string, hoy: string): Captura | null {
  if (/\busd\b|u\$s|us\$|d[oó]lar/i.test(texto)) return null;

  const limpio = texto.replace(/^\uFEFF/, "");
  for (const separador of [";", "\t", ",", "|"]) {
    const filas = celdas(limpio, separador);
    const encabezado = buscarEncabezado(filas);
    if (encabezado) return leerFilas(filas.slice(encabezado.fila + 1), encabezado.columnas, hoy);
  }
  return null;
}

function leerFilas(filas: string[][], columnas: Partial<Record<Columna, number>>, hoy: string): Captura | null {
  const dosColumnas = columnas.debito !== undefined && columnas.credito !== undefined;
  const movimientos: MovimientoLeido[] = [];
  let incompleta = false;
  let hayDireccion = dosColumnas;

  for (const fila of filas) {
    const celda = (c: Columna) => (columnas[c] === undefined ? "" : (fila[columnas[c]] ?? ""));
    const descripcion = celda("descripcion").replace(/\s+/g, " ").slice(0, 200);
    const fechaCruda = celda("fecha");
    // Sin fecha son los totales y saldos del pie.
    if (!fechaCruda || /^saldo\b/.test(plano(descripcion))) continue;

    const fecha = leerFecha(fechaCruda);
    if (fecha === "al_reves") return null;

    let neto: number | null;
    if (dosColumnas) {
      const debito = importe(celda("debito"));
      const credito = importe(celda("credito"));
      // Las dos llenas, o un crédito en negativo, es una fila que no se entiende.
      neto = debito === null || credito === null || (debito !== 0 && credito !== 0) || credito < 0 ? null : credito - Math.abs(debito);
    } else {
      neto = importe(celda("monto"));
      const tipo = plano(celda("tipo"));
      if (neto !== null && /^(d|debito|debe|egreso|gasto|cargo)$/.test(tipo)) {
        neto = -Math.abs(neto);
        hayDireccion = true;
      } else if (neto !== null && /^(c|credito|haber|ingreso|abono)$/.test(tipo)) {
        neto = Math.abs(neto);
        hayDireccion = true;
      } else if (neto !== null && neto < 0) hayDireccion = true;
      else if (tipo) return null;
    }

    if (neto === 0) continue;
    if (fecha === null || neto === null) {
      incompleta = true;
      continue;
    }

    movimientos.push({
      tipo: neto > 0 ? "ingreso" : "gasto",
      monto: Math.abs(neto),
      moneda: "PYG",
      fecha: fechaValida(fecha, hoy),
      // Un extracto que pone 00:00 en todas no está diciendo la hora.
      hora: horaValida(/\s(\d{1,2}:\d{2})/.exec(fechaCruda)?.[1]?.padStart(5, "0").replace("00:00", "")),
      descripcion: descripcion || (neto > 0 ? "Ingreso" : "Gasto"),
      entre_cuentas_propias: false,
    });
  }

  // Todos positivos y sin decir cuál entra y cuál sale: que lo mire el modelo.
  if (movimientos.length === 0 || !hayDireccion) return null;
  return {
    clase: "extracto",
    movimientos: movimientos.slice(0, MAX_MOVIMIENTOS),
    incompleta: incompleta || movimientos.length > MAX_MOVIMIENTOS,
  };
}
