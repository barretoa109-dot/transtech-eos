import { ProveedorPublico } from "@/app/eos/components/regional/ProveedorRegional";
import common from "@/mensajes/es/common.json";
import pago from "@/mensajes/es/pago.json";
import planes from "@/mensajes/es/planes.json";

const TEXTOS = { common, planes, pago };

export default function Layout({ children }: { children: React.ReactNode }) {
  return <ProveedorPublico textos={TEXTOS}>{children}</ProveedorPublico>;
}
