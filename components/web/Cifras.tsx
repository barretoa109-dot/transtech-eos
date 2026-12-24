import { MONEDAS } from "@/lib/finanzas/monedas";
import { CATALOGO } from "@/lib/kpi/registro";

import Monto from "./Monto";

const nombres = Object.values(MONEDAS).map((m) => m.nombre.toLowerCase());

/* Datos de lo que EOS hace, no de cuánta gente lo usa. Los dos primeros salen del código. */
const CIFRAS = [
  { valor: CATALOGO.length, titulo: "indicadores de tu negocio", texto: "Margen, días de cobro, stock parado y más, calculados con lo que ya anotaste." },
  { valor: nombres.length, titulo: "monedas", texto: `${new Intl.ListFormat("es").format(nombres).replace(/^./, (l) => l.toUpperCase())}. Cada una con su total, sin mezclarlas.` },
  { valor: 90, titulo: "días de caja por delante", texto: "Con los cobros, los pagos y los gastos fijos que ya tenés pactados." },
  { valor: 7, titulo: "permisos distintos", texto: "Para que cada persona de tu equipo vea y toque solo lo que le corresponde." },
];

export default function Cifras() {
  return (
    <section className="ew-cifras" id="en-numeros">
      <div className="ew-ancho">
        <h2 data-revelar>Hecho para llevar las cuentas de verdad</h2>
        <dl>
          {CIFRAS.map((c) => (
            <div key={c.titulo} data-revelar>
              <dt>
                <b>
                  <Monto valor={c.valor} alVer />
                </b>{" "}
                {c.titulo}
              </dt>
              <dd>{c.texto}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
