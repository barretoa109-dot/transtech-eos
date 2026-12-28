"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  Lock,
  Pencil,
  RefreshCw,
  Trash2,
  Wallet,
} from "lucide-react";

import { useLocale, useTranslations } from "use-intl";

import { diaMesCorto } from "@/lib/eos/fecha-corta";
import { DESTINOS } from "@/lib/finanzas/destinos";
import { simboloDe } from "@/lib/finanzas/monedas";

/*
  El bloque financiero personal vivía en Dashboard y esta pantalla era una
  entrada y una lista. El material estaba al lado, en otra sección: por eso
  Personal se sentía pobre. Acá se reúne todo lo que es de la persona.
*/
import ComoVenis from "./ComoVenis";
import FinanzasPanel from "./FinanzasPanel";
import FinanzasPulso, { FinanzasPuedoComprar } from "./FinanzasPulso";
import TuImpacto from "./TuImpacto";
import FinanzasSetup from "./FinanzasSetup";
import FinanzasTrayectoria from "./FinanzasTrayectoria";
import FinanzasCalendario from "./FinanzasCalendario";
import FinanzasPresupuesto from "./FinanzasPresupuesto";
import FinanzasDestino from "./FinanzasDestino";
import FinanzasCategoriasResumen from "./FinanzasCategoriasResumen";
import FinanzasCuentas from "./FinanzasCuentas";
import FinanzasDeudas from "./FinanzasDeudas";
import FinanzasPlanDeudas from "./FinanzasPlanDeudas";
import FinanzasTarjetas from "./FinanzasTarjetas";
import FinanzasFondo from "./FinanzasFondo";
import FinanzasObjetivos from "./FinanzasObjetivos";
import FinanzasPatrimonio from "./FinanzasPatrimonio";
import FinanzasInforme from "./FinanzasInforme";
import FinanzasImpacto from "./FinanzasImpacto";
import FinanzasProgreso from "./FinanzasProgreso";
import { useFormato } from "./regional/ProveedorRegional";
import TextosDeSeccion from "./regional/TextosDeSeccion";
import { useCategoria } from "./regional/useCategoria";
import { useErrores } from "./regional/useErrores";

/**
 * Personal: las finanzas de la persona, completas y en un solo lugar.
 *
 * ============================================================
 * PARA QUIÉN ES ESTA PANTALLA
 * ============================================================
 *
 * EOS no es sólo para quien tiene un negocio. Alguien en relación de
 * dependencia no tiene ventas, ni stock, ni proveedores: tiene el combustible,
 * el almuerzo, el alquiler y el sueldo. Negocio no le sirve.
 *
 * ============================================================
 * POR QUÉ SE SENTÍA POBRE, Y NO ERA POR FALTA DE FUNCIONES
 * ============================================================
 *
 * Nació siendo un campo de texto y una lista, con el argumento de que "todo el
 * motor ya existía y sólo faltaba dónde escribir la línea". Era cierto a
 * medias: el motor existía, pero lo que ese motor produce —el panel de "¿estoy
 * bien?", la trayectoria del saldo, en qué se fue la plata, las deudas, el
 * informe— se mostraba en DASHBOARD, al lado de los indicadores del negocio.
 *
 * Así que quien entraba a Personal a ver cómo estaba encontraba un formulario,
 * y quien entraba a Dashboard a ver su negocio encontraba primero sus finanzas
 * personales. Las dos pantallas contestaban la pregunta de la otra.
 *
 * Desde la v136 la plata está separada de verdad en la base; esto es la misma
 * separación en la pantalla. Acá va todo lo de la persona, en el orden en que
 * se hacen las preguntas: ¿estoy bien? → anotar → cómo vengo → qué se viene →
 * en qué se me fue → cuánto tengo → a quién le debo → el papel → el detalle.
 *
 * ============================================================
 * UNA LÍNEA, SIN FORMULARIO
 * ============================================================
 *
 * Se escribe como se cuenta: "gasté 50 mil en nafta", "cobré el sueldo
 * 3.500.000". Nada de elegir tipo, categoría, fecha y moneda en cuatro
 * controles antes de poder guardar. Un registro de gastos que cuesta cuatro
 * campos se abandona en tres días, y un registro abandonado no es un registro
 * incompleto: es un panel que miente sobre lo que hay.
 *
 * A cambio de no pedir confirmación, la pantalla devuelve lo que EOS entendió
 * —"Salió ₲ 50.000 — nafta"— en el momento, cuando la persona todavía se
 * acuerda de cuánto gastó. Ése es el mecanismo de corrección, y por eso el
 * aviso se queda hasta que carga la siguiente.
 */

type Movimiento = {
  id: string;
  tipo: "ingreso" | "gasto";
  monto: number;
  moneda: string;
  descripcion: string;
  fecha: string;
  origen: string;
  categoria: string;
  etiqueta: string;
  editable: boolean;
  /** La categoría se puede decir aunque el monto no: también para los del correo. */
  categoriaEditable: boolean;
};

type Total = { moneda: string; entro: number; salio: number; balance: number };

const VENTANAS = ["semana", "mes", "trimestre"] as const;

