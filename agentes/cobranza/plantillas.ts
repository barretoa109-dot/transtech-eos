/**
 * Los textos de Cobranza. Están en `agentes/cobranza/` a propósito: cualquier
 * letra que cambie acá es otra versión del agente, y la base no lo deja
 * mandar nada hasta que el dueño apruebe esa versión (regla 7).
 *
 * Qué dicen y qué no (reglas 3 y 4):
 *   · Lo que de verdad pasa: cuándo vence, que las funciones del plan quedan
 *     en pausa ese día, que los datos no se borran, y dónde se renueva.
 *   · Sin cuenta regresiva, sin "última oportunidad", sin culpa. El día 7 es
 *     el último aviso y lo dice: después no se insiste.
 *   · No nombran el plan ni montos, y no piden datos de pago ni comprobantes
 *     por correo: el enlace lleva a la página de planes de EOS.
 *   · "Si ya pagaste, ignorá este correo": una transferencia puede estar en
 *     camino.
 */

export type PasoCobranza = "aviso" | "dia0" | "dia3" | "dia7";

export const PASOS_COBRANZA: readonly PasoCobranza[] = ["aviso", "dia0", "dia3", "dia7"];

export const ENLACE_RENOVAR = "https://www.transtech.com.py/planes";

export type TextoCobranza = { asunto: string; parrafos: string[] };

export function textoCobranza(paso: PasoCobranza, datos: { nombre: string | null; fecha: string }): TextoCobranza {
  const saludo = datos.nombre ? `Hola, ${datos.nombre}:` : "Hola:";
  const datosASalvo = "Tus datos están a salvo: no se borra nada de lo que cargaste.";
  const yaPagaste = "Si ya pagaste, ignorá este correo.";

  switch (paso) {
    case "aviso":
      return {
        asunto: `Tu plan de EOS vence el ${datos.fecha}`,
        parrafos: [
          saludo,
          `Para que lo tengas en cuenta: lo que pagaste en EOS cubre hasta el ${datos.fecha}.`,
          `Si querés seguir con las mismas funciones, podés renovar desde ${ENLACE_RENOVAR} cuando te quede cómodo.`,
          `Si no renovás, tu cuenta sigue andando con lo gratuito. ${datosASalvo}`,
          yaPagaste,
        ],
      };
    case "dia0":
      return {
        asunto: "Las funciones de tu plan de EOS quedaron en pausa",
        parrafos: [
          saludo,
          `El ${datos.fecha} venció lo que pagaste en EOS, así que las funciones de ese plan quedaron en pausa. Tu cuenta sigue andando con lo gratuito.`,
          datosASalvo,
          `Cuando quieras retomarlas, renovás desde ${ENLACE_RENOVAR} y vuelven apenas se acredita el pago.`,
          yaPagaste,
        ],
      };
    case "dia3":
      return {
        asunto: "Un recordatorio sobre tu plan de EOS",
        parrafos: [
          saludo,
          `Te recordamos que las funciones de tu plan están en pausa desde el ${datos.fecha}. ${datosASalvo}`,
          `Si querés retomarlas, renovás desde ${ENLACE_RENOVAR}.`,
          yaPagaste,
        ],
      };
    case "dia7":
      return {
        asunto: "Último aviso sobre tu plan de EOS",
        parrafos: [
          saludo,
          "Este es el último correo que te mandamos sobre esto.",
          `Si preferís seguir con lo gratuito, no tenés que hacer nada: tu cuenta y tus datos siguen ahí. Si en algún momento querés volver a las funciones de tu plan, renovás desde ${ENLACE_RENOVAR}.`,
          yaPagaste,
        ],
      };
  }
}

export const PIE_COBRANZA =
  "Te escribimos porque tu cuenta de EOS tenía un plan pago. Es un aviso de servicio: no te pedimos datos de pago ni claves por correo.";
