import Link from "next/link";
import { tipoConfirmacion, tokenHashValido } from "@/lib/auth/confirmacion";

/*
 * Adonde llega el enlace del correo de confirmación de registro.
 *
 * El canje NO se hace al cargar la página sino al apretar el botón: los
 * escáneres de enlaces de los clientes de correo abren todo lo que hay en el
 * mensaje, y si con eso alcanzara, gastarían el token antes que la persona.
 *
 * Funciona desde cualquier navegador o dispositivo: `token_hash` no depende
 * de nada que haya quedado guardado donde la persona se registró (ver
 * `lib/auth/confirmacion.ts`).
 */
export default async function ConfirmarCorreoPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const uno = (v: string | string[] | undefined) => (typeof v === "string" ? v : null);

  const tokenHash = uno(params.token_hash);
  const tipo = tipoConfirmacion(uno(params.type));
  const next = uno(params.next) ?? "/eos/onboarding";
  const valido = tokenHashValido(tokenHash) && tipo !== null;

  return (
    <main
      data-eos-theme="dark"
      className="flex min-h-screen items-center justify-center bg-[#040816] p-6"
    >
      <div className="w-full max-w-md rounded-3xl border border-slate-700 bg-slate-900 p-10">
        {valido ? (
          <>
            <h1 className="text-4xl font-black text-white">Confirmá tu correo</h1>
            <p className="mt-3 text-slate-400">
              Un paso más y tu cuenta de TransTech EOS queda lista.
            </p>

            <form method="post" action="/auth/confirmar/verificar" className="mt-8">
              <input type="hidden" name="token_hash" value={tokenHash ?? ""} />
              <input type="hidden" name="type" value={tipo ?? ""} />
              <input type="hidden" name="next" value={next} />
              <button
                type="submit"
                className="w-full rounded-xl bg-[#2f72d6] p-4 font-bold text-white hover:bg-[#3b82f6]"
              >
                Confirmar y entrar
              </button>
            </form>
          </>
        ) : (
          <>
            <h1 className="text-4xl font-black text-white">Enlace incompleto</h1>
            <p className="mt-3 text-slate-400">
              Este enlace de confirmación no está entero. Abrilo de nuevo desde el
              correo, o iniciá sesión si ya confirmaste tu cuenta.
            </p>
            <Link
              href="/login"
              className="mt-8 block w-full rounded-xl bg-[#2f72d6] p-4 text-center font-bold text-white hover:bg-[#3b82f6]"
            >
              Ir a iniciar sesión
            </Link>
          </>
        )}
      </div>
    </main>
  );
}
