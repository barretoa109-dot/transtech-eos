import Link from "next/link";

import SoloEnWeb from "@/components/app-nativa/SoloEnWeb";
import { MENSAJES_GRATIS_POR_DIA, PLANES } from "@/lib/modulos/planes";
import textos from "@/mensajes/es/planes.json";
import { conPuntos } from "./numeros";

/** Los precios salen de `lib/modulos/planes.ts`, igual que en /planes. */
export default function Planes() {
  return (
    <SoloEnWeb>
      <section className="ew-ancho ew-bloque" id="planes">
        <header data-revelar>
          <h2>Planes</h2>
          <p>Tu primer mes es gratis, con todo incluido y sin tarjeta. Después elegís.</p>
        </header>
        <div>
          <ul className="ew-planes">
            <li data-revelar>
              <span>
                <b>Gratis</b>
                {MENSAJES_GRATIS_POR_DIA} mensajes por día con EOS y el panel de tu plata.
              </span>
              <strong>₲ 0</strong>
            </li>
            {PLANES.map((p) => (
              <li key={p.codigo} data-destacado={p.destacado || undefined} data-revelar>
                <span>
                  <b>{textos[p.codigo].nombre}</b>
                  {textos[p.codigo].para}
                  {p.destacado ? <small>Recomendado para negocios</small> : null}
                </span>
                <strong>
                  ₲ {conPuntos(p.precio_mensual_pyg)} <small>por mes</small>
                </strong>
              </li>
            ))}
          </ul>
          <div className="ew-acciones">
            <Link className="ew-boton suave" href="/planes">
              Ver qué incluye cada plan
            </Link>
          </div>
        </div>
      </section>
    </SoloEnWeb>
  );
}
