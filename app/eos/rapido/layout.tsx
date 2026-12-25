import type { Viewport } from "next";

import { viewportConZoomFijoEnApp } from "@/lib/app-nativa/viewport";
import { regionalInicial } from "@/lib/regional/servidor";
import { createClient } from "@/lib/supabase/server";

import ProveedorRegional from "../components/regional/ProveedorRegional";

// La página es de cliente y no puede declarar su viewport: va acá.
export function generateViewport(): Promise<Viewport> {
  return viewportConZoomFijoEnApp();
}

export default async function Layout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  return (
    <ProveedorRegional inicial={await regionalInicial(supabase, data.user?.id ?? null)}>{children}</ProveedorRegional>
  );
}
