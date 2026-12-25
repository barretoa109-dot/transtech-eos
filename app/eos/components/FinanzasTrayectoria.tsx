"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import FallaDeCarga from "./FallaDeCarga";
import { AlertTriangle, ShieldCheck, Sparkles, WifiOff } from "lucide-react";
import { formatearMonto } from "@/lib/finanzas/formato";
import { guardarSnapshot, hace, leerSnapshot } from "@/lib/offline/cache";
import CasillaMonto from "./regional/CasillaMonto";

/**
 * Los próximos 45 días de tu plata, dibujados.
 *
 * EOS ya calculaba esta curva: `detectarRiesgo` la recorre entera para
 * encontrar el día del aprieto. Lo que faltaba era mostrarla. Hasta ahora el
 * usuario recibía "el 28 te va a faltar 500.000" en una notificación y no
 * tenía dónde ir a ver por qué, ni qué pasa después del 28.
 *
 * Tres decisiones:
 *
 *  - LA LÍNEA DE RESERVA ES EL PROTAGONISTA, no el cero. Cruzar el cero es
 *    quedarse sin plata; cruzar la reserva es quedarse sin colchón, y eso pasa
 *    antes y es lo que EOS promete vigilar. El eje se recorta para que esa
 *    línea siempre se vea, aunque el saldo esté muy arriba.
 *  - EL DÍA MALO SE MARCA, no se explica en un párrafo aparte. El texto del
 *    aviso ya existe y es bueno; acá el trabajo del gráfico es ubicarlo en el
 *    tiempo, que es lo que el texto no puede hacer.
 *  - SIN RIESGO TAMBIÉN SE MUESTRA. Un panel que solo aparece cuando hay
 *    problema entrena a asustarse al verlo. Que esté siempre, y que la mayoría
 *    de los días diga "no hay nada a la vista", es parte de que se pueda creer
 *    cuando dice lo contrario.
 */

type Punto = {
  fecha: string;
  saldo: number;
  piso: number;
  eventos: { descripcion: string; monto: number; tipo: "ingreso" | "egreso" }[];
};

type Trayectoria = {
  puntos: Punto[];
  reservaMinima: number;
  valle: { fecha: string; saldo: number };
  cruce: string | null;
};

type Respuesta =
  | { configurado: false }
  | {
      configurado: true;
      moneda: string;
      riesgo: { fecha: string; dias: number; faltante: number } | null;
      aviso: string | null;
      trayectoria: Trayectoria;
      /**
       * Qué tan mal y qué tan bien puede salir (Predictive Cash Flow, punto 17
       * del documento EOS 2030). `piso` asume que lo que todavía no es seguro
       * no entra; `techo`, que lo que todavía no es un patrón firme no se
       * repite. Nunca una distribución estadística inventada: ver el
       * comentario largo en `lib/finanzas/trayectoria.ts::trazarBanda`.
       */
      banda: { piso: Trayectoria; techo: Trayectoria };
      horizonte: { desde: string; hasta: string };
    };

type Gemelo = {
  actual: Trayectoria;
  hipotetica: Trayectoria;
  diferencia_al_cierre: number;
  empeora_el_riesgo: boolean;
  mejora_el_riesgo: boolean;
};

/**
 * Offline-first (ítem 24), primera pieza: si la carga falla, antes de
 * mostrar un error se intenta la última foto buena que se guardó
 * (`lib/offline/cache.ts`). Se muestra IGUAL que siempre, pero con un aviso
 * que dice desde cuándo es — nunca como si fuera el estado de ahora.
 */
const CLAVE_CACHE_TRAYECTORIA = "finanzas-trayectoria";

