import { normalizarDescripcion } from "./recurrencia.ts";

/**
 * Si un movimiento es Personal o del Negocio, según las reglas de la persona.
 *
 * Manda lo más específico: el comercio, después una palabra, después el horario.
 * Sin una regla que aplique no se etiqueta: no hay "probablemente". Puro, sin I/O.
 */

export type Ambito = "personal" | "negocio";
export type ClaseRegla = "comercio" | "palabra" | "horario";

export type ReglaAmbito = {
  id: string;
  clase: ClaseRegla;
  patron: string;
  ambito: Ambito;
  origen: "persona" | "aprendida";
  veces: number;
  /** 0 es domingo. */
  dias: number[] | null;
  /** "HH:MM". Sin horas, vale todo el día. */
  desde: string | null;
  hasta: string | null;
};

export type Etiqueta = {
  ambito: Ambito;
  por: ClaseRegla;
  patron: string;
  /** Se puede aplicar sin preguntar: la escribió la persona, o ya dijo lo mismo dos veces. */
  automatica: boolean;
};

export const VECES_PARA_APLICAR_SOLA = 2;

/**
 * Descripciones que no nombran a nadie. Aprender de "Transferencia enviada"
 * mandaría todas las transferencias al mismo lado.
 */
const GENERICAS = new Set(
  (
    "a al ahorro alerta anulacion atm aviso banco bancaria bancario billetera caja cajero cargo cheque compra compras comercio " +
    "comprobante con consumo credito cuenta cuota de debito del deposito descripcion detalle efectivo el electronica en entrada " +
    "enviada enviado envio extraccion factura fecha gasto giro gs guaranies hacia importe ingreso la local mercaderia monto movimiento " +
    "notificacion nro numero operacion otro otros pago pagos para por pos pyg qr realizada realizado realizaste recibida recibido " +
    "recibo referencia retiro salida sin sipap spi su tarjeta ticket total transaccion transf transferencia transferencias tu un una " +
    "varios venta ventas"
  ).split(" "),
);

/** El comercio de una descripción, o `null` si no nombra a ninguno. */
export function comercioDe(descripcion: string | null | undefined): string | null {
  const patron = normalizarDescripcion(descripcion ?? null).slice(0, 120).trim();
  const nombra = patron.split(" ").some((p) => p.length > 1 && !GENERICAS.has(p));
  return patron.length >= 2 && nombra ? patron : null;
}

function diaDeSemana(fecha: string): number {
  return new Date(`${fecha}T12:00:00Z`).getUTCDay();
}

function enHorario(regla: ReglaAmbito, fecha: string | null, hora: string | null): boolean {
  if (!fecha || !regla.dias) return false;
  const dia = diaDeSemana(fecha);
  const { desde, hasta } = regla;
  if (!desde || !hasta) return regla.dias.includes(dia);
  // Sin la hora no se sabe si cae adentro.
  if (!hora) return false;
  if (desde < hasta) return regla.dias.includes(dia) && hora >= desde && hora < hasta;
  // Un turno que cruza la medianoche es del día en que empezó.
  return (hora >= desde && regla.dias.includes(dia)) || (hora < hasta && regla.dias.includes((dia + 6) % 7));
}

/**
 * `aviso`: la descripción es un pedazo del correo del banco y no el comercio
 * solo, así que el comercio se busca adentro, como una palabra.
 */
export function etiquetar(
  movimiento: { descripcion: string | null; fecha: string | null; hora?: string | null; aviso?: boolean },
  reglas: ReglaAmbito[],
): Etiqueta | null {
  const texto = normalizarDescripcion(movimiento.descripcion);
  const comercio = comercioDe(movimiento.descripcion);
  const de = (clase: ClaseRegla) => reglas.filter((r) => r.clase === clase);

  const adentro = (r: ReglaAmbito) => r.patron.length >= 3 && ` ${texto} `.includes(` ${r.patron} `);

  const candidatas = [
    de("comercio").filter((r) => (movimiento.aviso ? adentro(r) : r.patron === comercio)),
    de("palabra").filter(adentro),
    de("horario").filter((r) => enHorario(r, movimiento.fecha, movimiento.hora ?? null)),
  ].find((grupo) => grupo.length > 0);
  if (!candidatas) return null;

  // La más larga es la más específica: "uber eats" le gana a "uber". En horario no hay más específica.
  const largo = Math.max(...candidatas.map((r) => r.patron.length));
  const finales = candidatas[0].clase !== "horario" ? candidatas.filter((r) => r.patron.length === largo) : candidatas;
  // Dos reglas que se contradicen no deciden nada.
  if (finales.some((r) => r.ambito !== finales[0].ambito)) return null;

  const [regla] = finales;
  return {
    ambito: regla.ambito,
    por: regla.clase,
    patron: regla.patron,
    automatica: regla.origen === "persona" || regla.veces >= VECES_PARA_APLICAR_SOLA,
  };
}

/** Qué se aprende de lo confirmado: cada comercio una vez, y nada de los que quedaron en los dos lados. */
export function aprendizajes(movimientos: { descripcion: string; ambito: Ambito }[]): { patron: string; ambito: Ambito }[] {
  const porComercio = new Map<string, Ambito | null>();
  for (const m of movimientos) {
    const patron = comercioDe(m.descripcion);
    if (!patron) continue;
    const previo = porComercio.get(patron);
    porComercio.set(patron, previo === undefined || previo === m.ambito ? m.ambito : null);
  }
  return [...porComercio].flatMap(([patron, ambito]) => (ambito ? [{ patron, ambito }] : []));
}

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

export type ReglaNueva = Pick<ReglaAmbito, "clase" | "patron" | "ambito" | "dias" | "desde" | "hasta">;

/** La regla que escribió la persona: `{ clase, valor, ambito }` o `{ clase: "horario", dias, desde?, hasta?, ambito }`. */
export function leerRegla(crudo: unknown): ReglaNueva | { error: string } {
  const c = (crudo ?? {}) as Record<string, unknown>;
  const ambito = c.ambito;
  if (ambito !== "personal" && ambito !== "negocio") return { error: "Elegí Personal o Negocio." };

  if (c.clase === "comercio" || c.clase === "palabra") {
    const valor = typeof c.valor === "string" ? c.valor : "";
    const patron = c.clase === "comercio" ? comercioDe(valor) : normalizarDescripcion(valor).slice(0, 120).trim();
    if (!patron || patron.length < 3 || GENERICAS.has(patron)) {
      return { error: "Escribí un comercio o una palabra que lo distinga, de al menos tres letras." };
    }
    return { clase: c.clase, patron, ambito, dias: null, desde: null, hasta: null };
  }

  if (c.clase === "horario") {
    const crudos = Array.isArray(c.dias) ? c.dias : [];
    const dias = [...new Set(crudos)].sort() as number[];
    if (dias.length === 0 || !dias.every((d) => Number.isInteger(d) && d >= 0 && d <= 6)) return { error: "Elegí al menos un día." };
    const desde = typeof c.desde === "string" && c.desde ? c.desde : null;
    const hasta = typeof c.hasta === "string" && c.hasta ? c.hasta : null;
    if ((desde === null) !== (hasta === null)) return { error: "Poné desde y hasta qué hora." };
    if (desde && hasta && (!HORA.test(desde) || !HORA.test(hasta) || desde === hasta)) return { error: "El horario no es válido." };
    return { clase: "horario", patron: `${dias.join(",")} ${desde ? `${desde}-${hasta}` : "todo el día"}`, ambito, dias, desde, hasta };
  }

  return { error: "La regla tiene que ser por comercio, palabra u horario." };
}
