"use client";

import { useEffect, useState } from "react";
import { ArrowUp, X } from "lucide-react";
import { useTranslations } from "use-intl";

import {
  COMUNES,
  PROXIMAMENTE,
  type Espacio,
  type FuncionOcultable,
  type SeccionEOS,
} from "../espacios";
import { BuscadorFunciones, Funcion, FuncionesEncontradas } from "./BuscadorFunciones";
import { FilaChips } from "./piezas";
import { useShell } from "./ShellContext";
import { useSecciones } from "./useSecciones";

type Filtro = "todas" | "propias" | "comunes" | "proximamente";

const EJEMPLOS = ["uno", "dos", "tres"] as const;

const CLAVE_DEMO = "eos-demo-escribir";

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
  const t = useTranslations("marco");
  const { irA } = useShell();
  const { seccion, delEspacio } = useSecciones();
  const [filtro, setFiltro] = useState<Filtro>("todas");

  const grupos: { clave: Exclude<Filtro, "todas">; titulo: string; lista: SeccionEOS[] }[] = [
    { clave: "propias", titulo: espacio === "personal" ? t("mas.tu_plata") : t("mas.tu_negocio"), lista: delEspacio(espacio, ocultas) },
    { clave: "comunes", titulo: t("mas.los_dos"), lista: COMUNES.map(seccion) },
    { clave: "proximamente", titulo: t("mas.proximamente"), lista: PROXIMAMENTE.map(seccion) },
  ];

  // En el mismo lugar en las dos vistas, para que el teclado no se cierre al empezar a escribir.
  if (busqueda.trim()) {
    return (
      <div className="eo-columna">
        <h1 className="eo-solo-lectores">{t("lugares.mas")}</h1>
        <BuscadorFunciones valor={busqueda} onCambiar={onBusqueda} />
        <FuncionesEncontradas texto={busqueda} espacio={espacio} ocultas={ocultas} />
      </div>
    );
  }

  return (
    <div className="eo-columna">
      <h1 className="eo-solo-lectores">{t("lugares.mas")}</h1>
      <BuscadorFunciones valor={busqueda} onCambiar={onBusqueda} />
      <Demo key={espacio} espacio={espacio} activo={activo} />

      <FilaChips
        opciones={[{ clave: "todas" as Filtro, etiqueta: t("mas.todas") }, ...grupos.map((g) => ({ clave: g.clave as Filtro, etiqueta: g.titulo }))]}
        elegida={filtro}
        onElegir={setFiltro}
        ariaLabel={t("mas.filtro")}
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

/** Muestra cómo se le escribe a EOS. Se cierra una vez y no vuelve. */
function Demo({ espacio, activo }: { espacio: Espacio; activo: boolean }) {
  const t = useTranslations("marco.mas");
  const [cerrada, setCerrada] = useState(true);
  const [paso, setPaso] = useState({ ejemplo: 0, letras: 0 });
  const ejemplo = EJEMPLOS[paso.ejemplo];
  const frase = t(`ejemplos.${espacio}.${ejemplo}.frase`);
  const largo = frase.length;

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
        p.letras > largo + 26
          ? { ejemplo: (p.ejemplo + 1) % EJEMPLOS.length, letras: 0 }
          : { ...p, letras: p.letras + 1 },
      );
    }, 62);
    return () => window.clearInterval(reloj);
  }, [cerrada, activo, largo]);

  if (cerrada) return null;

  return (
    <div className="eo-demo">
      <p>{t("demo")}</p>
      <button
        type="button"
        className="eo-demo-x"
        aria-label={t("demo_cerrar")}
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
        <em>{t(`ejemplos.${espacio}.${ejemplo}.tipo`)}</em>
        <span>{frase.slice(0, paso.letras)}</span>
        <i>
          <ArrowUp size={18} />
        </i>
      </div>
    </div>
  );
}
