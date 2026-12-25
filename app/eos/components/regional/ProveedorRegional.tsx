"use client";

import { createContext, use, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { IntlProvider } from "use-intl";

import { cargarTextos } from "@/lib/regional/cargar";
import { crearFormato, type Formato } from "@/lib/regional/formato";
import { ARCHIVOS_BASE, idiomaEfectivo, type Archivo, type Idioma } from "@/lib/regional/idiomas";
import type { CambioRegional, PreferenciasGuardadas, PreferenciasRegionales } from "@/lib/regional/preferencias";
import type { RegionalInicial } from "@/lib/regional/servidor";
import { sinTexto, type Textos } from "@/lib/regional/textos";

/**
 * Idioma, textos y formato para todo lo que esté adentro.
 *
 * En una pantalla: `useTranslations("ajustes")` (de `use-intl`) para los textos
 * y `useFormato()` para plata, números y fechas. El uso completo está en
 * `docs/idiomas.md`.
 */

/** Los `codigo` que devuelve la API, y `no_disponible` si no hubo respuesta. */
export type ResultadoDeCambio = { ok: true } | { ok: false; codigo: string };

type Regional = {
  /** El que se está viendo. Lo elegido, que puede ser "como el dispositivo", está en `preferencias`. */
  idioma: Idioma;
  preferencias: PreferenciasRegionales;
  cambiar: (cambio: CambioRegional) => Promise<ResultadoDeCambio>;
  /** Los de `ARCHIVOS_BASE`, para que `TextosDe` los siga ofreciendo adentro. */
  textos: Partial<Textos>;
};

const Contexto = createContext<Regional | null>(null);

// Sin proveedor alrededor, plata y fechas salen como siempre.
const ContextoFormato = createContext<Formato>(crearFormato("es-PY"));

const RUTA = "/api/cuenta/preferencias";
const alFallarUnTexto = (error: unknown) => console.error("Textos:", error);

function recordarEnElDispositivo(idioma: Idioma | null) {
  try {
    document.cookie = `eos-idioma=${idioma ?? ""}; path=/; max-age=${idioma ? 31536000 : 0}; samesite=lax`;
  } catch {
    // Sin cookies solo se pierde el respaldo: lo que manda está en la cuenta.
  }
}

export default function ProveedorRegional({ inicial, children }: { inicial: RegionalInicial; children: ReactNode }) {
  const [estado, setEstado] = useState(inicial);
  const { idioma, preferencias, version, textos } = estado;

  useEffect(() => {
    document.documentElement.lang = idioma;
    recordarEnElDispositivo(preferencias.idioma);
  }, [idioma, preferencias.idioma]);

  const cambiar = useCallback(
    async (cambio: CambioRegional): Promise<ResultadoDeCambio> => {
      try {
        const respuesta = await fetch(RUTA, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ version, ...cambio }),
        });
        const cuerpo = (await respuesta.json()) as PreferenciasGuardadas & { codigo?: string };

        // Con 409 también viene lo guardado: se muestra eso y no lo que se quiso poner.
        if (respuesta.ok || respuesta.status === 409) {
          const nuevo = idiomaEfectivo(cuerpo.preferencias.idioma, navigator.languages.join(","));
          const susTextos = await cargarTextos(nuevo, ARCHIVOS_BASE);
          setEstado({
            preferencias: cuerpo.preferencias,
            version: cuerpo.version,
            idioma: nuevo,
            textos: susTextos,
          });
        }
        return respuesta.ok ? { ok: true } : { ok: false, codigo: cuerpo.codigo ?? "no_disponible" };
      } catch {
        return { ok: false, codigo: "no_disponible" };
      }
    },
    [version],
  );

  const regional = useMemo(() => ({ idioma, preferencias, cambiar, textos }), [idioma, preferencias, cambiar, textos]);
  const formato = useMemo(() => crearFormato(preferencias.formato, idioma), [preferencias.formato, idioma]);

  return (
    <Contexto.Provider value={regional}>
      <ContextoFormato.Provider value={formato}>
        <Mensajes idioma={idioma} zona={preferencias.zona_horaria} textos={textos}>
          {children}
        </Mensajes>
      </ContextoFormato.Provider>
    </Contexto.Provider>
  );
}

function Mensajes({
  idioma,
  zona,
  textos,
  children,
}: {
  idioma: Idioma;
  zona: string;
  textos: Partial<Textos>;
  children: ReactNode;
}) {
  return (
    <IntlProvider
      locale={idioma}
      timeZone={zona}
      messages={textos as Textos}
      getMessageFallback={sinTexto}
      onError={alFallarUnTexto}
    >
      {children}
    </IntlProvider>
  );
}

const pedidos = new Map<string, Promise<Partial<Textos>>>();

function pedir(idioma: Idioma, archivo: Archivo): Promise<Partial<Textos>> {
  const clave = `${idioma}/${archivo}`;
  let pedido = pedidos.get(clave);
  if (!pedido) {
    pedido = cargarTextos(idioma, [archivo]);
    // Sin conexión falla: que el próximo intento vuelva a pedirlo.
    pedido.catch(() => pedidos.delete(clave));
    pedidos.set(clave, pedido);
  }
  return pedido;
}

/**
 * Los textos de una sección, que se bajan recién al abrirla. Adentro valen
 * los de siempre y ese archivo. Va dentro de un `<Suspense>`, que decide qué se ve
 * mientras tanto.
 */
export function TextosDe({ archivo, children }: { archivo: Archivo; children: ReactNode }) {
  const { idioma, preferencias, textos } = useRegional();
  const propios = use(pedir(idioma, archivo));
  const todos = useMemo(() => ({ ...textos, ...propios }), [textos, propios]);
  return (
    <Mensajes idioma={idioma} zona={preferencias.zona_horaria} textos={todos}>
      {children}
    </Mensajes>
  );
}

export function useRegional(): Regional {
  const regional = useContext(Contexto);
  if (!regional) throw new Error("useRegional va dentro de ProveedorRegional.");
  return regional;
}

/** Plata, números y fechas en el formato de la persona. */
export function useFormato(): Formato {
  return useContext(ContextoFormato);
}
