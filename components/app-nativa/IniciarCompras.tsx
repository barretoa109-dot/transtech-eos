"use client";

import { useEffect } from "react";

import { cerrarCompras, iniciarCompras, puedeComprarEnLaTienda } from "@/lib/app-nativa/compras";
import { supabase } from "@/lib/supabase";

/**
 * Conecta la sesión de EOS con RevenueCat dentro de la app de iPhone: al
 * iniciar sesión, RevenueCat queda con el `user_id` de Supabase (así el
 * webhook sabe de quién es cada compra); al cerrarla, se desconecta.
 *
 * En la web, en Android y en una app vieja sin el plugin no hace nada.
 */
export default function IniciarCompras() {
  useEffect(() => {
    if (!puedeComprarEnLaTienda()) return;

    const registrar = (usuarioId: string | null | undefined) => {
      const tarea = usuarioId ? iniciarCompras(usuarioId) : cerrarCompras();
      tarea.catch((error) => console.warn("[compras] RevenueCat:", error));
    };

    supabase.auth
      .getSession()
      .then(({ data }) => registrar(data.session?.user.id))
      .catch(() => {});

    const { data } = supabase.auth.onAuthStateChange((evento, sesion) => {
      if (evento === "SIGNED_IN" || evento === "INITIAL_SESSION" || evento === "USER_UPDATED") registrar(sesion?.user.id);
      if (evento === "SIGNED_OUT") registrar(null);
    });

    return () => data.subscription.unsubscribe();
  }, []);

  return null;
}
