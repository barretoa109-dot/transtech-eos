/**
 * El banco de temas de Contenido. Borrador del 29/11/2026, armado con el
 * enfoque que pidió el dueño: EOS no es "anotar", es mejorar la salud
 * financiera de personas y negocios. El dueño lo corrige; cada cambio es otra
 * versión y necesita aprobación (regla 7).
 *
 * Cada semana se toma el siguiente tema de la lista (vuelve a empezar al
 * terminar). Cada tema dice qué hace EOS al respecto HOY: el contenido no
 * puede prometer nada que no esté acá.
 */

export type Tema = { id: string; titulo: string; para: "negocio" | "persona" | "ambos"; idea: string; loQueHaceEos: string };

export const TEMAS: readonly Tema[] = [
  {
    id: "cobrar",
    titulo: "Cobrar lo que te deben",
    para: "negocio",
    idea: "La plata que te deben también es tuya, pero si no la cobrás no te sirve. Saber quién te debe y desde cuándo es el primer paso.",
    loQueHaceEos: "Le preguntás «¿quién me debe?» y te da la lista, de lo más atrasado a lo más nuevo, con el mensaje de cobro ya escrito.",
  },
  {
    id: "vender-a-perdida",
    titulo: "No vender a pérdida sin darte cuenta",
    para: "negocio",
    idea: "Cuando sube lo que te cuesta un producto y no cambiás el precio, podés estar perdiendo en cada venta.",
    loQueHaceEos: "Con tus compras y ventas cargadas, EOS te avisa si un producto se está vendiendo por debajo de lo que te cuesta.",
  },
  {
    id: "plata-personal",
    titulo: "Saber en qué se te va la plata",
    para: "persona",
    idea: "Ordenar la plata personal empieza por ver con claridad a dónde va cada mes, sin planillas.",
    loQueHaceEos: "Le contás tus gastos como se los contarías a alguien y EOS te muestra en qué se te fue la plata del mes.",
  },
  {
    id: "separar",
    titulo: "Separar la plata del negocio de la tuya",
    para: "ambos",
    idea: "Mezclar la caja del negocio con la plata de la casa hace que no sepas cuánto gana de verdad tu negocio.",
    loQueHaceEos: "EOS lleva el negocio y la plata personal cada uno en su lugar, aunque le hables a los dos por el mismo chat.",
  },
  {
    id: "anticipar",
    titulo: "Enterarte antes de que no te alcance",
    para: "persona",
    idea: "Los problemas de plata casi nunca llegan de golpe: se ven venir si alguien mira los números a tiempo.",
    loQueHaceEos: "Con tus gastos fijos, tarjetas y deudas cargadas, EOS te avisa antes de que no te alcance.",
  },
  {
    id: "tarjetas-deudas",
    titulo: "Tener tus tarjetas y deudas a la vista",
    para: "persona",
    idea: "Las cuotas y las tarjetas se acumulan sin que te des cuenta. Verlas juntas cambia cómo decidís.",
    loQueHaceEos: "EOS suma lo que comprás con cada tarjeta y lleva tus deudas, así sabés lo que tenés comprometido.",
  },
  {
    id: "una-cosa-hoy",
    titulo: "Una sola cosa para hacer hoy",
    para: "negocio",
    idea: "Con poco tiempo, lo que más sirve no es un tablero lleno de números: es saber qué hacer primero.",
    loQueHaceEos: "El resumen de EOS te dice cómo te fue y una sola cosa concreta para hacer hoy.",
  },
  {
    id: "hablar-no-planillas",
    titulo: "Llevar tus números hablando, sin planillas",
    para: "ambos",
    idea: "Mucha gente deja de controlar su plata porque llenar planillas cansa. Contarlo como a una persona es más fácil de sostener.",
    loQueHaceEos: "Le escribís o le mandás un audio a EOS, por la app o por WhatsApp, y él lo anota y lo ordena.",
  },
];

/** El tema de una semana: rota por el número de semana. */
export function temaDeLaSemana(lunes: string): Tema {
  const semanas = Math.floor(Date.parse(`${lunes}T00:00:00Z`) / (7 * 86_400_000));
  return TEMAS[((semanas % TEMAS.length) + TEMAS.length) % TEMAS.length];
}
