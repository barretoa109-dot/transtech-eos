/**
 * Cómo se ve la barra de estado de la app nativa según el tema de la pantalla.
 * Pura y probada, como `./plataforma`: el componente solo la aplica.
 *
 * Los valores son los de `@capacitor/status-bar`, y nombran el FONDO, no el
 * texto: `DARK` es texto claro (para fondos oscuros) y `LIGHT` es texto oscuro
 * (para fondos claros).
 */

export type EstiloDeBarra = "DARK" | "LIGHT";

export type BarraDeEstado = {
  estilo: EstiloDeBarra;
  /** Color de fondo de la barra en Android. iOS ignora este valor. */
  fondo: string;
};

/** Los `--bg` de `app/eos-design/app-tokens.css` para cada tema. */
const CLARO: BarraDeEstado = { estilo: "LIGHT", fondo: "#F9F9F7" };
const OSCURO: BarraDeEstado = { estilo: "DARK", fondo: "#0B0D10" };

export function barraPara(oscuro: boolean): BarraDeEstado {
  return oscuro ? OSCURO : CLARO;
}

/**
 * ¿La pantalla se ve oscura? Manda el tema que declara la página
 * (`data-eos-theme`), que puede ser distinto al del teléfono; si no declara
 * ninguno, el del teléfono.
 */
export function pantallaOscura(temaDeLaPagina: string | null, sistemaOscuro: boolean): boolean {
  if (temaDeLaPagina === "dark") return true;
  if (temaDeLaPagina === "light") return false;
  return sistemaOscuro;
}
