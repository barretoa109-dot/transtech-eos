import Link from "next/link";

import SoloEnWeb from "@/components/app-nativa/SoloEnWeb";
import { ENLACE_APP_STORE } from "@/lib/seo/app-store";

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
        <SoloEnWeb>
          <small>
            ¿Tenés iPhone? <a href={ENLACE_APP_STORE}>Descargá EOS en el App Store</a>
          </small>
        </SoloEnWeb>
      </div>
      <SimuladorSaldo />
    </section>
  );
}