/** Cada parte de las secciones de Personal. Los nombres y las explicaciones viven en `espacios.ts`. */
export type Subarea =
  | "estoy"
  | "comprar"
  | "presupuesto"
  | "fue"
  | "movimientos"
  | "categorias"
  | "impacto"
  | "progreso"
  | "balance"
  | "curva"
  | "calendario"
  | "cuentas"
  | "patrimonio"
  | "deudas"
  | "tarjetas"
  | "fondo"
  | "objetivos"
  | "base";

/**
 * Qué decir cuando una subpestaña queda en blanco.
 *
 * Varias tarjetas se callan solas cuando no tienen nada que decir, a
 * propósito: así una cuenta nueva no ve cajas vacías. Pero cuando una
 * subpestaña tiene una sola tarjeta y esa se calla, no queda nada, y una
 * pantalla vacía se lee como algo roto. Esto dice qué va a aparecer ahí y
 * cómo llegar (`personal.vacio` en los textos). Las subpestañas que siempre
 * muestran algo no están.
 */
const CON_VACIO = [
  "estoy",
  "presupuesto",
  "fue",
  "curva",
  "calendario",
  "cuentas",
  "patrimonio",
  "deudas",
  "tarjetas",
  "fondo",
  "objetivos",
  "categorias",
] as const satisfies readonly Subarea[];

// Valor del desplegable de categoría que abre el cuadro para escribir una propia.
const NUEVA_CATEGORIA = "__nueva__";

/**
 * Lo que "Lo que viene", "Lo que debo" y "Lo que quiero" muestran mientras
 * no haya Constitución Financiera — en vez de la pestaña completamente en
 * blanco que dejaban sus tarjetas, todas calladas a la vez.
 *
 * Antes era una tarjeta chica con el texto "tocá Configurar mis finanzas en
 * Ajustes de Personal" sin ningún botón de verdad — se leía como roto, no
 * como una pestaña que todavía no tiene con qué trabajar. Ahora reusa el
 * mismo `.neg-empty-state` de "Todavía no anotaste nada" (abajo, en
 * "Cuánto me queda") y suma un botón real que lleva directo a Ajustes.
 */
function AvisoSinConfigurar({ texto, onConfigurar }: { texto: string; onConfigurar?: () => void }) {
  const t = useTranslations("finanzas.personal.sin_partida");
  return (
    <div className="neg-empty-state">
      <Wallet size={28} />
      <strong>{t("titulo")}</strong>
      <p>{texto}</p>
      {onConfigurar && (
        <button type="button" className="reco-btn" onClick={onConfigurar}>
          {t("configurar")}
        </button>
      )}
    </div>
  );
}

type GastosViewProps = {
  /** Qué parte mostrar. La elige la sección, que también dibuja el título y las pestañas. */
  parte: Subarea;
  /** Ir a otra parte, de esta sección o de otra. */
  onIrAParte: (parte: Subarea) => void;
  /** Abre la hoja para anotar un gasto o un ingreso. */
  onAnotar?: () => void;
};

export default function GastosView(props: GastosViewProps) {
  return (
    <TextosDeSeccion archivo="finanzas">
      <Personal {...props} />
    </TextosDeSeccion>
  );
}

