"use client";

import { useEffect, useState } from "react";
import { ArrowUp, ChevronRight, X } from "lucide-react";

import {
  COMUNES,
  PROXIMAMENTE,
  SECCIONES,
  seccionesDe,
  type Espacio,
  type FuncionOcultable,
  type SeccionEOS,
} from "../espacios";
import CajaDeTexto from "./CajaDeTexto";
import { FilaChips } from "./piezas";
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
  onBusqueda,
  avisos,
  activo,
}: {
  espacio: Espacio;
  ocultas: FuncionOcultable[];
  busqueda: string;
  onBusqueda: (valor: string) => void;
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

  // La misma en las dos vistas, para que el teclado no se cierre al empezar a escribir.
  const buscador = (
    <CajaDeTexto
      key="buscador"
      placeholder="Buscar una función"
      onEnviar={() => undefined}
      busqueda={{ valor: busqueda, onCambiar: onBusqueda }}
    />
  );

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
        {buscador}
        {partes.length === 0 ? (
          <p className="eo-vacio">No encontramos «{busqueda.trim()}». Probá con otra palabra o preguntale a EOS en Chat.</p>
        ) : (
          partes.map(({ s, p }) => (
            <Funcion
              key={`${s.id}-${p.clave}`}
              Icono={s.Icono}
              titulo={p.etiqueta}
              detalle={s.partes.length > 1 ? `En ${s.etiqueta}` : s.detalle}
              onAbrir={() => irA(s.id, p.clave)}
            />
          ))
        )}
      </div>
    );
  }

  return (
    <div className="eo-columna">
      <h1 className="eo-solo-lectores">Más</h1>
      {buscador}
      <Demo key={espacio} espacio={espacio} activo={activo} />

      <FilaChips
        opciones={[{ clave: "todas" as Filtro, etiqueta: "Todas" }, ...grupos.map((g) => ({ clave: g.clave as Filtro, etiqueta: g.titulo }))]}
        elegida={filtro}
        onElegir={setFiltro}
        ariaLabel="Qué funciones ver"
      />

      {grupos
        .filter((g) => filtro === "todas" || filtro === g.clave)
        .map((g) => (
          <section key={g.clave} className="eo-lista-mas">
            <h2>{g.titulo}</h2>
            {g.lista.map((s) => (
              <Funcion
                key={s.id}
                Icono={s.Icono}
                titulo={s.etiqueta}
                detalle={s.detalle}
                avisos={avisos[s.id]}
                onAbrir={() => irA(s.id)}
              />
            ))}
          </section>
        ))}
    </div>
  );
}

/** Una función: la fila entera se toca. */
function Funcion({
  Icono,
  titulo,
  detalle,
  avisos,
  onAbrir,
}: {
  Icono: SeccionEOS["Icono"];
  titulo: string;
  detalle: string;
  avisos?: number;
  onAbrir: () => void;
}) {
  return (
    <button type="button" className="eo-fila" onClick={onAbrir}>
      <span className="eo-icono suelto">
        <Icono size={24} />
      </span>
      <span className="eo-fila-texto">
        <b>{titulo}</b>
        <small>
          {avisos ? <span className="eo-atencion">{avisos} para atender · </span> : null}
          {detalle}
        </small>
      </span>
      <ChevronRight size={20} className="eo-suave" />
    </button>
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
