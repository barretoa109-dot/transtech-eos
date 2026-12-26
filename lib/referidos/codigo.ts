/** El código que el enlace de un vendedor deja en el navegador hasta que haya sesión. */
export const COOKIE_CODIGO = "eos_codigo_referido";
export const DIAS_CODIGO = 30;

/** El código de la URL, o null si no puede ser uno. Si existe o no lo dice la base. */
export function codigoDeEnlace(texto: string | undefined): string | null {
  const limpio = String(texto ?? "").toLowerCase().replace(/^eos[-_]?/, "");
  return /^[a-z0-9]{3,30}$/.test(limpio) ? limpio : null;
}
