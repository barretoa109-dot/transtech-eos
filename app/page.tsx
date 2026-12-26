import type { Metadata, Viewport } from "next";

import Testimonios from "@/components/ventas/Testimonios";
import Aparecer from "@/components/web/Aparecer";
import Automatizacion from "@/components/web/Automatizacion";
import Cabecera from "@/components/web/Cabecera";
import Cifras from "@/components/web/Cifras";
import { Cierre, Pie } from "@/components/web/Cierre";
import Comparativa from "@/components/web/Comparativa";
import ComoSeCalcula from "@/components/web/ComoSeCalcula";
import Cuidado from "@/components/web/Cuidado";
import DisponibleHoy from "@/components/web/DisponibleHoy";
import EosPay from "@/components/web/EosPay";
import Hablale from "@/components/web/Hablale";
import Planes from "@/components/web/Planes";
import Portada from "@/components/web/Portada";
import Preguntas from "@/components/web/Preguntas";
import TipoDeCambio from "@/components/web/TipoDeCambio";
import { ID_APP_STORE } from "@/lib/seo/app-store";
import { comoScript, datosEstructurados } from "@/lib/seo/datos-estructurados";
import { metadatosDePagina } from "@/lib/seo/metadatos";

import "./web.css";

const DESCRIPCION =
  "EOS es la app paraguaya de TransTech para tus gastos y tu negocio. Resta lo que ya tiene destino y te dice cuánta plata tenés libre, en guaraníes.";

export const metadata: Metadata = {
  // El nombre completo va adelante: "EOS" solo también es una cámara y una marca de cosmética.
  ...metadatosDePagina({ titulo: "TransTech EOS · Sabé cuánta plata tenés libre", descripcion: DESCRIPCION, ruta: "/" }),
  // En Safari de iPhone, la barra de Apple que ofrece bajar la app. No sale donde la app no está disponible.
  itunes: { appId: ID_APP_STORE },
};

/** La página se vuelve a armar cada media hora, por el tipo de cambio. */
export const revalidate = 1800;

export const viewport: Viewport = { themeColor: "#f9f9f7", colorScheme: "light" };

/** La web pública. Cada sección es un archivo de `components/web/`; los estilos y el movimiento, en `web.css`. */
export default function Pagina() {
  return (
    <div className="eos-web" id="arriba">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: comoScript(datosEstructurados(DESCRIPCION)) }}
      />
      <Cabecera />
      <main>
        <Portada />
        <TipoDeCambio />
        <ComoSeCalcula />
        <Hablale />
        <DisponibleHoy />
        <Automatizacion />
        <Cifras />
        <Comparativa />
        <Cuidado />
        <EosPay />
        <Planes />
        <Preguntas />
        <div className="ew-ancho">
          <Testimonios />
        </div>
        <Cierre />
      </main>
      <Pie />
      <Aparecer />
    </div>
  );
}
