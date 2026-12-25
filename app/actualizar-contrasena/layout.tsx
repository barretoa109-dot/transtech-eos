import { ProveedorPublico } from "@/app/eos/components/regional/ProveedorRegional";
import entrada from "@/mensajes/es/entrada.json";

const TEXTOS = { entrada };

export default function Layout({ children }: { children: React.ReactNode }) {
  return <ProveedorPublico textos={TEXTOS}>{children}</ProveedorPublico>;
}
