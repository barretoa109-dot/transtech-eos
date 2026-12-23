"use client";

import { useEffect, useState } from "react";
import { ArrowUp, X } from "lucide-react";

import {
  COMUNES,
  PROXIMAMENTE,
  SECCIONES,
  seccionesDe,
  type Espacio,
  type FuncionOcultable,
  type SeccionEOS,
} from "../espacios";
import { useShell } from "./ShellContext";

type Filtro = "todas" | "propias" | "comunes" | "proximamente";

const EJEMPLOS: Record<Espacio, [string, string][]> = {
  personal: [
    ["Gasto", "Gasté 35 mil en el almuerzo"],
    ["Pago", "La luz vence el 29"],
    ["Pregunta", "¿Me alcanza hasta fin de mes?"],
  ],
  negocio: [
    ["Venta", "Vendí 2 bolsas a 180 mil"],
    ["Cobro", "Marta me pagó todo"],
    ["Pregunta", "¿Quién me debe?"],
  ],
};

const CLAVE_DEMO = "eos-demo-escribir";

const sinTildes = (t: string) =>
  t
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

/** Más: todas las funciones, cada una con lo que hace en una línea. */
export default function Mas({
  espacio,
  ocultas,
  busqueda,
  avisos,
  activo,
}: {
  espacio: Espacio;
  ocultas: FuncionOcultable[];
  busqueda: string;
  avisos: Partial<Record<string, number>>;
  activo: boolean;
}) {
  const { irA } = useShell();
  const [filtro, setFiltro] = useState<Filtro>("todas");

  const grupos: { clave: Exclude<Filtro, "todas">; titulo: string; lista: SeccionEOS[] }[] = [
    { clave: "propias", titulo: espacio === "personal" ? "Tu plata" : "Tu negocio", lista: seccionesDe(espacio, ocultas) },
    { clave: "comunes", titulo: "Los dos espacios", lista: COMUNES.map((id) => SECCIONES[id]) },
    { clave: "proximamente", titulo: "Próximamente", lista: PROXIMAMENTE.map((id) => SECCIONES[id]) },
  ];

  const buscado = sinTildes(busqueda.trim());

  if (buscado) {
    const partes = grupos.flatMap((g) =>
      g.lista.flatMap((s) =>
        s.partes
          .filter((p) => sinTildes(`${s.etiqueta} ${s.detalle} ${p.etiqueta} ${p.explica}`).includes(buscado))
          .map((p) => ({ s, p })),
      ),
    );

    return (
      <div className="eo-columna">
        <h1 className="eo-solo-lectores">Más</h1>
        {partes.length === 0 ? (
          <p className="eo-vacio">No encontramos «{busqueda.trim()}». Probá con otra palabra o preguntale a EOS en Chat.</p>
        ) : (
          partes.map(({ s, p }) => (
            <div className="eo-fila" key={`${s.id}-${p.clave}`}>
              <span className="eo-icono">
                <s.Icono size={22} />
              </span>
              <span className="eo-fila-texto">
                <b>{p.etiqueta}</b>
                <small>{s.partes.length > 1 ? `En ${s.etiqueta}` : s.detalle}</small>
              </span>
              <button
                type="button"
                className="eo-pildora"
                aria-label={`Abrir ${p.etiqueta}`}
                onClick={() => irA(s.id, p.clave)}
              >
                {s.proximamente ? "Ver" : "Abrir"}
              </button>
            </div>
          ))
        )}
      </div>
    );
  }

  return (
    <div className="eo-columna">
      <h1 className="eo-solo-lectores">Más</h1>
      <Demo key={espacio} espacio={espacio} activo={activo} />

      <div className="eo-chips" role="group" aria-label="Qué funciones ver">
        <button type="button" aria-pressed={filtro === "todas"} onClick={() => setFiltro("todas")}>
          Todas
        </button>
        {grupos.map((g) => (
          <button key={g.clave} type="button" aria-pressed={filtro === g.clave} onClick={() => setFiltro(g.clave)}>
            {g.titulo}
          </button>
        ))}
      </div>

      {grupos
        .filter((g) => filtro === "todas" || filtro === g.clave)
        .map((g) => (
          <section key={g.clave} className="eo-lista-mas">
            <h2>{g.titulo}</h2>
            {g.lista.map((s) => (
              <div className="eo-fila" key={s.id}>
                <span className="eo-icono">
                  <s.Icono size={22} />
                </span>
                <span className="eo-fila-texto">
                  <b>{s.etiqueta}</b>
                  <small>
                    {avisos[s.id] ? <span className="eo-atencion">{avisos[s.id]} para atender · </span> : null}
                    {s.detalle}
                  </small>
                </span>
                <button type="button" className="eo-pildora" aria-label={`Abrir ${s.etiqueta}`} onClick={() => irA(s.id)}>
                  {s.proximamente ? "Ver" : "Abrir"}
                </button>
              </div>
            ))}
          </section>
        ))}
    </div>
  );
}

/** Muestra cómo se le escribe a EOS. Se cierra una vez y no vuelve. */
function Demo({ espacio, activo }: { espacio: Espacio; activo: boolean }) {
  const [cerrada, setCerrada] = useState(true);
  const [paso, setPaso] = useState({ ejemplo: 0, letras: 0 });
  const ejemplos = EJEMPLOS[espacio];
  const [tipo, frase] = ejemplos[paso.ejemplo];

  useEffect(() => {
    const espera = window.setTimeout(() => {
      try {
        setCerrada(window.localStorage.getItem(CLAVE_DEMO) === "cerrada");
      } catch {
        setCerrada(false);
      }
    }, 0);
    return () => window.clearTimeout(espera);
  }, []);

  useEffect(() => {
    if (cerrada || !activo) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const espera = window.setTimeout(() => setPaso({ ejemplo: 0, letras: 999 }), 0);
      return () => window.clearTimeout(espera);
    }
    const reloj = window.setInterval(() => {
      setPaso((p) =>
        p.letras > ejemplos[p.ejemplo][1].length + 26
          ? { ejemplo: (p.ejemplo + 1) % ejemplos.length, letras: 0 }
          : { ...p, letras: p.letras + 1 },
      );
    }, 62);
    return () => window.clearInterval(reloj);
  }, [cerrada, activo, ejemplos]);

  if (cerrada) return null;

  return (
    <div className="eo-demo">
      <p>Escribilo como lo dirías. EOS lo ordena.</p>
      <button
        type="button"
        className="eo-demo-x"
        aria-label="Cerrar el ejemplo"
        onClick={() => {
          setCerrada(true);
          try {
            window.localStorage.setItem(CLAVE_DEMO, "cerrada");
          } catch {
            // Sin almacenamiento, vuelve a aparecer la próxima vez.
          }
        }}
      >
        <X size={20} />
      </button>
      <div className="eo-demo-caja" aria-hidden="true">
        <em>{tipo}</em>
        <span>{frase.slice(0, paso.letras)}</span>
        <i>
          <ArrowUp size={18} />
        </i>
      </div>
    </div>
  );
}
