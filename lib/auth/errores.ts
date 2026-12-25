/** Por qué Supabase no dejó entrar, registrarse o cambiar la contraseña, como clave de `entrada.errores`. */

const POR_CODIGO = {
  invalid_credentials: "credenciales",
  email_not_confirmed: "sin_confirmar",
  over_request_rate_limit: "muchos_intentos",
  over_email_send_rate_limit: "muchos_intentos",
  email_address_invalid: "correo_no_valido",
  weak_password: "contrasena_debil",
  same_password: "misma_contrasena",
  otp_expired: "enlace_vencido",
  session_not_found: "enlace_vencido",
} as const;

export type MotivoDeEntrada = (typeof POR_CODIGO)[keyof typeof POR_CODIGO] | "sin_conexion";

/** `null` si el motivo no se conoce: ahí la pantalla dice qué no se pudo, sin el texto técnico en inglés. */
export function motivoDeEntrada(error: unknown): MotivoDeEntrada | null {
  if (typeof error !== "object" || error === null) return null;
  const { code, name, message, status } = error as Record<"code" | "name" | "message" | "status", unknown>;
  if (typeof code === "string" && Object.hasOwn(POR_CODIGO, code)) return POR_CODIGO[code as keyof typeof POR_CODIGO];
  // Sin sesión al cambiar la contraseña: el enlace del correo no la abrió.
  if (name === "AuthSessionMissingError") return "enlace_vencido";
  // Con otro estado es Supabase que falló (por ejemplo, el correo): no es la conexión de la persona.
  if (name === "AuthRetryableFetchError" && status === 0) return "sin_conexion";
  // Las respuestas viejas de Supabase vienen sin código.
  if (/invalid login/i.test(String(message))) return "credenciales";
  if (/email not confirmed/i.test(String(message))) return "sin_confirmar";
  return null;
}
