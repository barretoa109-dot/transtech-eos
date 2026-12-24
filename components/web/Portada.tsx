import Link from "next/link";

import SimuladorSaldo from "./SimuladorSaldo";

export default function Portada() {
  return (
    <section className="ew-ancho ew-portada">
      <div>
        <h1>Sabé cuánta plata tenés libre.</h1>
        <p>EOS resta lo que ya tiene destino y te deja un solo número. Para vos y para tu negocio, en guaraníes.</p>
        <div className="ew-acciones">
          <Link className="ew-boton" href="/login">
            Usar EOS gratis
          </Link>
          <a className="ew-boton suave" href="#hoy">
            Ver qué hace
          </a>
        </div>
        <small>Tu primer mes es gratis y no pedimos tarjeta.</small>
      </div>
      <SimuladorSaldo />
    </section>
  );
}