function Personal({ parte: subarea, onIrAParte, onAnotar }: GastosViewProps) {
  const t = useTranslations("finanzas.personal");
  const tc = useTranslations("common");
  const idioma = useLocale();
  const { dinero } = useFormato();
  const categoria = useCategoria();
  const { delServidor } = useErrores();
  const [movimientos, setMovimientos] = useState<Movimiento[]>([]);
  const [totales, setTotales] = useState<Total[]>([]);
  const [ventana, setVentana] = useState<"semana" | "mes" | "trimestre">("mes");
  // Destino por el que se filtra la lista de movimientos, si se llegó desde "En qué se fue".
  const [filtroDestino, setFiltroDestino] = useState<{ clave: string; etiqueta: string } | null>(null);
  /**
   * Sube cuando algo cambia lo que las tarjetas calculan (un movimiento, los
   * datos base). La `key` de cada una las vuelve a leer.
   */
  const [versionPanel, setVersionPanel] = useState(0);
  const [editandoBase, setEditandoBase] = useState(false);
  const [cargando, setCargando] = useState(true);
  const [nuncaCargo, setNuncaCargo] = useState(true);
  const [error, setError] = useState("");

  const configurar = () => onIrAParte("base");

  /** Qué fila está abierta para editar. Una sola por vez. */
  const [editando, setEditando] = useState<string | null>(null);

  /**
   * Si la Constitución Financiera ya está configurada. `null` mientras no se
   * sabe todavía (recién montó). La usan "Lo que viene", "Lo que debo" y
   * "Lo que quiero" para no quedar completamente en blanco — ver el
   * comentario en `FinanzasPanel`.
   */
  const [finanzasConfigurada, setFinanzasConfigurada] = useState<boolean | null>(null);
  /** Ni datos base ni saldo en sus cuentas: recién ahí no hay de dónde proyectar. */
  const [sinPuntoDePartida, setSinPuntoDePartida] = useState(false);

  /*
   * Si "Tengo y debo" ya tiene tarjetas o deudas cargadas. El aviso de "no hay
   * nada" va solo cuando de verdad no hay nada: el chat carga tarjetas y deudas
   * sin pasar por la configuración, y el 29/09/2026 ese aviso tapaba una
   * tarjeta con cinco compras guardadas.
   */
  const [hayTarjetas, setHayTarjetas] = useState(false);
  const [hayDeudas, setHayDeudas] = useState(false);

  /** Decide si una proyección se muestra o si va el aviso de por dónde empezar. */
  useEffect(() => {
    let vigente = true;
    fetch("/api/finanzas/estado", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((datos) => {
        if (!vigente || !datos) return;
        setFinanzasConfigurada(datos.configurado === true && !datos.desde_cuentas);
        setSinPuntoDePartida(datos.configurado === false);
      })
      .catch(() => undefined);
    return () => {
      vigente = false;
    };
  }, [versionPanel]);

  const cargar = useCallback(() => {
    setCargando(true);
    setError("");
    return fetch(`/api/finanzas/diario?ventana=${ventana}`, { cache: "no-store" })
      .then(async (respuesta) => {
        const datos = await respuesta.json().catch(() => null);
        if (!respuesta.ok) throw new Error(delServidor(datos?.error, t("no_cargo")));
        setMovimientos(Array.isArray(datos?.movimientos) ? datos.movimientos : []);
        setTotales(Array.isArray(datos?.totales) ? datos.totales : []);
      })
      .catch((err) =>
        setError(err instanceof Error ? err.message : t("no_cargo")),
      )
      .finally(() => {
        setCargando(false);
        setNuncaCargo(false);
      });
  }, [ventana, delServidor, t]);

  useEffect(() => {
    const timer = window.setTimeout(() => void cargar(), 0);
    return () => window.clearTimeout(timer);
  }, [cargar]);

  /*
   * Corregir la categoría a mano.
   *
   * EOS infiere el destino de la descripción y NO le pide a nadie que
   * etiquete: eso es trabajo que existe para no delegar. Pero las reglas son
   * deliberadamente estrechas —antes "sin reconocer" que una mentira— y eso
   * sólo es vivible si quien mira puede decir cuál era. La corrección se
   * guarda en la fila y manda sobre la inferencia de ahí en adelante.
   */
  async function recategorizar(m: Movimiento, clave: string) {
    // Optimista: el desplegable ya se movió y volver atrás para luego
    // avanzar de nuevo se ve como un parpadeo roto.
    setMovimientos((previos) =>
      previos.map((x) => (x.id === m.id ? { ...x, categoria: clave } : x)),
    );

    const respuesta = await fetch(`/api/finanzas/diario/${m.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ categoria: clave === "otros" ? "" : clave }),
    });

    if (!respuesta.ok) {
      const datos = await respuesta.json().catch(() => null);
      setError(delServidor(datos?.error, t("no_categoria")));
    }

    await cargar();
  }

  /**
   * Editar un movimiento entero, no sólo su categoría.
   *
   * ============================================================
   * LO QUE LA PANTALLA NO DEJABA HACER
   * ============================================================
   *
   * `PATCH /api/finanzas/diario/[id]` acepta tipo, monto, descripción,
   * fecha, moneda y categoría desde siempre. De todo eso, esta pantalla
   * exponía UNA: el desplegable de categoría. Lo demás sólo se podía
   * arreglar borrando la fila y volviéndola a cargar.
   *
   * Una usuaria lo dijo así: "no puede modificar nada". Tenía razón —y el
   * agujero no estaba en el servidor, que sabía hacerlo, sino en que nadie
   * se lo pedía.
   *
   * El monto es el campo que más se corrige, porque es el que EOS entiende
   * mal cuando el número se dicta: 800.000 donde se dijo 80.000. Desde el
   * chat eso ya se arregla con CORREGIR_MOVIMIENTO (v148); desde acá, hasta
   * hoy, no.
   */
  async function guardarEdicion(m: Movimiento, cambios: Record<string, unknown>) {
    const respuesta = await fetch(`/api/finanzas/diario/${m.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(cambios),
    });

    if (!respuesta.ok) {
      const datos = await respuesta.json().catch(() => null);
      setError(delServidor(datos?.error, t("no_cambio")));
      return false;
    }

    setEditando(null);
    await cargar();
    // El panel de arriba y las tarjetas de la pestaña también cambian con este
    // movimiento: sin esto, el saldo seguía igual hasta recargar la página.
    setVersionPanel((v) => v + 1);
    return true;
  }

  async function borrar(m: Movimiento) {
    const respuesta = await fetch(`/api/finanzas/diario/${m.id}`, { method: "DELETE" });

    if (!respuesta.ok) {
      const datos = await respuesta.json().catch(() => null);
      setError(delServidor(datos?.error, t("no_borro")));
      return;
    }

    await cargar();
    // El panel de arriba y las tarjetas de la pestaña también cambian con este
    // movimiento: sin esto, el saldo seguía igual hasta recargar la página.
    setVersionPanel((v) => v + 1);
  }

  /*
    La moneda del panel sale de los totales que ya trae el diario: es la del
    movimiento más reciente, que en la práctica es la que usa la persona. Si
    todavía no hay ninguno, guaraníes.
  */
  const monedaPrincipal = totales[0]?.moneda ?? "PYG";

  const conVacio = CON_VACIO.find((p) => p === subarea);

  if (cargando && nuncaCargo) {
    return (
      <div className="neg-loading" role="status">
        <span /> {t("cargando")}
      </div>
    );
  }

  return (
    <div className="gastos">
      <div className="sec-contenido" key={versionPanel}>
      {subarea === "estoy" && (
        <>
          <FinanzasPanel sinAjustes onConfiguradoChange={setFinanzasConfigurada} />
          <FinanzasPulso moneda={monedaPrincipal} conEscenario={false} />
          <ComoVenis />
          <TuImpacto />
        </>
      )}

      {subarea === "comprar" &&
        (sinPuntoDePartida ? (
          <AvisoSinConfigurar
            texto={t("sin_partida.comprar")}
            onConfigurar={configurar}
          />
        ) : (
          <FinanzasPuedoComprar moneda={monedaPrincipal} />
        ))}

      {subarea === "presupuesto" && (
        <>
          {/*
            El presupuesto primero: "cuánto puedo gastar" es la pregunta de
            todos los días y "cómo viene el saldo" la de cada tanto. Y el
            presupuesto da la conclusión —vas a cerrar por encima o por
            debajo— que el resumen de abajo después respalda.
          */}
          <FinanzasPresupuesto moneda={monedaPrincipal} />
          <div className="card">
            <div className="neg-section-heading">
              <div>
                <div className="card-title">{t("como_venis")}</div>
                <div className="card-sub">{t("como_venis_sub")}</div>
              </div>
            </div>

        <div className="neg-ventanas" role="group" aria-label={t("periodo")}>
          {VENTANAS.map((clave) => (
            <button
              key={clave}
              type="button"
              className={`chip${ventana === clave ? " active" : ""}`}
              aria-pressed={ventana === clave}
              onClick={() => setVentana(clave)}
            >
              {t(`ventanas.${clave}`)}
            </button>
          ))}
        </div>

        {/*
          Un bloque por moneda, nunca una suma sola: guaraníes más dólares no
          dan nada. La regla no se relaja porque acá el usuario sea una persona
          y no un comercio.
        */}
        {totales.length === 0 ? (
          <div className="neg-empty-state">
            <Wallet size={28} />
            <strong>{t("nada_periodo")}</strong>
            <p>{t("nada_periodo_sub")}</p>
          </div>
        ) : (
          totales.map((total) => (
            <section className="neg-margin-group" key={total.moneda}>
              <header>
                <strong>{total.moneda}</strong>
              </header>
              <div className="neg-metricas">
                <div className="neg-metrica is-good">
                  <span>{t("entro")}</span>
                  <strong>{dinero(total.entro, total.moneda)}</strong>
                </div>
                <div className="neg-metrica is-danger">
                  <span>{t("salio")}</span>
                  <strong>{dinero(total.salio, total.moneda)}</strong>
                </div>
                <div className={`neg-metrica ${total.balance < 0 ? "is-danger" : "is-good"}`}>
                  <span>{t("balance")}</span>
                  <strong>{dinero(total.balance, total.moneda)}</strong>
                </div>
              </div>
            </section>
          ))
        )}
          </div>
        </>
      )}

      {/*
        El reparto.
        ============================================================

        Cada tarjeta se calla sola cuando no tiene nada que decir, así que
        quien recién empieza no ve cajas vacías dentro de las pestañas.

        Los hallazgos y el score del pulso salen del MISMO motor que usa el
        negocio (`lib/kpi/anomalias.ts` y `lib/kpi/score.ts`). Dos formas de
        decidir qué es grave habrían divergido en un mes, y la misma persona
        vería un criterio en su empresa y otro en su vida.
      */}

      {/*
        La curva contesta cuánto va a haber; el calendario, qué va a pasar.
        Van en la misma pestaña, una al lado de la otra: alguien que ve la
        línea bajar el 25 tiene el porqué a un toque.
      */}
      {(subarea === "curva" || subarea === "calendario") && sinPuntoDePartida && (
        <AvisoSinConfigurar
          texto={t("sin_partida.proyectar")}
          onConfigurar={configurar}
        />
      )}
      {subarea === "curva" && <FinanzasTrayectoria />}
      {subarea === "calendario" && <FinanzasCalendario moneda={monedaPrincipal} />}

      {/*
        "¿Cuánto tengo?" son las cuentas y el patrimonio: la primera es la
        plata que puede tocar hoy, el segundo es todo lo que tiene menos lo
        que debe.

        Cuentas no se gatea: FinanzasCuentas ya trae su propio pedido inicial
        ("decile a EOS dónde tenés plata") sin depender de la Constitución.
        Patrimonio, en cambio, quedaba en blanco del todo sin configurar —el
        componente se calla con `null` y nadie decía por qué.
      */}
      {subarea === "cuentas" && <FinanzasCuentas moneda={monedaPrincipal} />}
      {subarea === "patrimonio" && finanzasConfigurada === false && (
        <AvisoSinConfigurar
          texto={t("sin_partida.patrimonio")}
          onConfigurar={configurar}
        />
      )}
      {subarea === "patrimonio" && <FinanzasPatrimonio moneda={monedaPrincipal} />}

      {/*
        Las deudas: a quién le debe y en qué orden pagar, juntas porque el
        plan ordena lo que ya se debe. Las tarjetas aparte: son una deuda con
        calendario propio.
      */}
      {((subarea === "deudas" && !hayDeudas) || (subarea === "tarjetas" && !hayTarjetas)) &&
        finanzasConfigurada === false && (
        <AvisoSinConfigurar
          texto={t("sin_partida.deudas")}
          onConfigurar={configurar}
        />
      )}
      {subarea === "deudas" && (
        <>
          <FinanzasDeudas onHayDatos={setHayDeudas} />
          <FinanzasPlanDeudas moneda={monedaPrincipal} onIrATarjetas={() => onIrAParte("tarjetas")} />
        </>
      )}
      {subarea === "tarjetas" && <FinanzasTarjetas moneda={monedaPrincipal} onHayDatos={setHayTarjetas} />}

      {/*
        El fondo va primero porque sostiene a los objetivos: juntar para un
        terreno sin colchón termina en gastar el terreno la primera vez que
        algo sale mal.
      */}
      {(subarea === "fondo" || subarea === "objetivos") && finanzasConfigurada === false && (
        <AvisoSinConfigurar
          texto={t("sin_partida.objetivos")}
          onConfigurar={configurar}
        />
      )}
      {subarea === "fondo" && <FinanzasFondo moneda={monedaPrincipal} />}
      {subarea === "objetivos" && <FinanzasObjetivos moneda={monedaPrincipal} />}

      {/*
        Ajustes: lo que se configura una vez. Antes vivía apilado arriba del
        panel de "¿estoy bien?". Cuando algo de acá cambia lo que el panel
        calcula, `versionPanel` lo vuelve a leer.
      */}
      {subarea === "base" &&
        (editandoBase ? (
          <FinanzasSetup
            onListo={() => {
              setEditandoBase(false);
              setVersionPanel((v) => v + 1);
            }}
            onCancelar={() => setEditandoBase(false)}
          />
        ) : (
          <div className="card">
            <div className="card-title">{t("base.titulo")}</div>
            <p className="prose">
              {finanzasConfigurada === false
                ? t("base.falta")
                : t("base.esta")}
            </p>
            <button type="button" className="reco-btn" style={{ marginTop: 12 }} onClick={() => setEditandoBase(true)}>
              {finanzasConfigurada === false ? t("sin_partida.configurar") : t("base.revisar")}
            </button>
          </div>
        ))}


      {/*
        "¿En qué se fue?" en tres partes de "Mi mes": el desglose por destino,
        el papel para el contador y la lista renglón por renglón.
      */}
      {subarea === "fue" && (
        <FinanzasDestino
          onRevisarPorClasificar={() => {
            setFiltroDestino(null);
            onIrAParte("movimientos");
          }}
          onVerDestino={(clave, etiqueta) => {
            setFiltroDestino({ clave, etiqueta });
            onIrAParte("movimientos");
          }}
        />
      )}
      {subarea === "impacto" && <FinanzasImpacto />}
      {subarea === "progreso" && <FinanzasProgreso />}
      {subarea === "balance" && <FinanzasInforme />}

      {/*
        Categorías: el mapa completo, no solo el top del mes que ya se ve en
        "En qué se fue". Por clasificar y Lo que EOS aprendió se reusan tal
        cual de "Movimientos" — mismos componentes, mismo estado
        (`movimientos`, ya cargado para esa pestaña), para no duplicar la
        lógica de corregir una categoría.
      */}
      {subarea === "categorias" && (
        <>
          <PorClasificar
            movimientos={movimientos.filter((m) => m.categoria === "otros")}
            opciones={DESTINOS.filter((d) => d.clave !== "otros")}
            onElegir={(m, valor) => void recategorizar(m, valor)}
          />
          <FinanzasCategoriasResumen />
          <ReglasAprendidas />
        </>
      )}

      {subarea === "movimientos" && (
        <>
          <div className="card">
            <div className="neg-section-heading">
              <div>
                <div className="card-title">{t("lista.titulo")}</div>
                <div className="card-sub">
                  {t("lista.sub")}
                </div>
              </div>
              <button type="button" className="chip" onClick={() => void cargar()}>
                <RefreshCw size={13} /> {tc("acciones.actualizar")}
              </button>
            </div>

            {/*
              El mismo período que "Cómo venís": antes se elegía allá y esta
              lista lo seguía sin decirlo. Acá se ve y se cambia.
            */}
            <div className="neg-ventanas" role="group" aria-label={t("lista.periodo")}>
              {VENTANAS.map((clave) => (
                <button
                  key={clave}
                  type="button"
                  className={`chip${ventana === clave ? " active" : ""}`}
                  aria-pressed={ventana === clave}
                  onClick={() => setVentana(clave)}
                >
                  {t(`ventanas.${clave}`)}
                </button>
              ))}
            </div>

            {error && (
              <p className="neg-error" role="alert">
                <AlertCircle size={14} /> {error}
              </p>
            )}

            {filtroDestino && (
              <div className="dest-pendiente" role="status">
                <span>
                  {t.rich("lista.solo", { categoria: categoria(filtroDestino.clave, filtroDestino.etiqueta), b: (x) => <strong>{x}</strong> })}
                </span>
                <button type="button" className="chip" onClick={() => setFiltroDestino(null)}>
                  {tc("acciones.ver_todos")}
                </button>
              </div>
            )}

            <PorClasificar
              movimientos={movimientos.filter((m) => m.categoria === "otros")}
              opciones={DESTINOS.filter((d) => d.clave !== "otros")}
              onElegir={(m, valor) => void recategorizar(m, valor)}
            />
            <ReglasAprendidas />

            {movimientos.length === 0 ? (
              <div className="neg-empty-state">
                <Wallet size={28} />
                <strong>{t("lista.vacia")}</strong>
                <p>{t("lista.vacia_sub")}</p>
              </div>
            ) : (
              (filtroDestino ? movimientos.filter((m) => m.categoria === filtroDestino.clave) : movimientos).map((m) => (
                <div className="neg-fila" key={m.id}>
                  <span className={`gastos-signo ${m.tipo}`} aria-hidden="true">
                    {m.tipo === "ingreso" ? <ArrowUpRight size={15} /> : <ArrowDownLeft size={15} />}
                  </span>

                  <div className="neg-fila-texto">
                    <strong>{m.descripcion || tc("estados.sin_detalle")}</strong>
                    <small>
                      {diaMesCorto(m.fecha, idioma)}
                      {!m.editable && ` · ${categoria(m.categoria, m.etiqueta)} · ${t("lista.de_otra_parte")}`}
                    </small>

                    {m.categoriaEditable && (
                      <select
                        className="neg-input gastos-categoria"
                        value={m.categoria}
                        aria-label={t("lista.categoria_de", { movimiento: m.descripcion })}
                        onChange={(e) => {
                          if (e.target.value !== NUEVA_CATEGORIA) {
                            void recategorizar(m, e.target.value);
                            return;
                          }
                          // Una categoría propia viaja con el texto que escribió la
                          // persona, con sus tildes. La clave normalizada sólo agrupa.
                          const texto = window.prompt(t("categoria.como_se_llama"));
                          if (texto?.trim()) void recategorizar(m, texto.trim());
                        }}
                      >
                        {DESTINOS.map((d) => (
                          <option key={d.clave} value={d.clave}>
                            {categoria(d.clave, d.etiqueta)}
                          </option>
                        ))}
                        {!DESTINOS.some((d) => d.clave === m.categoria) && (
                          <option value={m.categoria}>{categoria(m.categoria, m.etiqueta)}</option>
                        )}
                        <option value={NUEVA_CATEGORIA}>{t("categoria.nueva")}</option>
                      </select>
                    )}
                  </div>

                  {/*
                    Una devolución es un gasto de monto NEGATIVO (v141), y así es
                    como resta sola en las veintitrés consultas que suman gastos.
                    Acá hay que deshacer ese truco: "− ₲ -200.000" no lo entiende
                    nadie. Se muestra con el signo que corresponde y el monto en
                    positivo, que es lo que la persona vio en su cuenta.
                  */}
                  <span className={`neg-fila-monto ${m.monto < 0 ? "ingreso" : m.tipo}`}>
                    {m.tipo === "ingreso" || m.monto < 0 ? "+" : "−"}{" "}
                    {dinero(Math.abs(m.monto), m.moneda)}
                  </span>

                  {m.editable ? (
                    <>
                      {/*
                        Editar va ANTES de borrar, y no es orden alfabético:
                        hasta hoy borrar era la única forma de arreglar un
                        monto mal anotado, y quien aprendió ese camino lo
                        sigue usando si el otro no está primero.
                      */}
                      <button
                        type="button"
                        className="chip"
                        aria-label={t("lista.editar", { movimiento: m.descripcion })}
                        onClick={() => setEditando(editando === m.id ? null : m.id)}
                      >
                        <Pencil size={13} />
                      </button>

                      <button
                        type="button"
                        className="chip"
                        aria-label={t("lista.borrar", { movimiento: m.descripcion })}
                        onClick={() => void borrar(m)}
                      >
                        <Trash2 size={13} />
                      </button>
                    </>
                  ) : (
                    /*
                      No se puede borrar desde acá y se dice por qué. Un botón que
                      falla al apretarlo enseña que el sistema está roto; uno que no
                      está, con el motivo al lado, enseña dónde se corrige.
                    */
                    <span className="neg-estado" title={t("lista.donde_nacio")}>
                      <Lock size={12} /> {m.origen === "erp" ? tc("espacios.negocio") : t("lista.buzon")}
                    </span>
                  )}

                  {editando === m.id && (
                    <EditarMovimiento
                      movimiento={m}
                      onCancelar={() => setEditando(null)}
                      onGuardar={(cambios) => guardarEdicion(m, cambios)}
                    />
                  )}
                </div>
              ))
            )}
            </div>
        </>
      )}
      </div>

      {/*
        Lo que se muestra si la subpestaña quedó en blanco. Solo CSS: aparece
        cuando `.sec-contenido` está vacío (`:empty`) y con un momento de
        demora, para no asomar mientras las tarjetas todavía cargan.
      */}
      {conVacio && (
        <div className="card sec-vacio" key={`${subarea}-${versionPanel}`}>
          <div className="card-title">{t("vacio.titulo")}</div>
          <p className="prose">{t(`vacio.${conVacio}`)}</p>
          <p className="prose" style={{ marginTop: 8 }}>
            {finanzasConfigurada === false
              ? t("vacio.contestar")
              : t("vacio.anotar")}
          </p>
          {finanzasConfigurada === false ? (
            <button type="button" className="reco-btn" onClick={configurar}>
              {t("vacio.completar")}
            </button>
          ) : (
            onAnotar && (
              <button type="button" className="reco-btn" onClick={onAnotar}>
                {t("vacio.anotar_uno")}
              </button>
            )
          )}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */

/**
 * Corregir un movimiento sin borrarlo y volverlo a cargar.
 *
 * ============================================================
 * POR QUÉ ES UN FORMULARIO Y NO CAMPOS SUELTOS EN LA FILA
 * ============================================================
 *
 * El desplegable de categoría guarda al soltar, y está bien: elegir de una
 * lista no tiene estados intermedios. Un monto sí los tiene — "8", "80",
 * "800" son todos válidos mientras se escribe— y guardar en cada tecla
 * dejaría en la base tres versiones falsas antes de la buena.
 *
 * Así que el monto, la descripción y la fecha se editan juntos y se guardan
 * cuando la persona lo dice.
 *
 * ============================================================
 * EL SIGNO NO SE EDITA ACÁ
 * ============================================================
 *
 * Una devolución es un gasto de monto NEGATIVO (v141), y así es como resta
 * sola en las veintitrés consultas que suman gastos. Si este formulario
 * dejara escribir el monto con signo, cualquiera podría convertir un gasto en
 * una devolución sin querer.
 *
 * Se edita el valor ABSOLUTO y se le devuelve el signo que la fila ya tenía.
 * Cambiar de gasto a ingreso es otra cosa —y para eso está el desplegable de
 * tipo, que sí es explícito—.
 */
/**
 * Lo que EOS todavía no sabe clasificar, con la respuesta a mano.
 *
 * Una elección por movimiento. Se guarda como regla: los parecidos dejan de
 * caer acá solos. Si no hay nada, no se muestra nada.
 */
function PorClasificar({
  movimientos,
  opciones,
  onElegir,
}: {
  movimientos: Movimiento[];
  opciones: { clave: string; etiqueta: string }[];
  onElegir: (m: Movimiento, valor: string) => void;
}) {
  const t = useTranslations("finanzas.personal");
  const tc = useTranslations("common");
  const idioma = useLocale();
  const { dinero } = useFormato();
  const categoria = useCategoria();

  if (movimientos.length === 0) return null;

  const rapidas = opciones.slice(0, 6);

  return (
    <div className="card por-clasificar" role="region" aria-label={t("clasificar.region")}>
      <div className="card-title">
        {t("clasificar.titulo", { cantidad: movimientos.length })}
      </div>
      <div className="card-sub">{t("clasificar.sub")}</div>

      {movimientos.map((m) => (
        <div className="neg-fila" key={m.id}>
          <div className="neg-fila-texto">
            <strong>{m.descripcion || tc("estados.sin_detalle")}</strong>
            <small>
              {diaMesCorto(m.fecha, idioma)} · {dinero(Math.abs(m.monto), m.moneda)}
            </small>
          </div>

          <div className="neg-ventanas" role="group" aria-label={t("lista.categoria_de", { movimiento: m.descripcion || t("lista.este") })}>
            {rapidas.map((o) => (
              <button key={o.clave} type="button" className="chip" onClick={() => onElegir(m, o.clave)}>
                {categoria(o.clave, o.etiqueta)}
              </button>
            ))}
            <button
              type="button"
              className="chip"
              onClick={() => {
                const texto = window.prompt(t("categoria.como_se_llama"));
                if (texto?.trim()) onElegir(m, texto.trim());
              }}
            >
              {t("categoria.otra")}
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

type ReglaAprendida = { id: string; patron: string; categoria: string };

/**
 * Las correcciones que EOS recuerda. Están para poder olvidar una que salió
 * mal: una regla equivocada se ve en cada movimiento parecido, así que tiene
 * que poder deshacerse desde acá.
 */
function ReglasAprendidas() {
  const t = useTranslations("finanzas.personal.aprendido");
  const categoria = useCategoria();
  const [reglas, setReglas] = useState<ReglaAprendida[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    let vigente = true;
    fetch("/api/finanzas/reglas-categoria", { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<{ reglas: ReglaAprendida[] }>) : Promise.reject(new Error())))
      .then((datos) => {
        if (vigente) setReglas(datos.reglas);
      })
      .catch(() => {
        if (vigente) setError(t("no_cargo"));
      });
    return () => {
      vigente = false;
    };
  }, [t]);

  async function olvidar(id: string) {
    const respuesta = await fetch(`/api/finanzas/reglas-categoria?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (!respuesta.ok) {
      setError(t("no_olvido"));
      return;
    }
    setReglas((previas) => previas.filter((r) => r.id !== id));
  }

  if (reglas.length === 0 && !error) return null;

  return (
    <div className="card">
      <div className="card-title">{t("titulo")}</div>
      <div className="card-sub">{t("sub")}</div>

      {error && (
        <p className="neg-error" role="alert">
          <AlertCircle size={14} /> {error}
        </p>
      )}

      {reglas.map((r) => (
        <div className="neg-fila" key={r.id}>
          <div className="neg-fila-texto">
            <strong>{r.patron}</strong>
            <small>→ {categoria(r.categoria, r.categoria)}</small>
          </div>
          <button type="button" className="chip" onClick={() => void olvidar(r.id)}>
            {t("olvidar")}
          </button>
        </div>
      ))}
    </div>
  );
}

function EditarMovimiento({
  movimiento,
  onCancelar,
  onGuardar,
}: {
  movimiento: Movimiento;
  onCancelar: () => void;
  onGuardar: (cambios: Record<string, unknown>) => Promise<boolean>;
}) {
  const t = useTranslations("finanzas.personal.editar");
  const tc = useTranslations("common");
  const formato = useFormato();
  /*
   * El monto se muestra y se escribe en el formato de la persona: "14.550",
   * con punto de miles. Antes era un campo numérico del navegador, que en
   * español leía "14.550" como 14,55 y guardaba catorce guaraníes.
   */
  const [monto, setMonto] = useState(formato.paraEditar(Math.abs(movimiento.monto), movimiento.moneda));
  const [descripcion, setDescripcion] = useState(movimiento.descripcion);
  const [fecha, setFecha] = useState(movimiento.fecha.slice(0, 10));
  const [tipo, setTipo] = useState<"ingreso" | "gasto">(movimiento.tipo);
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState("");

  /** Era una devolución: el monto guardado es negativo y así tiene que seguir. */
  const esDevolucion = movimiento.monto < 0;

  async function guardar() {
    const valor = formato.leerDinero(monto.replace(/[^\d.,]/g, ""), movimiento.moneda);

    if (valor === null || valor <= 0) {
      setAviso(t("numeros", { ejemplo: formato.numero(14550) }));
      return;
    }

    setAviso("");
    setGuardando(true);

    await onGuardar({
      tipo,
      monto: esDevolucion ? -Math.abs(valor) : Math.abs(valor),
      descripcion: descripcion.trim(),
      fecha,
    });

    setGuardando(false);
  }

  return (
    <div className="fila-editor">
      {/* Cada campo con su nombre: sin eso no se sabía cuál era el monto. */}
      <div className="fila-editor-campos">
        <label className="fila-editor-campo">
          <span>{t("en_que")}</span>
          <input
            className="neg-input"
            value={descripcion}
            maxLength={200}
            autoFocus
            placeholder={t("ejemplo")}
            onChange={(e) => setDescripcion(e.target.value)}
          />
        </label>

        <label className="fila-editor-campo is-corto">
          <span>{t("monto", { simbolo: simboloDe(movimiento.moneda) })}</span>
          <input
            className="neg-input"
            inputMode="decimal"
            value={monto}
            placeholder={formato.numero(14550)}
            title={t("sin_signo")}
            onChange={(e) => setMonto(e.target.value)}
          />
        </label>

        <label className="fila-editor-campo is-corto">
          <span>{t("fecha")}</span>
          <input className="neg-input" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
        </label>

        {/*
          El tipo se puede cambiar, y hace falta: "cobré" e "invertí" se
          parecen lo suficiente como para que EOS equivoque el signo, y un
          gasto contado como ingreso mueve el disponible al doble para el lado
          que no es.

          Una devolución no aparece: no es un tipo, es un gasto negativo, y
          convertirla desde acá sería cambiar dos cosas con un solo clic.
        */}
        {!esDevolucion && (
          <label className="fila-editor-campo is-corto">
            <span>{t("tipo")}</span>
            <select
              className="neg-input"
              value={tipo}
              onChange={(e) => setTipo(e.target.value as "ingreso" | "gasto")}
            >
              <option value="gasto">{tc("movimiento.gasto")}</option>
              <option value="ingreso">{tc("movimiento.ingreso")}</option>
            </select>
          </label>
        )}
      </div>

      {aviso && <p className="neg-error" role="alert">{aviso}</p>}

      {/* La misma clase que usa el editor de productos: dos botones en fila. */}
      <div className="anular-acciones">
        <button type="button" className="chip active" disabled={guardando} onClick={() => void guardar()}>
          {guardando ? tc("acciones.guardando") : tc("acciones.guardar")}
        </button>
        <button type="button" className="chip" onClick={onCancelar}>
          {tc("acciones.cancelar")}
        </button>
      </div>
    </div>
  );
}
