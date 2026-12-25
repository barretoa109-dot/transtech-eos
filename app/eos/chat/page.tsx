import type { Viewport } from "next";
import { cookies } from "next/headers";

import { viewportConZoomFijoEnApp } from "@/lib/app-nativa/viewport";
import { regionalInicial } from "@/lib/regional/servidor";
import { createClient } from "@/lib/supabase/server";

import ProveedorRegional from "../components/regional/ProveedorRegional";
import ChatPage, { type DatosIniciales, type Llegada } from "./ChatPage";

/** La barra del teléfono del mismo color que la app: `--bg` de `app-tokens.css`. */
export function generateViewport(): Promise<Viewport> {
  return viewportConZoomFijoEnApp({
    colorScheme: "light dark",
    themeColor: [
      { media: "(prefers-color-scheme: light)", color: "#F9F9F7" },
      { media: "(prefers-color-scheme: dark)", color: "#0B0D10" },
    ],
  });
}

/*
 * Esta pantalla se arma en el servidor para una sola cosa: saber quién es
 * antes de mandar el HTML.
 *
 * Antes la pantalla era de cliente de punta a punta y arrancaba sin nombre,
 * así que al abrir la app se veía un instante de carga (y antes de eso, un
 * "Usuario" de relleno) hasta que el navegador terminaba dos viajes a
 * Supabase: validar la sesión y leer la fila de `usuarios`.
 *
 * El primero de esos dos viajes ya se hacía igual, del lado del servidor: el
 * middleware (`proxy.ts`) valida la sesión en CADA visita a /eos/chat y manda
 * al login si no hay. Ese dato se tiraba. Acá se aprovecha, se le suma la
 * consulta del perfil, y el saludo sale escrito en el HTML: sin espera y sin
 * parpadeo, también en la primera apertura.
 *
 * Usar cookies() hace que la ruta se genere por pedido en vez de quedar
 * prerenderizada. Es el costo a cambio de eso, y en los hechos ya se
 * comportaba así por el middleware.
 */
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { vista, parte } = await searchParams;
  const llegada: Llegada = {
    vista: typeof vista === "string" ? vista : null,
    parte: typeof parte === "string" ? parte : null,
    espacio: (await cookies()).get("eos-espacio")?.value === "negocio" ? "negocio" : "personal",
  };

  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  /*
   * Sin sesión no se redirige desde acá: de eso se encarga el middleware, y
   * el cliente tiene su propia red de contención. Se entrega en null y la
   * pantalla se resuelve sola, como antes de este cambio.
   */
  if (!user) {
    return (
      <ProveedorRegional inicial={await regionalInicial(supabase, null)}>
        <ChatPage inicial={null} llegada={llegada} />
      </ProveedorRegional>
    );
  }

  const [{ data: usuario }, regional] = await Promise.all([
    supabase.from("usuarios").select("nombre, plan, email").eq("id", user.id).maybeSingle(),
    regionalInicial(supabase, user.id),
  ]);

  // El mismo orden de preferencia que usa `iniciarEOS` en el cliente.
  const inicial: DatosIniciales = {
    usuarioId: user.id,
    nombre: usuario?.nombre ?? user.user_metadata?.nombre ?? user.email?.split("@")[0] ?? "Usuario",
    plan: usuario?.plan ?? "free",
    email: usuario?.email ?? user.email ?? "",
    rubro: typeof user.user_metadata?.rubro === "string" ? user.user_metadata.rubro : null,
  };

  return (
    <ProveedorRegional inicial={regional}>
      <ChatPage inicial={inicial} llegada={llegada} />
    </ProveedorRegional>
  );
}
