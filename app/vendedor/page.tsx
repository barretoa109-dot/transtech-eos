import { redirect } from "next/navigation";

import { formatearMonto, nombreDelMes } from "@/lib/finanzas/formato";
import { leerComisiones } from "@/lib/referidos/comision";
import { cargarTextos } from "@/lib/regional/cargar";
import { idiomaDeLaVisita } from "@/lib/regional/servidor";
import { crearTraductor } from "@/lib/regional/textos";
import { createClient } from "@/lib/supabase/server";
import { adminSinTipos } from "@/lib/supabase/sin-tipos";

export const dynamic = "force-dynamic";
export const metadata = { title: "Tu código de vendedor | TransTech EOS", robots: { index: false } };

type Fila = { id: string; correo: string; codigo: string; activo: boolean; clientes: number; clientes_nuevos_mes: number };

/**
 * Lo que ve un vendedor: su código, recién cuando el dueño lo dio de alta en
 * /admin/vendedores. Se lo reconoce por el correo confirmado de su cuenta.
 */
export default async function VendedorPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/vendedor");

  const idioma = await idiomaDeLaVisita();
  const t = crearTraductor(idioma, "pago", await cargarTextos(idioma, ["pago"]));

  const correo = user.email_confirmed_at ? user.email?.trim().toLowerCase() : undefined;
  const { data, error } = await adminSinTipos().rpc("eos_vendedores_resumen_v292");
  if (error) console.error("Vendedores: no se pudo leer el código propio:", error);
  // Solo la fila de quien mira: las demás no salen del servidor.
  const yo = correo ? ((data ?? []) as Fila[]).find((v) => v.correo === correo) : undefined;
  const comision = yo ? (await leerComisiones(yo.id))?.[0] : undefined;

  return (
    <main className="grid min-h-screen place-items-center bg-[#f5f9ff] px-4 py-8 text-[#071226]">
      <section className="w-full max-w-lg rounded-3xl border border-[#dbe5f2] bg-white p-7">
        {error ? (
          <p role="alert">{t("vendedor.no_cargo")}</p>
        ) : !yo ? (
          <>
            <h1 className="text-2xl font-extrabold">{t("vendedor.sin_titulo")}</h1>
            <p className="mt-3 text-base leading-relaxed text-slate-600">{t("vendedor.sin_texto", { correo: user.email ?? "" })}</p>
          </>
        ) : (
          <>
            <h1 className="text-lg font-bold">{t("vendedor.titulo")}</h1>
            <p className="mt-1 break-words text-4xl font-extrabold text-blue-700">EOS {yo.codigo}</p>
            {yo.activo ? (
              <>
                <p className="mt-5 text-base leading-relaxed text-slate-600">{t("vendedor.como")}</p>
                <p className="mt-2 break-all font-semibold">{t("vendedor.enlace", { codigo: yo.codigo })}</p>
              </>
            ) : (
              <p className="mt-5 text-base leading-relaxed text-amber-800">{t("vendedor.pausado")}</p>
            )}
            <dl className="mt-6 grid grid-cols-2 gap-4 border-t border-[#dbe5f2] pt-5">
              <div>
                <dt className="text-sm text-slate-600">{t("vendedor.clientes")}</dt>
                <dd className="mt-1 text-2xl font-bold">{yo.clientes}</dd>
              </div>
              <div>
                <dt className="text-sm text-slate-600">{t("vendedor.nuevos")}</dt>
                <dd className="mt-1 text-2xl font-bold">{yo.clientes_nuevos_mes}</dd>
              </div>
            </dl>
            {comision && (
              <div className="mt-6 border-t border-[#dbe5f2] pt-5">
                <h2 className="text-lg font-bold">{t("vendedor.comision", { porcentaje: comision.porcentaje })}</h2>
                <p className="mt-1 text-sm leading-relaxed text-slate-600">
                  {t("vendedor.al_dia", { cantidad: comision.clientes_al_dia })}{" "}
                  {comision.porcentaje < 25 && t("vendedor.falta", { meta: comision.meta })}
                </p>
                <ul className="mt-3">
                  {comision.meses.map((m) => (
                    <li key={m.mes} className="flex justify-between gap-4 border-t border-[#dbe5f2] py-3">
                      <span className="first-letter:uppercase">
                        {nombreDelMes(m.mes, true, idioma)} {m.mes.slice(0, 4)}
                      </span>
                      <span className="text-right font-bold tabular-nums">
                        {Object.entries(m.comision).map(([moneda, monto]) => formatearMonto(Number(monto), moneda)).join(" + ") || "0"}
                        {m.sin_neto > 0 && (
                          <span className="block text-sm font-semibold text-amber-800">{t("vendedor.sin_neto", { cantidad: m.sin_neto })}</span>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </section>
    </main>
  );
}
