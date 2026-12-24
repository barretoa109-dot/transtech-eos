import type { Metadata, Viewport } from "next";
import { viewportConZoomFijoEnApp } from "@/lib/app-nativa/viewport";
import { metadatosDePagina } from "@/lib/seo/metadatos";

// La página es de cliente y no puede declarar sus metadatos: van acá.
export const metadata: Metadata = metadatosDePagina({
  titulo: "Ingresar · TransTech EOS",
  descripcion:
    "Organizá tus ideas, proyectos, tareas, documentos, objetivos y procesos en un sistema que entiende tu contexto.",
  ruta: "/login",
});

export function generateViewport(): Promise<Viewport> {
  return viewportConZoomFijoEnApp();
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
