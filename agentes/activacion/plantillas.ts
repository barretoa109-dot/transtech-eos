/**
 * Los textos de Activación. Cualquier letra que cambie acá es otra versión del
 * agente y no sale hasta que el dueño la apruebe (regla 7).
 *
 * El correo de primer registro dice tres cosas: qué quedó anotado, un solo
 * paso siguiente que le sirve, y (si no lo tiene) que también puede escribir
 * por WhatsApp. Nada de rachas, metas inventadas ni "no lo dejes" (regla 4).
 * Cada paso siguiente describe algo que EOS hace hoy.
 */

type Registro = { que: string; siguiente: string };

const REGISTROS: Record<string, Registro> = {
  REGISTRAR_VENTA: {
    que: "tu primera venta",
    siguiente: "Contale también un gasto del negocio, como se lo contarías a alguien: así EOS te muestra cuánto te queda de verdad.",
  },
  REGISTRAR_COMPRA: {
    que: "tu primera compra",
    siguiente: "Contale una venta, como se la contarías a alguien: así EOS te muestra cuánto te queda de verdad.",
  },
  REGISTRAR_COMPRA_TARJETA: {
    que: "tu primera compra con tarjeta",
    siguiente: "Cada vez que compres con la tarjeta, contáselo: EOS lo va sumando a esa tarjeta, sin esperar al extracto.",
  },
  REGISTRAR_MOVIMIENTO_PERSONAL: {
    que: "tu primer movimiento personal",
    siguiente: "Contale tus gastos fijos del mes, como el alquiler o la luz: así EOS te muestra el mes completo, no solo lo del día.",
  },
  CREAR_PRODUCTO: {
    que: "tu primer producto",
    siguiente: "La próxima vez que vendas ese producto, contáselo: EOS anota la venta y te descuenta el stock.",
  },
  REGISTRAR_COBRO: {
    que: "tu primer cobro",
    siguiente: "Preguntale «¿quién me debe?» y te da la lista, de lo más atrasado a lo más nuevo.",
  },
  CREAR_CONTACTO: {
    que: "tu primer contacto",
    siguiente: "Cuando le vendas o le cobres, nombralo: así lo que tiene que ver con esa persona queda junto.",
  },
  CREAR_TAREA: {
    que: "tu primer recordatorio",
    siguiente: "Contale una venta o un gasto del día: con eso EOS empieza a armarte tus números.",
  },
  REGISTRAR_GASTO_FIJO: {
    que: "tu primer gasto fijo",
    siguiente: "Sumá los otros gastos fijos del mes: así EOS tiene en cuenta todo lo que se va cada mes.",
  },
  REGISTRAR_DEUDA: {
    que: "tu primera deuda",
    siguiente: "Cuando pagues una cuota, contáselo: así EOS la tiene al día.",
  },
  REGISTRAR_TARJETA: {
    que: "tu primera tarjeta",
    siguiente: "Cuando compres con ella, contáselo: EOS lo va sumando a esa tarjeta.",
  },
  DECLARAR_SALDO: {
    que: "tu primer saldo",
    siguiente: "Contale lo que entra y sale en el día: así EOS tiene tus números al día.",
  },
};

const GENERAL: Registro = {
  que: "tu primer registro",
  siguiente: "Seguí contándole lo de todos los días, como se lo contarías a alguien: con cada cosa que anota, mejor te puede mostrar cómo vas.",
};

export function textoPrimerRegistro(datos: { nombre: string | null; accion: string; whatsapp: boolean }) {
  const r = REGISTROS[datos.accion] ?? GENERAL;
  const parrafos = [
    datos.nombre ? `Hola, ${datos.nombre}:` : "Hola:",
    `Listo: EOS ya anotó ${r.que}.`,
    `Un paso que te sirve ahora: ${r.siguiente}`,
    ...(datos.whatsapp
      ? []
      : ["Si te queda más cómodo, también le podés escribir por WhatsApp, como a una persona. Se conecta en tu perfil, en un minuto."]),
    "Si algo no anduvo como esperabas, respondé este correo: lo lee una persona.",
  ];
  return {
    asunto: `Listo: EOS ya anotó ${r.que}`,
    titulo: `Ya anotó ${r.que}`,
    parrafos,
    cta: "Abrir EOS",
  };
}

export const PIE_ACTIVACION =
  "Te escribimos porque creaste tu cuenta en EOS hace pocos días. Si no querés recibir estos correos, darte de baja lleva un clic.";

/** El motivo con el que se escala una cuenta nueva sin registros. */
export const MOTIVO_SIN_REGISTRO = "Cuenta nueva sin ningún registro a las 72 horas";
