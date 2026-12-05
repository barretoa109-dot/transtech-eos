/*
 * Confirmación de correo y errores del callback.
 *
 * El enlace de confirmación que arma Supabase por defecto (`?code=`, PKCE)
 * solo se puede canjear en el mismo navegador donde la persona se registró:
 * ahí quedó la cookie con el verificador. Con un correo eso casi nunca se da:
 * te registrás en la computadora y tocás el enlace en el celular, o el
 * cliente de correo lo abre en su navegador interno. Resultado:
 * `AuthPKCECodeVerifierMissingError` y la persona afuera.
 *
 * `token_hash` no depende de nada guardado en el navegador, así que sirve
 * desde cualquier dispositivo. Lo usa `/auth/confirmar`, siempre que la
 * plantilla "Confirm signup" de Supabase arme el enlace así:
 *
 *   {{ .SiteURL }}/auth/confirmar?token_hash={{ .TokenHash }}&type=email&next=/eos/onboarding
 */

/** Los tipos de enlace de correo que `/auth/confirmar` acepta canjear. */
export const TIPOS_CONFIRMACION = ["email", "signup"] as const;

export type TipoConfirmacion = (typeof TIPOS_CONFIRMACION)[number];

export function tipoConfirmacion(raw: string | null): TipoConfirmacion | null {
  return (TIPOS_CONFIRMACION as readonly string[]).includes(raw ?? "")
    ? (raw as TipoConfirmacion)
    : null;
}

/** Un `token_hash` de Supabase: hexadecimal, sin nada raro que reenviar. */
export function tokenHashValido(raw: string | null): raw is string {
  return typeof raw === "string" && /^[A-Za-z0-9_-]{16,256}$/.test(raw);
}

/** El código de `?error=` con el que `/auth/callback` vuelve al login. */
export type ErrorDeCallback =
  | "registro_otro_navegador"
  | "otro_navegador"
  | "sesion_no_valida";

/**
 * Traduce el error de `exchangeCodeForSession` al aviso que tiene que ver la
 * persona.
 *
 * Que falte el verificador no es "el enlace venció": es "lo abriste en otro
 * navegador". Y si era una confirmación de registro (la única que va a
 * onboarding desde el correo), Supabase ya confirmó el correo antes de
 * redirigir: la cuenta está activa y alcanza con iniciar sesión.
 */
export function errorDeCallback(
  error: { name?: string; code?: string } | null | undefined,
  destino: string,
): ErrorDeCallback {
  const faltaVerificador =
    error?.code === "pkce_code_verifier_not_found" ||
    error?.name === "AuthPKCECodeVerifierMissingError";

  if (!faltaVerificador) return "sesion_no_valida";

  return destino.startsWith("/eos/onboarding") ? "registro_otro_navegador" : "otro_navegador";
}
