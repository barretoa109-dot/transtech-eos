/**
 * Los textos de las pantallas nuevas, sacados de `mensajes/es/`.
 *
 * Los archivos usan el formato que lee `next-intl` (`{nombre}` y
 * `{n, plural, one {…} other {…}}`). Cuando esté la base de idiomas, se cambia
 * esta función por la suya y ni los archivos ni las pantallas se tocan.
 */
type Mensajes = { [clave: string]: string | Mensajes };

export function crearTextos(mensajes: Mensajes) {
  return (clave: string, datos: Record<string, string | number> = {}): string => {
    const texto = clave.split(".").reduce<string | Mensajes | undefined>((m, k) => (typeof m === "object" ? m[k] : undefined), mensajes);
    if (typeof texto !== "string") throw new Error(`Falta el texto "${clave}".`);

    return texto
      .replace(/\{(\w+), plural, one \{([^}]*)\} other \{([^}]*)\}\}/g, (_, dato: string, uno: string, otros: string) =>
        (datos[dato] === 1 ? uno : otros).replace("#", String(datos[dato])),
      )
      .replace(/\{(\w+)\}/g, (entero, dato: string) => String(datos[dato] ?? entero));
  };
}