export default function FinanzasTrayectoria() {
  const [data, setData] = useState<Respuesta | null>(null);
  const [error, setError] = useState(false);
  const [gemelo, setGemelo] = useState<Gemelo | null>(null);
  const [sinConexionDesde, setSinConexionDesde] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/finanzas/riesgo", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("fallo"))))
      .then((json: Respuesta) => {
        setData(json);
        setSinConexionDesde(null);
        void guardarSnapshot(CLAVE_CACHE_TRAYECTORIA, json);
      })
      .catch(() => {
        leerSnapshot<Respuesta>(CLAVE_CACHE_TRAYECTORIA).then((snapshot) => {
          if (snapshot) {
            setData(snapshot.datos);
            setSinConexionDesde(snapshot.guardado_en);
          } else {
            setError(true);
          }
        });
      });
  }, []);

  if (error) return <FallaDeCarga que="tu trayectoria de saldo" />;

  // Mientras carga y sin Constitución Financiera, callada: son las dos
  // situaciones donde no hay nada que decir todavía.
  if (data === null || !data.configurado) return null;

  const { trayectoria, banda, riesgo, aviso, moneda } = data;
  if (trayectoria.puntos.length < 2) return null;

  const fmt = (valor: number) => formatearMonto(valor, moneda);
  const hayRiesgo = Boolean(riesgo && trayectoria.cruce);

  // Si el peor y el mejor caso dan lo mismo que lo esperado, no hay nada
  // incierto que mostrar: todo lo que compone la curva ya es seguro (fijos,
  // cuotas, montos declarados), y una banda de ancho cero solo agregaría una
  // leyenda sin información.
  const hayIncertidumbre = banda.piso.puntos.some(
    (p, i) => p.saldo !== banda.techo.puntos[i].saldo,
  );

  return (
    <div className="card">
      <div className="chart-head">
        <div>
          <div className="card-title">Los próximos 45 días</div>
          <div className="card-sub" style={{ marginBottom: 0 }}>
            Con todo lo que EOS ya sabe que va a entrar y salir
          </div>
        </div>
        <span className={`fin-badge ${hayRiesgo ? "fin-badge-accion" : "fin-badge-seguro"}`}>
          {hayRiesgo ? <AlertTriangle size={14} /> : <ShieldCheck size={14} />}
          {hayRiesgo ? "HAY UN DÍA FLOJO" : "SIN SOBRESALTOS"}
        </span>
      </div>

      {sinConexionDesde && (
        <p className="tray-aviso" style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <WifiOff size={14} /> Sin conexión: estos son los últimos datos que se pudieron cargar, {hace(sinConexionDesde)}.
        </p>
      )}

      <CurvaSaldo
        trayectoria={trayectoria}
        banda={gemelo ? null : hayIncertidumbre ? banda : null}
        hipotetica={gemelo?.hipotetica ?? null}
        fmt={fmt}
      />

      {gemelo ? (
        <p className={`tray-aviso${gemelo.empeora_el_riesgo ? "" : " is-ok"}`}>
          {resumenGemelo(gemelo, fmt)}
        </p>
      ) : hayIncertidumbre ? (
        <p className="tray-banda-nota">
          La franja sombreada es el rango posible: desde que lo que todavía no
          es seguro no entre, hasta que lo que todavía no es un patrón firme no
          se repita.
        </p>
      ) : null}

      {!gemelo &&
        (hayRiesgo && aviso ? (
          <p className="tray-aviso">{aviso}</p>
        ) : (
          <p className="tray-aviso is-ok">
            Tu saldo no baja de la reserva en todo el período. El punto más flaco es el{" "}
            {formatearDiaMes(trayectoria.valle.fecha)}, con {fmt(trayectoria.valle.saldo)}.
          </p>
        ))}

      {!sinConexionDesde && <SimuladorCuota moneda={moneda} gemelo={gemelo} onResultado={setGemelo} />}
    </div>
  );
}

/**
 * "¿Qué pasa con mi plata si...?" — el gemelo digital (ítem 16 del documento
 * EOS 2030). Simula un compromiso nuevo —una cuota, un gasto fijo que
 * arranca— y dibuja cómo se movería la curva de los próximos 45 días, nunca
 * escribe nada: ver `POST /api/finanzas/riesgo` y `lib/finanzas/gemelo.ts`.
 */
