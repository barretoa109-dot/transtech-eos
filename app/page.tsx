import type { Metadata, Viewport } from "next";

import Testimonios from "@/components/ventas/Testimonios";
import Aparecer from "@/components/web/Aparecer";
import Automatizacion from "@/components/web/Automatizacion";
import Cabecera from "@/components/web/Cabecera";
import { Cierre, Pie } from "@/components/web/Cierre";
import Comparativa from "@/components/web/Comparativa";
import ComoSeCalcula from "@/components/web/ComoSeCalcula";
import DisponibleHoy from "@/components/web/DisponibleHoy";
import EosPay from "@/components/web/EosPay";
import Planes from "@/components/web/Planes";
import Portada from "@/components/web/Portada";
import { metadatosDePagina } from "@/lib/seo/metadatos";

import "./web.css";

export const metadata: Metadata = metadatosDePagina({
  titulo: "EOS · Sabé cuánta plata tenés libre",
  descripcion:
    "EOS resta lo que ya tiene destino y te deja un solo número: tu Saldo Libre Real. Para vos y para tu negocio, en guaraníes. Hecho en Paraguay por TransTech.",
  ruta: "/",
});

export const viewport: Viewport = { themeColor: "#f9f9f7", colorScheme: "light" };

/** La web pública. Cada sección es un archivo de `components/web/`; los estilos y el movimiento, en `web.css`. */
export default function Pagina() {
  return (
    <div className="eos-web" id="arriba">
      <Cabecera />
      <main>
        <Portada />
        <ComoSeCalcula />
        <DisponibleHoy />
        <Automatizacion />
        <Comparativa />
        <EosPay />
        <Planes />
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
