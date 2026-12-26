import { after } from "next/server";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { adminSinTipos } from "@/lib/supabase/sin-tipos";
import { enviarBienvenida } from "@/lib/email/transaccionales";
import { aplicarCodigoRecordado } from "@/lib/referidos/recordado";

/**
 * Lo que pasa apenas una sesión queda abierta desde un enlace (Google, la
 * confirmación del correo): decide a dónde va la persona y, si la cuenta
 * acaba de nacer, le manda la bienvenida.
 *
 * Lo comparten `/auth/callback` (código PKCE) y `/auth/confirmar/verificar`
 * (`token_hash`), para que confirmar el correo por cualquiera de los dos
 * caminos termine exactamente igual.
 */
export async function destinoTrasSesion(
  supabase: SupabaseClient,
  user: User,
  next: string,
): Promise<string> {
  /*
   * ¿Esta cuenta acaba de nacer?
   *
   * Con correo y contraseña ya se sabe de antemano: el formulario manda
   * `next=/eos/onboarding` directamente. Pero "Continuar con Google" es el
   * mismo botón para quien se registra por primera vez y para quien ya
   * tiene cuenta, y acá —recién con el usuario ya resuelto— es el único
   * lugar donde se puede saber cuál de los dos es.
   *
   * La señal es la fila que `handle_new_user()` deja en `eos_onboarding` en
   * el mismo instante en que la cuenta se crea, no una comparación de
   * fechas: `created_at` y `last_sign_in_at` nunca son exactamente iguales,
   * ni siquiera en la primera sesión, porque crear la cuenta y abrir la
   * sesión son dos operaciones separadas.
   *
   * Si la fila no existe —cualquier cuenta de antes de este cambio, o
   * alguien que ya terminó la conversación— se seguía como siempre.
   */
  const { data: onboarding } = await supabase
    .from("eos_onboarding")
    .select("completado_en")
    .eq("usuario_id", user.id)
    .is("completado_en", null)
    .maybeSingle();

  // La fila de onboarding sin completar es la misma señal de "cuenta recién
  // nacida" que decide el destino: si está, es la primera vez que esta
  // cuenta confirma su sesión. Va en `after()` para no demorar el redirect,
  // y `enviarBienvenida` es su propia idempotencia (no manda dos veces
  // aunque esto se vuelva a disparar).
  if (onboarding) {
    after(async () => {
      await enviarBienvenida(adminSinTipos(), user.id);
    });
  }

  // Quien abrió el enlace de un vendedor sin tener cuenta: el código quedó
  // recordado en el navegador y la cuenta nueva va al onboarding, no de vuelta
  // al enlace. Se guarda acá.
  await aplicarCodigoRecordado(user.id);

  return onboarding ? "/eos/onboarding" : next;
}
