import type { Metadata, Viewport } from "next";

import Aparecer from "@/components/web/Aparecer";
import Cabecera from "@/components/web/Cabecera";
import { Pie } from "@/components/web/Cierre";
import FormularioPostulacion from "@/components/web/empleo/FormularioPostulacion";
import { ENCABEZADO, FORMULARIO, PAGO, TRABAJO } from "@/components/web/empleo/textos";
import { metadatosDePagina } from "@/lib/seo/metadatos";

import "../web.css";
import "./empleo.css";

export const metadata: Metadata = metadatosDePagina({
  titulo: "Trabaja con nosotros · TransTech EOS",
  descripcion:
    "Vendé software para empresas, 100% remoto y por comisión: 15% de lo que nos llega por cada venta al empezar y 25% desde el mes 4 si llegás a 100 clientes de pago.",
  ruta: "/trabaja-con-nosotros",
});

export const viewport: Viewport = { themeColor: "#f9f9f7", colorScheme: "light" };

/** La propuesta para vendedores y el formulario para postularse. Los textos, en `components/web/empleo/textos.ts`. */
export default function Pagina() {
  return (
    <div className="eos-web" id="arriba">
      <Cabecera enPortada={false} />
      <main>
        <section className="ew-ancho ew-empleo">
          <h1>{ENCABEZADO.titulo}</h1>
          <p>{ENCABEZADO.bajada}</p>
          <div className="ew-acciones">
            <a className="ew-boton" href="#postulate">
              {ENCABEZADO.boton}
            </a>
          </div>
          <small>{ENCABEZADO.nota}</small>
        </section>

        <div className="ew-empleo-pago">
          <section className="ew-ancho ew-bloque" id="cuanto-ganas">
            <header data-revelar>
              <h2>{PAGO.titulo}</h2>
              <p>{PAGO.bajada}</p>
            </header>
            <div>
              <ol className="ew-planes ew-etapas">
                {PAGO.etapas.map((e) => (
                  <li key={e.cuando} data-revelar>
                    <span>
                      <b>{e.cuando}</b>
                      {e.texto}
                    </span>
                    <strong>
                      {e.cuanto} {e.detalle ? <small>{e.detalle}</small> : null}
                    </strong>
                  </li>
                ))}
              </ol>
              <p className="ew-etapas-nota">{PAGO.nota}</p>
            </div>
          </section>
        </div>

        <section className="ew-ancho ew-bloque" id="el-trabajo">
          <header data-revelar>
            <h2>{TRABAJO.titulo}</h2>
          </header>
          <dl className="ew-trabajo">
            {TRABAJO.puntos.map((p) => (
              <div key={p.que} data-revelar>
                <dt>{p.que}</dt>
                <dd>{p.texto}</dd>
              </div>
            ))}
          </dl>
        </section>

        <div className="ew-empleo-postular">
          <section className="ew-ancho ew-bloque" id="postulate">
            <header>
              <h2>{FORMULARIO.titulo}</h2>
              <p>{FORMULARIO.bajada}</p>
            </header>
            <FormularioPostulacion />
          </section>
        </div>
      </main>
      <Pie />
      <Aparecer />
    </div>
  );
}
