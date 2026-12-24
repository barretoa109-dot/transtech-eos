import type { Viewport } from "next";
import { viewportConZoomFijoEnApp } from "@/lib/app-nativa/viewport";

// La página es de cliente y no puede declarar su viewport: va acá.
export function generateViewport(): Promise<Viewport> {
  return viewportConZoomFijoEnApp();
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
