/**
 * Los textos y el prompt de Retención. Cualquier cambio acá es otra versión y
 * no sale hasta que el dueño la apruebe (regla 7).
 *
 * El correo de "uso en baja" dice: lo que EOS ya tiene de su cuenta (con sus
 * números), una cosa concreta que puede pedirle con eso, y que no le vamos a
 * escribir de nuevo sobre esto. Nada de "te extrañamos", culpa, rachas ni
 * cuenta regresiva (regla 4).
 */

export const MODELO_RETENCION = "claude-haiku-5-5";

const NOMBRES: Record<string, [string, string]> = {
  REGISTRAR_VENTA: ["venta", "ventas"],
  REGISTRAR_COMPRA: ["compra", "compras"],
  REGISTRAR_COMPRA_TARJETA: ["compra con tarjeta", "compras con tarjeta"],
  REGISTRAR_MOVIMIENTO_PERSONAL: ["movimiento personal", "movimientos personales"],
  CREAR_PRODUCTO: ["producto", "productos"],
  REGISTRAR_COBRO: ["cobro", "cobros"],
  CREAR_CONTACTO: ["contacto", "contactos"],
  CREAR_TAREA: ["recordatorio", "recordatorios"],
  REGISTRAR_GASTO_FIJO: ["gasto fijo", "gastos fijos"],
  REGISTRAR_DEUDA: ["deuda", "deudas"],
  REGISTRAR_TARJETA: ["tarjeta", "tarjetas"],
  DECLARAR_SALDO: ["saldo", "saldos"],
};

/** Lo que EOS puede hacer con lo que ya tiene, por tipo de registro. Solo cosas que hace hoy. */
export const HALLAZGOS: Record<string, string> = {
  REGISTRAR_VENTA: "Con tus ventas cargadas, si le preguntás «¿cuánto vendí el mes pasado?», EOS te lo dice al momento.",
  REGISTRAR_COMPRA: "Con tus compras cargadas, si le preguntás «¿en qué gasté más el mes pasado?», EOS te lo muestra.",
  REGISTRAR_COBRO: "Si le preguntás «¿quién me debe?», EOS te da la lista, de lo más atrasado a lo más nuevo.",
  REGISTRAR_MOVIMIENTO_PERSONAL: "Si le preguntás «¿en qué se me fue la plata el mes pasado?», EOS te lo muestra con lo que ya cargaste.",
  REGISTRAR_GASTO_FIJO: "Tus gastos fijos siguen cargados: si le preguntás «¿qué tengo que pagar este mes?», EOS te los lista.",
  CREAR_PRODUCTO: "Tus productos siguen cargados: si le contás una venta, EOS la anota y te descuenta el stock.",
};

export const HALLAZGO_GENERAL = "Todo eso sigue cargado: cuando le contás algo nuevo, EOS lo suma a lo que ya tiene.";

/** "12 ventas, 4 compras y 1 producto", de los tipos que tienen nombre. */
export function resumenDeConteos(conteos: Record<string, number>): string {
  const partes = Object.entries(conteos)
    .filter(([verbo, n]) => NOMBRES[verbo] && n > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([verbo, n]) => `${n} ${n === 1 ? NOMBRES[verbo][0] : NOMBRES[verbo][1]}`);
  if (partes.length === 0) return "";
  if (partes.length === 1) return partes[0];
  return `${partes.slice(0, -1).join(", ")} y ${partes[partes.length - 1]}`;
}

/** El hallazgo fijo: el del tipo de registro que más usó y tiene uno. */
export function hallazgoFijo(conteos: Record<string, number>): string {
  const verbo = Object.entries(conteos)
    .filter(([v, n]) => HALLAZGOS[v] && n > 0)
    .sort((a, b) => b[1] - a[1])[0]?.[0];
  return verbo ? HALLAZGOS[verbo] : HALLAZGO_GENERAL;
}

export function textoUsoEnBaja(datos: { nombre: string | null; conteos: Record<string, number>; hallazgo: string }) {
  const resumen = resumenDeConteos(datos.conteos);
  return {
    asunto: "Lo que EOS ya tiene de tu cuenta",
    parrafos: [
      datos.nombre ? `Hola, ${datos.nombre}:` : "Hola:",
      resumen
        ? `En el último mes que usaste EOS le contaste ${resumen}. Eso sigue ahí: no se borró nada.`
        : "Lo que le contaste a EOS sigue ahí: no se borró nada.",
      datos.hallazgo,
      "Cuando quieras retomar, le escribís como siempre, desde la app o por WhatsApp. No te vamos a escribir de nuevo sobre esto.",
    ],
  };
}

export const PIE_RETENCION =
  "Te escribimos porque tenés una cuenta en EOS. Si no querés recibir estos correos, darte de baja lleva un clic.";

/** Para que Haiku escriba el hallazgo con otras palabras. Solo recibe contadores. */
export const SISTEMA_RETENCION = `Escribís UNA oración en español de Paraguay, con voseo, para un correo de EOS (una app que ayuda a personas y negocios a ordenar su plata hablándole como a una persona).

Recibís cuántos registros de cada tipo hizo una persona en su último mes de uso, y una lista de cosas que EOS puede hacer hoy. Elegí UNA de esas cosas que tenga sentido con lo que la persona registró y escribila como una sugerencia concreta y amable, con una pregunta de ejemplo entre «».

Reglas: solo cosas de la lista; sin números que no estén en los datos; nada de "te extrañamos", culpa, urgencia, rachas, "no te lo pierdas" ni promesas; nada de consejos financieros. Máximo 200 caracteres. Respondé solo la oración.`;

/** Lo que el hallazgo escrito por el modelo nunca puede decir. */
export const PROHIBIDO_RETENCION =
  /extra(ñ|n)a|racha|no te (lo )?pierdas|urgente|(ú|u)ltima (oportunidad|chance)|apurate|ilimitad|sin tope|sin l(í|i)mite|te conviene|invert/i;
