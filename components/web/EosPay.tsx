import Link from "next/link";

import ContadorEosPay from "./ContadorEosPay";

const PASOS = [
  "Entrás con tu cuenta de EOS y te anotás.",
  "Te damos un enlace para compartir.",
  "Subís 10 puestos por cada persona que se anote con tu enlace y confirme su correo.",
];

/** EOS Pay todavía no existe: lo único que se ofrece es la lista de espera, que sí funciona. */
export default function EosPay() {
  return (
    <section className="ew-pronto" id="proximamente">
      <div className="ew-ancho ew-bloque">
        <header data-revelar>
          <span className="ew-cuando">Próximamente</span>
          <h2>EOS Pay</h2>
          <p>Pagar lo que vence sin salir de EOS, y que quede anotado solo.</p>
          <p>Todavía no se puede usar. Hoy EOS no guarda ni mueve tu plata.</p>
        </header>
        <div>
          <h3>La lista de espera</h3>
          <ol className="ew-pasos">
            {PASOS.map((p) => (
              <li key={p} data-revelar>
                {p}
              </li>
            ))}
          </ol>
          <div className="ew-acciones">
            <Link className="ew-boton" href={`/login?next=${encodeURIComponent("/eos/chat?vista=eos-pay")}`}>
              Sumarme a la lista de EOS Pay
            </Link>
            <ContadorEosPay />
          </div>
        </div>
      </div>
    </section>
  );
}
