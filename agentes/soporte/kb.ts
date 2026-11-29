/**
 * La base de conocimiento de Soporte. Es lo ÚNICO que Soporte puede contestar:
 * si una pregunta no está cubierta acá, escala a una persona.
 *
 * Borrador armado el 29/11/2026 a partir de lo que ya dice EOS en público
 * (/planes, /terminos, /privacidad, /eliminar-cuenta) y de lib/modulos/planes.ts.
 * El dueño lo corrige: cualquier cambio acá es otra versión del agente y no
 * sale hasta que la apruebe (regla 7).
 *
 * Reglas para escribir una entrada:
 *   · Solo lo que EOS hace hoy, con las palabras de las páginas públicas.
 *   · Ningún plan es "ilimitado" ni "sin tope", y no se dan números de tope.
 *   · Nada de asesoría financiera, contable, legal ni impositiva.
 */

export type EntradaKb = { id: string; titulo: string; texto: string };

export const KB: readonly EntradaKb[] = [
  {
    id: "planes",
    titulo: "Los planes y sus precios",
    texto: `EOS tiene un plan Gratis y cuatro planes pagos, en guaraníes por mes (el anual equivale a 10 meses, o sea 2 meses gratis):
- Finanzas Personales: Gs. 50.000 por mes (Gs. 500.000 por año). Para ordenar la plata personal: hablar con EOS todos los días, panel de la plata en cada moneda, lectura automática de los avisos del banco, avisos antes de que no alcance, resumen diario por correo y documentos a pedido (Excel, PDF o Word).
- Emprendedor Inicial: Gs. 70.000 por mes (Gs. 700.000 por año). Para un negocio que lleva una sola persona: ventas, compras y stock hablando o por audio, clientes y quién debe, acceso para el contador, resumen diario y documentos.
- Emprendedor / Empresas: Gs. 100.000 por mes (Gs. 1.000.000 por año). Todo lo de Emprendedor Inicial, más usuarios para el equipo con roles, oportunidades y seguimiento de clientes, y comprobantes de venta (beta).
- Full: Gs. 130.000 por mes (Gs. 1.300.000 por año). Todo lo de Finanzas Personales y todo lo de Emprendedor / Empresas: el negocio y la plata personal, cada uno en su lugar.
- Gratis: sin tarjeta, con un uso por día más acotado.
Los planes se ven y se eligen en https://www.transtech.com.py/planes.
Ningún plan se describe como ilimitado: los planes pagos están pensados para usar EOS todos los días con normalidad.`,
  },
  {
    id: "prueba",
    titulo: "El mes de prueba",
    texto: `Al crear la cuenta se tiene un mes del plan Full gratis, sin tarjeta. Cuando termina, la cuenta pasa sola al plan Gratis: no se cobra nada y no se borra nada. Después se elige el plan que sirva en https://www.transtech.com.py/planes, o se sigue en Gratis.`,
  },
  {
    id: "pagar",
    titulo: "Cómo se paga en la web",
    texto: `En la web se paga por transferencia: se transfiere el monto exacto del pedido a la cuenta que indica la pantalla de pago y se sube el comprobante desde esa misma pantalla. Se aceptan comprobantes de bancos, cooperativas, financieras y billeteras, en imagen o PDF. Tiene que verse la cuenta de destino, el titular, el monto y la fecha.
Los comprobantes se revisan las 24 horas, todos los días, con un sistema automático y con una persona del equipo. El plan se activa apenas se confirma el pago y llega un aviso por correo; la mayoría de las veces son minutos.
Si el comprobante no se puede verificar (no corresponde al pedido o la transferencia no se acreditó), no se activa el plan y llega un correo explicando qué se encontró y cómo seguir: se puede generar un pedido nuevo y subir el comprobante correcto.
EOS nunca pide datos de tarjetas, claves ni códigos por correo, chat ni WhatsApp.`,
  },
  {
    id: "iphone",
    titulo: "Suscripción desde la app de iPhone",
    texto: `Si alguien se suscribe desde la app de EOS para iPhone, el cobro lo hace Apple en su Apple ID, al precio que muestra la App Store. Se renueva sola al final de cada período, salvo que se cancele al menos 24 horas antes. Se cancela o se cambia desde Ajustes → su nombre → Suscripciones en el iPhone. Al cancelar se sigue usando el plan hasta el final del período pagado. El plan queda asociado a la cuenta de EOS y se usa igual en el iPhone y en la web con el mismo usuario. Si cambió de cuenta, se usa «Restaurar compras» en la app.`,
  },
  {
    id: "vencimiento",
    titulo: "Qué pasa cuando vence un plan pago",
    texto: `El día que vence lo pagado sin un pago nuevo, las funciones de ese plan quedan en pausa y la cuenta sigue andando con lo gratuito. No se borra nada de lo cargado. Para retomarlas se renueva desde https://www.transtech.com.py/planes y vuelven apenas se acredita el pago.
Las suscripciones con renovación automática se pueden cancelar cuando se quiera: la cancelación evita el siguiente cobro y se sigue usando el plan hasta que termine el período ya pagado.`,
  },
  {
    id: "whatsapp",
    titulo: "Usar EOS por WhatsApp",
    texto: `EOS también funciona por WhatsApp, como si se le escribiera a una persona: se le cuentan ventas, gastos o lo que haga falta, y responde por ahí. El WhatsApp se conecta desde el Perfil de la cuenta (tocando el nombre, al pie de la barra lateral) y lleva un minuto.`,
  },
  {
    id: "datos",
    titulo: "Descargar los datos y eliminar la cuenta",
    texto: `Desde el Perfil (tocando el nombre, al pie de la barra lateral) se puede tocar «Descargar mis datos» para llevarse un archivo con todo lo que EOS tiene de la cuenta.
Para eliminar la cuenta: en el Perfil, «Eliminar mi cuenta», escribir ELIMINAR MI CUENTA para confirmar y tocar «Eliminar definitivamente». El borrado es inmediato e irreversible: se borran las conversaciones, la información del negocio y de las finanzas, las fotos y documentos subidos y el WhatsApp vinculado. Solo se conservan los registros de facturación que la ley obliga a mantener. Las copias de seguridad cifradas se borran solas a los 14 días.
Quien ya no puede entrar escribe a soporte@transtech.com.py desde el correo con el que se registró, con el asunto «Eliminar mi cuenta».`,
  },
  {
    id: "correos",
    titulo: "Dejar de recibir correos",
    texto: `El resumen diario (briefing) y los avisos importantes se desactivan cada uno con un clic desde la pantalla de Briefing de la aplicación. Los correos de ayuda de los primeros días y los consejos traen al pie un enlace para darse de baja, de un clic.`,
  },
  {
    id: "privacidad",
    titulo: "Privacidad",
    texto: `Lo que se sube o se escribe en EOS sigue siendo de la persona. EOS no vende los datos, no los cede a anunciantes y no los usa para entrenar modelos de inteligencia artificial, propios ni de terceros. Cada usuario solo puede acceder a sus propios datos, y eso se aplica en la base de datos misma. El detalle de los proveedores y los plazos está en https://www.transtech.com.py/privacidad.`,
  },
  {
    id: "limites",
    titulo: "Lo que EOS es y no es",
    texto: `EOS usa inteligencia artificial y puede equivocarse: leer mal un importe o interpretar mal un documento. Los números que muestra son una estimación con la información disponible, no un estado de cuenta: ante una diferencia, vale lo que dice el banco. EOS no da asesoramiento financiero, contable, legal ni impositivo.`,
  },
];

export function kbComoTexto(): string {
  return KB.map((e) => `<entrada id="${e.id}" titulo="${e.titulo}">\n${e.texto}\n</entrada>`).join("\n\n");
}

export const IDS_KB = new Set(KB.map((e) => e.id));
