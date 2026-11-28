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

type Purchases = typeof import("@revenuecat/purchases-capacitor").Purchases;

let sdk: Promise<Purchases> | null = null;
let configurado = false;
let usuarioActual: string | null = null;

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

function cargar(): Promise<Purchases> {
  // Import dinámico: en la web el paquete ni se descarga.
  sdk ??= import("@revenuecat/purchases-capacitor").then((m) => m.Purchases);
  return sdk;
}

/**
 * Identifica a la persona en RevenueCat con su id de Supabase. Es lo que hace
 * que el webhook sepa de quién es la compra, y que una cuenta tenga lo mismo
 * en el iPhone y en la web.
 */
export async function iniciarCompras(usuarioId: string): Promise<void> {
  if (!puedeComprarEnLaTienda() || !usuarioId) return;
  const Purchases = await cargar();

  if (!configurado) {
    const { isConfigured } = await Purchases.isConfigured();
    if (!isConfigured) await Purchases.configure({ apiKey: claveDeIos(), appUserID: usuarioId });
    configurado = true;
    usuarioActual = usuarioId;
    return;
  }

  if (usuarioActual !== usuarioId) {
    await Purchases.logIn({ appUserID: usuarioId });
    usuarioActual = usuarioId;
  }
}

/** Al cerrar sesión: la próxima persona que entre en este teléfono no hereda las compras. */
export async function cerrarCompras(): Promise<void> {
  if (!configurado || !usuarioActual) return;
  const Purchases = await cargar();
  try {
    await Purchases.logOut();
  } catch {
    // RevenueCat tira si el usuario ya era anónimo: no hay nada que cerrar.
  }
  usuarioActual = null;
}

export type OpcionDeCompra = {
  productId: string;
  /** El precio como lo muestra Apple, en la moneda de la tienda del cliente. */
  precio: string;
  /** El paquete de RevenueCat, para comprarlo tal cual. */
  paquete: unknown;
};

export async function opcionesDeCompra(): Promise<OpcionDeCompra[]> {
  const Purchases = await cargar();
  const ofertas = await Purchases.getOfferings();
  const paquetes = ofertas.current?.availablePackages ?? [];
  return paquetes.map((p) => ({ productId: p.product.identifier, precio: p.product.priceString, paquete: p }));
}

export type ResultadoCompra = { ok: true } | { ok: false; cancelada: boolean; mensaje: string };

/** La persona confirma con Face ID en la hoja de Apple. Si la cierra, no pasa nada. */
export async function comprar(opcion: OpcionDeCompra): Promise<ResultadoCompra> {
  const Purchases = await cargar();
  try {
    await Purchases.purchasePackage({ aPackage: opcion.paquete as never });
    return { ok: true };
  } catch (error) {
    const e = error as { userCancelled?: boolean | null; code?: string; message?: string };
    const cancelada = e?.userCancelled === true || e?.code === "1" || /cancel/i.test(String(e?.code ?? ""));
    return { ok: false, cancelada, mensaje: e?.message ?? "No se pudo completar la compra." };
  }
}

/** «Restaurar compras»: vuelve a asociar las compras del Apple ID a esta cuenta. */
export async function restaurarCompras(): Promise<{ ok: boolean; mensaje?: string }> {
  const Purchases = await cargar();
  try {
    await Purchases.restorePurchases();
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
    const Purchases = await cargar();
    const { customerInfo } = await Purchases.getCustomerInfo();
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