function SimuladorCuota({
  moneda,
  gemelo,
  onResultado,
}: {
  moneda: string;
  gemelo: Gemelo | null;
  onResultado: (g: Gemelo | null) => void;
}) {
  const [abierto, setAbierto] = useState(false);
  const [descripcion, setDescripcion] = useState("");
  const [monto, setMonto] = useState("");
  const [diaDelMes, setDiaDelMes] = useState("10");
  const [fecha, setFecha] = useState("");
  const [frecuencia, setFrecuencia] = useState<"mensual" | "unica">("mensual");
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState("");

  const simular = () => {
    const montoNumero = Number(monto);
    if (!Number.isFinite(montoNumero) || montoNumero <= 0) {
      setError("Decime cuánto es.");
      return;
    }
    if (frecuencia === "unica" && !fecha) {
      setError("Decime en qué fecha caería.");
      return;
    }

    setCargando(true);
    setError("");

    fetch("/api/finanzas/riesgo", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        frecuencia === "unica"
          ? { tipo: "gasto", descripcion: descripcion.trim() || undefined, monto: montoNumero, frecuencia, fecha }
          : {
              tipo: "gasto",
              descripcion: descripcion.trim() || undefined,
              monto: montoNumero,
              dia_del_mes: Number(diaDelMes) || 10,
            },
      ),
      cache: "no-store",
    })
      .then(async (res) => {
        const json = await res.json().catch(() => null);
        if (!res.ok) throw new Error(json?.error || "No pudimos simularlo.");
        onResultado(json.gemelo);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "No pudimos simularlo."))
      .finally(() => setCargando(false));
  };

  if (!abierto && !gemelo) {
    return (
      <button type="button" className="tray-simular-abrir" onClick={() => setAbierto(true)}>
        <Sparkles size={14} /> ¿Qué pasa si agrego una cuota nueva?
      </button>
    );
  }

  return (
    <div className="tray-simulador">
      {gemelo && !abierto ? (
        <button type="button" className="tray-simular-abrir" onClick={() => setAbierto(true)}>
          <Sparkles size={14} /> Probar otro cambio
        </button>
      ) : (
        <>
          <div className="field-row" style={{ gap: 6, marginBottom: 8 }}>
            <button
              type="button"
              className={`chip${frecuencia === "mensual" ? " active" : ""}`}
              onClick={() => setFrecuencia("mensual")}
            >
              Todos los meses
            </button>
            <button
              type="button"
              className={`chip${frecuencia === "unica" ? " active" : ""}`}
              onClick={() => setFrecuencia("unica")}
            >
              Una sola vez
            </button>
          </div>
          <div className="field-row" style={{ gap: 8, flexWrap: "wrap" }}>
            <input
              className="neg-input"
              style={{ flex: 2, minWidth: 140 }}
              placeholder={frecuencia === "unica" ? "Qué es (ej: arreglo del auto)" : "Qué es (ej: cuota notebook)"}
              value={descripcion}
              onChange={(e) => setDescripcion(e.target.value)}
            />
            <CasillaMonto
              className="neg-input neg-cantidad"
              placeholder={`Monto en ${moneda}`}
              moneda={moneda}
              valor={monto}
              onValor={setMonto}
            />
            {frecuencia === "unica" ? (
              <input
                className="neg-input neg-cantidad"
                type="date"
                title="Fecha en que caería"
                value={fecha}
                onChange={(e) => setFecha(e.target.value)}
              />
            ) : (
              <input
                className="neg-input neg-cantidad"
                type="number"
                min={1}
                max={31}
                title="Día del mes en que caería"
                value={diaDelMes}
                onChange={(e) => setDiaDelMes(e.target.value)}
              />
            )}
            <button type="button" className="chip active" disabled={cargando} onClick={simular}>
              {cargando ? "Simulando…" : "Simular"}
            </button>
          </div>
          {error && <p className="tray-aviso">{error}</p>}
          {gemelo && (
            <button
              type="button"
              className="tray-simular-abrir"
              onClick={() => {
                setAbierto(false);
                onResultado(null);
              }}
            >
              Sacar la simulación del gráfico
            </button>
          )}
        </>
      )}
    </div>
  );
}

function resumenGemelo(gemelo: Gemelo, fmt: (valor: number) => string): string {
  if (gemelo.empeora_el_riesgo) {
    return `Con ese cambio, tu saldo perfora la reserva antes de los 45 días — hoy no pasa. Al cierre del período te quedarían ${fmt(
      gemelo.hipotetica.puntos[gemelo.hipotetica.puntos.length - 1]?.saldo ?? 0,
    )} en vez de ${fmt(gemelo.actual.puntos[gemelo.actual.puntos.length - 1]?.saldo ?? 0)}.`;
  }
  if (gemelo.mejora_el_riesgo) {
    return "Con ese cambio dejarías de perforar la reserva en este período.";
  }
  return `Al cierre de los 45 días te quedarían ${fmt(
    gemelo.hipotetica.puntos[gemelo.hipotetica.puntos.length - 1]?.saldo ?? 0,
  )} en vez de ${fmt(gemelo.actual.puntos[gemelo.actual.puntos.length - 1]?.saldo ?? 0)} — ${fmt(
    Math.abs(gemelo.diferencia_al_cierre),
  )} menos, sin llegar a comerte la reserva.`;
}

