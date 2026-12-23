"use client";

import { createContext, useContext } from "react";

import type { Destino } from "../espacios";

export type TipoCaptura = "venta" | "compra";

/** Lo que cualquier pantalla le puede pedir a la app. */
export type Shell = {
  irA: (destino: Destino, parte?: string) => void;
  /** Manda la frase al chat y abre el chat. */
  preguntar: (texto: string) => void;
  /** Abre el chat con el tema ya escrito en la caja, sin mandar nada. */
  preguntarSobre: (tema: string) => void;
  /** Abre la hoja "¿Qué pasó?". */
  capturar: (tipo?: TipoCaptura) => void;
  sacarFoto: () => void;
  subirArchivo: () => void;
  /** Un aviso corto arriba de la barra. */
  avisar: (texto: string) => void;
  montosOcultos: boolean;
  alternarMontos: () => void;
};

const Contexto = createContext<Shell | null>(null);

export const ProveedorShell = Contexto.Provider;

export function useShell(): Shell {
  const shell = useContext(Contexto);
  if (!shell) throw new Error("useShell se usa adentro de la app.");
  return shell;
}
