import SoloEnWeb from "@/components/app-nativa/SoloEnWeb";
import { MENSAJES_GRATIS_POR_DIA } from "@/lib/modulos/planes";

const PREGUNTAS = [
  {
    que: "¿EOS es un banco?",
    texto: "No. Tu plata sigue en tu banco, en tu billetera o en tu bolsillo. EOS te ayuda a saber cuánto podés usar.",
  },
  {
    que: "¿Tengo que conectar mi banco?",
    texto:
      "No, y nunca te pedimos la clave. Anotás con una frase, subís el extracto o le reenviás los correos que te manda tu banco.",
  },
  {
    que: "¿Puedo traer mis productos desde Excel?",
    texto: "Sí. Subís tu planilla y EOS reconoce las columnas. Ves qué entendió antes de que se cargue nada.",
  },
  {
    que: "¿Emite factura electrónica?",
    texto: "Todavía no. Hace el comprobante de venta con su numeración, pero no lo firma ni lo envía a la DNIT.",
  },
  {
    que: "¿Dónde lo uso?",
    texto: "En la app de iPhone, que se baja del App Store, o en el navegador de cualquier teléfono o computadora, con la misma cuenta. También podés vincular tu WhatsApp y anotar desde ahí.",
  },
];

export default function Preguntas() {
  return (
    <section className="ew-ancho ew-bloque" id="preguntas">
      <header data-revelar>
        <h2>Lo que suelen preguntar</h2>
      </header>
      <div className="ew-preguntas">
        {PREGUNTAS.map((p) => (
          <Pregunta key={p.que} {...p} />
        ))}
        <SoloEnWeb>
          <Pregunta
            que="¿Qué pasa cuando termina el mes gratis?"
            texto={`Seguís en el plan Gratis, con ${MENSAJES_GRATIS_POR_DIA} mensajes por día y el panel de tu plata. No se te cobra nada, porque no pedimos tarjeta. Si querés más, elegís un plan.`}
          />
        </SoloEnWeb>
      </div>
    </section>
  );
}

function Pregunta({ que, texto }: { que: string; texto: string }) {
  return (
    <details>
      <summary>{que}</summary>
      <p>{texto}</p>
    </details>
  );
}
