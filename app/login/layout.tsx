import type { Metadata, Viewport } from "next";
import { ProveedorPublico } from "@/app/eos/components/regional/ProveedorRegional";
import { viewportConZoomFijoEnApp } from "@/lib/app-nativa/viewport";
import { metadatosDePagina } from "@/lib/seo/metadatos";
import entrada from "@/mensajes/es/entrada.json";

// La página es de cliente y no puede declarar sus metadatos: van acá.
export const metadata: Metadata = metadatosDePagina({
  titulo: "Ingresar · TransTech EOS",
  descripcion:
    "Organizá tus ideas, proyectos, tareas, documentos, objetivos y procesos en un sistema que entiende tu contexto.",
  ruta: "/login",
});

const TEXTOS = { entrada };

export function generateViewport(): Promise<Viewport> {
  return viewportConZoomFijoEnApp();
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return <ProveedorPublico textos={TEXTOS}>{children}</ProveedorPublico>;
}
