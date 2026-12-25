import type { Metadata } from "next";
import { ProveedorPublico } from "@/app/eos/components/regional/ProveedorRegional";
import { ID_APP_STORE } from "@/lib/seo/app-store";
import { metadatosDePagina } from "@/lib/seo/metadatos";
import common from "@/mensajes/es/common.json";
import pago from "@/mensajes/es/pago.json";
import planes from "@/mensajes/es/planes.json";

// La página es de cliente y no puede declarar sus metadatos: van acá.
export const metadata: Metadata = {
  ...metadatosDePagina({
    titulo: "Planes y precios · TransTech EOS",
    descripcion:
      "Gratis para probar, Finanzas Personales por Gs. 50.000, Emprendedor / Empresas por Gs. 100.000 y Full por Gs. 130.000 al mes.",
    ruta: "/planes",
  }),
  itunes: { appId: ID_APP_STORE },
};

const TEXTOS = { common, planes, pago };

export default function Layout({ children }: { children: React.ReactNode }) {
  return <ProveedorPublico textos={TEXTOS}>{children}</ProveedorPublico>;
}
