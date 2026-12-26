import { leerTipoDeCambio } from "@/lib/finanzas/leerTipoDeCambio";
import { PAGINA_DEL_BCP, separar, type CotizacionConNombre } from "@/lib/finanzas/tipoDeCambio";
import { crearFormato } from "@/lib/regional/formato";
import { crearTraductor } from "@/lib/regional/textos";
import cambio from "@/mensajes/es/cambio.json";

const { cotizacion } = crearFormato("es-PY");
const t = crearTraductor("es", "cambio", { cambio });

/**
 * El tipo de cambio oficial, siempre con el día de la publicación: la página
 * queda guardada un rato, así que nunca dice "hoy". Sin un dato al día no se
 * muestra nada.
 */
export default async function TipoDeCambio() {
  const datos = await leerTipoDeCambio();
  if (!datos || datos.situacion === "atrasado") return null;

  const { principales, otras } = separar(datos.cotizaciones, "es");
  const fecha = new Intl.DateTimeFormat("es-PY", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" })
    .format(new Date(`${datos.fecha}T00:00:00Z`))
    .replace(",", "");

  return (
    <section className="ew-ancho" id="tipo-de-cambio" aria-labelledby="titulo-cambio">
      <div className="ew-cambio">
        <header>
          <h2 id="titulo-cambio">{t("web.titulo")}</h2>
          <p>
            {t.rich("web.de", {
              fecha,
              dia: (texto) => <time dateTime={datos.fecha}>{texto}</time>,
              enlace: (texto) => (
                <a href={PAGINA_DEL_BCP} target="_blank" rel="noopener noreferrer">
                  {texto}
                </a>
              ),
            })}
          </p>
        </header>
        <Lista cotizaciones={principales} />
        {otras.length > 0 ? (
          <details>
            <summary>{t("web.otras", { n: otras.length })}</summary>
            <Lista cotizaciones={otras} />
          </details>
        ) : null}
      </div>
    </section>
  );
}

function Lista({ cotizaciones }: { cotizaciones: CotizacionConNombre[] }) {
  return (
    <dl>
      {cotizaciones.map((c) => (
        <div key={c.moneda}>
          <dt>{c.nombre}</dt>
          <dd>{cotizacion(c.valor)}</dd>
        </div>
      ))}
    </dl>
  );
}
