import type { Viewport } from "next";
import { headers } from "next/headers";

import { esAppNativa } from "./plataforma";

/**
 * El viewport de una pantalla, sin zoom cuando la abre la app nativa.
 *
 * Capacitor apaga el gesto de dos dedos en iOS apenas empieza un zoom
 * (`scrollViewWillBeginZooming` en `WebViewDelegationHandler.swift`), pero no
 * deshace el que ya ocurrió. Así, cualquier zoom que se cuele —tocar un campo
 * con letra de menos de 16px, un doble toque, un pellizco sin querer— deja la
 * pantalla agrandada y sin manera de volver. Con `maximum-scale=1` no se cuela.
 *
 * En el navegador no se toca: ahí el zoom con dos dedos funciona de ida y de
 * vuelta, y hay quien lo necesita para leer.
 */
export async function viewportConZoomFijoEnApp(base: Viewport = {}): Promise<Viewport> {
  const enApp = esAppNativa((await headers()).get("user-agent"));
  return enApp ? { ...base, maximumScale: 1, userScalable: false } : base;
}
