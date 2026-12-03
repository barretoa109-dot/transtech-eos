"use client";

/**
 * La compra dentro de la app de iPhone, con RevenueCat.
 *
 * ============================================================
 * CUÁNDO EXISTE
 * ============================================================
 *
 * Solo cuando se cumplen las tres cosas:
 *   1. es la app de iOS (no la web, no Android: Google Play todavía no vende);
 *   2. la app instalada trae el plugin nativo `Purchases`. La web se despliega
 *      antes que la app nueva, y una app vieja sin el plugin no puede comprar:
 *      ahí la pantalla no aparece y todo sigue como antes;
 *   3. está la clave pública de iOS (`NEXT_PUBLIC_REVENUECAT_IOS_KEY`). Es la
 *      clave del SDK (`appl_…`), pensada para ir en el cliente. La secreta
 *      vive solo en el servidor.
 *
 * ============================================================
 * QUIÉN DECIDE EL ACCESO
 * ============================================================
 *
 * Nadie de acá. Una compra exitosa no prende nada en el teléfono: Apple le
 * avisa a RevenueCat, RevenueCat al webhook, y el webhook a la base. La
 * pantalla espera a que la base lo diga (`/api/suscripciones/estado`).
 *
 * Para sumar Google Play: agregar su clave (`goog_…`) y aceptar "android" en
 * `plataformaDeCompra()`. El webhook, la tabla y los ids ya lo contemplan.
 */

import { useSyncExternalStore } from "react";
import { Capacitor } from "@capacitor/core";

import { estaEnAppNativa, navegadorDelSistema } from "./cliente";
import { conTope, crearConexion } from "./conexion-compras";

function claveDeIos(): string {
  return (process.env.NEXT_PUBLIC_REVENUECAT_IOS_KEY ?? "").trim();
}

export function plataformaDeCompra(): "ios" | null {
  if (typeof window === "undefined" || !estaEnAppNativa()) return null;
  try {
    if (Capacitor.getPlatform() !== "ios") return null;
    if (!Capacitor.isPluginAvailable("Purchases")) return null;
  } catch {
    return null;
  }
  return claveDeIos() ? "ios" : null;
}

export function puedeComprarEnLaTienda(): boolean {
  return plataformaDeCompra() !== null;
}

const sinSuscripcion = () => () => {};

/** Lo mismo como hook: `false` en el servidor y en el primer render, como `useEsAppNativa`. */
export function usePuedeComprarEnLaTienda(): boolean {
  return useSyncExternalStore(sinSuscripcion, puedeComprarEnLaTienda, () => false);
}

// Ojo: `Purchases` no puede salir de una promesa (ver conexion-compras.ts).
const conexion = crearConexion(() => import("@revenuecat/purchases-capacitor"), claveDeIos);

/**
 * Identifica a la persona en RevenueCat con su id de Supabase. Es lo que hace
 * que el webhook sepa de quién es la compra, y que una cuenta tenga lo mismo
 * en el iPhone y en la web.
 */
export async function iniciarCompras(usuarioId: string): Promise<void> {
  if (!puedeComprarEnLaTienda() || !usuarioId) return;
  await conexion.conectar(usuarioId);
}

/** Al cerrar sesión: la próxima persona que entre en este teléfono no hereda las compras. */
export async function cerrarCompras(): Promise<void> {
  await conexion.desconectar();
}

export type OpcionDeCompra = {
  productId: string;
  /** El precio como lo muestra Apple, en la moneda de la tienda del cliente. */
  precio: string;
  /** El paquete de RevenueCat, para comprarlo tal cual. */
  paquete: unknown;
};

export async function opcionesDeCompra(): Promise<OpcionDeCompra[]> {
  const m = await conexion.lista();
  const ofertas = await conTope(m.Purchases.getOfferings(), 20_000, "Planes de la App Store");
  const paquetes = ofertas.current?.availablePackages ?? [];
  return paquetes.map((p) => ({ productId: p.product.identifier, precio: p.product.priceString, paquete: p }));
}

/** Lo último que dijo RevenueCat, para poder ver en el teléfono en qué paso quedó una compra. */
const registro: string[] = [];
let registrando = false;

function anotarRegistro(m: Awaited<ReturnType<typeof conexion.lista>>) {
  if (registrando) return;
  registrando = true;
  const anotar = (nivel: unknown, mensaje?: string) => {
    // En iOS el puente entrega un solo objeto; el tipo promete dos argumentos.
    const texto = mensaje ?? (nivel as { message?: string } | null)?.message;
    if (!texto) return;
    registro.push(`${new Date().toTimeString().slice(0, 8)} ${String(texto).slice(0, 220)}`);
    if (registro.length > 12) registro.shift();
  };
  // Sin await: si el registro falla, la compra sigue igual.
  try {
    m.Purchases.setLogLevel({ level: m.LOG_LEVEL.DEBUG }).catch(() => {});
    Promise.resolve(m.Purchases.setLogHandler(anotar)).catch(() => {});
  } catch {
    // Sin registro se compra igual.
  }
}

export function registroDeCompra(): string {
  return registro.join("\n") ||"Sin mensajes de RevenueCat.";
}

export type ResultadoCompra = { ok: true } | { ok: false; cancelada: boolean; mensaje: string };

/** La persona confirma con Face ID en la hoja de Apple. Si la cierra, no pasa nada. */
export async function comprar(opcion: OpcionDeCompra): Promise<ResultadoCompra> {
  try {
    const m = await conexion.lista();
    anotarRegistro(m);
    await m.Purchases.purchasePackage({ aPackage: opcion.paquete as never });
    return { ok: true };
  } catch (error) {
    const e = error as { userCancelled?: boolean | null; code?: string; message?: string };
    const cancelada = e?.userCancelled === true || e?.code === "1" || /cancel/i.test(String(e?.code ?? ""));
    return { ok: false, cancelada, mensaje: e?.message ?? "No se pudo completar la compra." };
  }
}

/** «Restaurar compras»: vuelve a asociar las compras del Apple ID a esta cuenta. */
export async function restaurarCompras(): Promise<{ ok: boolean; mensaje?: string }> {
  try {
    const m = await conexion.lista();
    await m.Purchases.restorePurchases();
    return { ok: true };
  } catch (error) {
    return { ok: false, mensaje: (error as { message?: string })?.message };
  }
}

/** Página de suscripciones de Apple: ahí se cancela o se cambia de plan. */
const SUSCRIPCIONES_DE_APPLE = "https://apps.apple.com/account/subscriptions";

export async function administrarSuscripcion(): Promise<void> {
  let url = SUSCRIPCIONES_DE_APPLE;
  try {
    const m = await conexion.lista(5_000);
    const { customerInfo } = await conTope(m.Purchases.getCustomerInfo(), 5_000, "Datos de la suscripción");
    if (customerInfo.managementURL) url = customerInfo.managementURL;
  } catch {
    // Con la de Apple alcanza.
  }
  try {
    await navegadorDelSistema().open({ url });
  } catch {
    window.location.assign(url);
  }
}