function CurvaSaldo({
  trayectoria,
  banda,
  hipotetica,
  fmt,
}: {
  trayectoria: Trayectoria;
  banda: { piso: Trayectoria; techo: Trayectoria } | null;
  /** La curva del gemelo digital, para dibujar al lado de la actual. */
  hipotetica: Trayectoria | null;
  fmt: (valor: number) => string;
}) {
  const { puntos, reservaMinima, cruce } = trayectoria;

  /**
   * El ancho se MIDE, no se estira.
   *
   * Lo natural sería un viewBox fijo con `preserveAspectRatio="none"`, que es
   * lo que hace el gráfico del score. Pero eso escala los ejes de forma
   * despareja: en un teléfono de 375px, un viewBox de 640 se comprime al 44%
   * horizontal contra 100% vertical, y todo el texto de adentro —la etiqueta
   * de la reserva, las fechas, el día del cruce— queda aplastado hasta ser
   * ilegible justo en la pantalla donde más se lo mira.
   *
   * Midiendo el contenedor, el SVG dibuja en píxeles reales y el texto sale
   * como texto en cualquier ancho.
   */
  const contenedor = useRef<HTMLDivElement>(null);
  const [ancho, setAncho] = useState(640);

  useEffect(() => {
    const nodo = contenedor.current;
    if (!nodo) return;

    const observador = new ResizeObserver(([entrada]) => {
      const medido = entrada.contentRect.width;
      if (medido > 0) setAncho(medido);
    });

    observador.observe(nodo);
    return () => observador.disconnect();
  }, []);

  const W = ancho;
  const H = 210;
  const padL = 6;
  const padR = 6;
  const padT = 18;
  const padB = 30;

  const escala = useMemo(() => {
    const saldos = puntos.map((p) => p.saldo);
    // La banda tiene que entrar en la escala: si el piso baja más que la
    // línea esperada y queda afuera del recuadro, el gráfico recorta
    // justamente el "qué tan mal puede salir" que la banda existe para mostrar.
    if (banda) {
      saldos.push(...banda.piso.puntos.map((p) => p.saldo), ...banda.techo.puntos.map((p) => p.saldo));
    }
    if (hipotetica) {
      saldos.push(...hipotetica.puntos.map((p) => p.saldo));
    }

    // La reserva entra en la escala SIEMPRE. Si el saldo se mantiene muy por
    // encima, la línea quedaría fuera del recuadro y el gráfico dejaría de
    // mostrar justamente aquello contra lo que se está comparando.
    const crudoMin = Math.min(...saldos, reservaMinima, 0);
    const crudoMax = Math.max(...saldos, reservaMinima);
    const margen = (crudoMax - crudoMin) * 0.12 || Math.abs(crudoMax) * 0.12 || 1;

    return { min: crudoMin - margen, max: crudoMax + margen };
  }, [puntos, reservaMinima, banda, hipotetica]);

  const x = (i: number) => padL + (i / (puntos.length - 1)) * (W - padL - padR);
  const y = (v: number) =>
    padT + (1 - (v - escala.min) / (escala.max - escala.min || 1)) * (H - padT - padB);

  const linea = puntos
    .map((p, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(p.saldo).toFixed(1)}`)
    .join(" ");

  // La curva hipotética usa el mismo eje de días que la actual: las dos
  // parten de hoy y recorren el mismo horizonte, así que se indexan igual.
  const lineaHipotetica = hipotetica
    ? hipotetica.puntos
        .map((p, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(p.saldo).toFixed(1)}`)
        .join(" ")
    : null;

  const area = `M${x(0)},${H - padB} L${puntos
    .map((p, i) => `${x(i).toFixed(1)},${y(p.saldo).toFixed(1)}`)
    .join(" L")} L${x(puntos.length - 1)},${H - padB} Z`;

  // La banda: el contorno del techo de ida y el del piso de vuelta, cerrado.
  // Mismo truco que `area`, pero entre dos curvas en vez de contra el piso
  // del gráfico.
  const bandaPath = banda
    ? `M${banda.techo.puntos.map((p, i) => `${x(i).toFixed(1)},${y(p.saldo).toFixed(1)}`).join(" L")} L${banda.piso.puntos
        .map((p, i) => ({ p, i }))
        .reverse()
        .map(({ p, i }) => `${x(i).toFixed(1)},${y(p.saldo).toFixed(1)}`)
        .join(" L")} Z`
    : null;

  const yReserva = y(reservaMinima);
  const iCruce = cruce ? puntos.findIndex((p) => p.fecha === cruce) : -1;

  // Cuántas fechas entran sin pisarse. Una etiqueta como "28 ago" mide unos
  // 40px; con 56 de paso quedan separadas y legibles. En un teléfono salen
  // tres o cuatro, que es lo que se puede leer ahí.
  const cabenEtiquetas = Math.max(2, Math.floor((W - padL - padR) / 56));
  const paso = Math.max(1, Math.ceil((puntos.length - 1) / (cabenEtiquetas - 1)));

  /*
   * Sin nada que proyectar, no se dibuja una proyección.
   *
   * Con cero movimientos y cero reserva, la curva es una línea recta en cero
   * con una etiqueta que dice "Tu reserva · ₲ 0". No comunica nada y parece
   * un gráfico roto — que es exactamente cómo lo leyó una clienta: "no se
   * mueve por nada".
   *
   * Un gráfico vacío es peor que ningún gráfico: el vacío se explica, el
   * gráfico plano se interpreta como una falla del producto.
   */
  const sinNadaQueProyectar =
    reservaMinima === 0 && puntos.every((p) => p.saldo === 0);

  if (sinNadaQueProyectar) {
    return (
      <p className="empty-note">
        Todavía no hay movimientos con los que proyectar. En cuanto cargues el
        primero —o EOS lea un aviso de tu banco— acá vas a ver cómo evoluciona tu
        saldo día por día.
      </p>
    );
  }

  return (
    <div className="tray-caja" ref={contenedor}>
    <svg className="tray-svg" width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img"
      aria-label="Saldo proyectado para los próximos 45 días">
      <defs>
        <linearGradient id="trayGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#1656bd" stopOpacity="0.20" />
          <stop offset="100%" stopColor="#1656bd" stopOpacity="0" />
        </linearGradient>
      </defs>

      {/* La franja de abajo es "por debajo de tu reserva": el territorio que
          EOS promete que no vas a pisar sin enterarte antes. */}
      <rect
        className="tray-zona"
        x={padL}
        y={yReserva}
        width={W - padL - padR}
        height={Math.max(0, H - padB - yReserva)}
      />
      <line className="tray-reserva" x1={padL} y1={yReserva} x2={W - padR} y2={yReserva} />
      <text className="tray-reserva-label" x={padL + 4} y={yReserva - 5}>
        Tu reserva · {fmt(reservaMinima)}
      </text>

      {bandaPath && <path className="tray-banda" d={bandaPath} />}
      <path className="tray-area" d={area} />
      <path className="tray-linea" d={linea} />
      {lineaHipotetica && <path className="tray-linea-hipotetica" d={lineaHipotetica} />}

      {iCruce >= 0 && (
        <>
          <line className="tray-cruce" x1={x(iCruce)} y1={padT} x2={x(iCruce)} y2={H - padB} />
          <circle className="tray-punto-cruce" cx={x(iCruce)} cy={y(puntos[iCruce].piso)} r={5} />
          <text
            className="tray-cruce-label"
            x={Math.min(x(iCruce) + 6, W - padR - 60)}
            y={padT + 10}
          >
            {formatearDiaMes(cruce as string)}
          </text>
        </>
      )}

      <circle className="tray-hoy" cx={x(0)} cy={y(puntos[0].saldo)} r={4} />

      {puntos.map((p, i) =>
        i % paso === 0 || i === puntos.length - 1 ? (
          <text
            key={p.fecha}
            className="axis-label"
            x={x(i)}
            y={H - 8}
            // La primera y la última se anclan a su borde: centradas se salen
            // del recuadro y el navegador las recorta a la mitad.
            textAnchor={i === 0 ? "start" : i === puntos.length - 1 ? "end" : "middle"}
          >
            {formatearDiaMes(p.fecha)}
          </text>
        ) : null,
      )}
    </svg>
    </div>
  );
}

const MESES_CORTOS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "set", "oct", "nov", "dic"];

/**
 * "28 ago" sin pasar por `new Date`.
 *
 * `new Date("2026-08-28")` es medianoche UTC: formateado en la zona de
 * Paraguay muestra el 27. Un día de corrimiento en el día del aprieto es
 * exactamente el error que hace que nadie vuelva a confiar en el aviso.
 */
function formatearDiaMes(iso: string): string {
  const dia = Number(iso.slice(8, 10));
  const mes = Number(iso.slice(5, 7));
  if (!dia || !mes || mes < 1 || mes > 12) return iso;
  return `${dia} ${MESES_CORTOS[mes - 1]}`;
}
