/**
 * Un aviso que decide la lógica y escribe la pantalla: qué texto de
 * `mensajes/<idioma>/chat.json` (dentro de `avisos`) y con qué datos.
 *
 * Así la regla —cuántos archivos entran, cuánto dura un video— no guarda
 * ningún texto y se prueba por su clave.
 */
export type ClaveDeAviso =
  | "archivos_demasiados"
  | "archivos_video_ocupa"
  | "archivo_incompleto"
  | "archivo_pesado"
  | "archivos_pesados"
  | "archivo_formato"
  | "archivo_ilegible"
  | "video_pesado"
  | "video_no_abre"
  | "video_largo"
  | "video_sin_cuadros"
  | "video_tardo"
  | "video_formato"
  | "envio_no_llego"
  | "envio_tardo"
  | "envio_fallo";

export type Aviso = { clave: ClaveDeAviso; datos?: Record<string, string | number> };

/** Para cortar un trabajo con un aviso para la persona. */
export class ErrorConAviso extends Error {
  readonly aviso: Aviso;

  constructor(clave: ClaveDeAviso, datos?: Aviso["datos"]) {
    super(clave);
    this.name = "ErrorConAviso";
    this.aviso = { clave, datos };
  }
}
