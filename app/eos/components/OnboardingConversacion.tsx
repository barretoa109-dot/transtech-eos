"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Columns2,
  Landmark,
  Loader2,
  PiggyBank,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Trash2,
} from "lucide-react";
import { useTranslations } from "use-intl";

import FinanzasBuzon from "./FinanzasBuzon";
import SelectorIdioma from "./SelectorIdioma";
import { createClient } from "@/lib/supabase/client";
import {
  aTextoEditable,
  DatoIncompleto,
  cuentasParaGuardar,
  fijosParaGuardar,
  leerMontoEscrito,
  type CuentaEscrita as Cuenta,
  type FijoEscrito as Fijo,
} from "@/lib/eos/onboarding-datos";
import { RUBROS } from "@/lib/eos/rubros";
import { frase } from "@/lib/regional/frases";
import { useFormato } from "./regional/ProveedorRegional";
import TextosDeSeccion from "./regional/TextosDeSeccion";
import { useErrores } from "./regional/useErrores";
import { useFrases } from "./regional/useFrases";

/**
 * La conversación fundacional.
 *
 * La hoja de ruta la define por su cierre, no por sus preguntas: "una sola
 * conversación que termina en «ya no tenés que contarme nada más»".
 *
 * Por eso esto NO es un formulario aunque guarde datos. Las diferencias son
 * deliberadas y hay que sostenerlas si alguien la modifica:
 *
 *   * Una cosa por pantalla. Nunca una grilla de campos: quien evita mirar sus
 *     finanzas por ansiedad cierra la pestaña ante un tablero de veinte casillas.
 *   * EOS habla en primera persona y explica POR QUÉ pregunta cada cosa. Un
 *     formulario pide datos; una conversación da un motivo.
 *   * Nada de culpa. La pantalla de deudas dice "no es para juzgarte" porque el
 *     usuario que este producto busca llega avergonzado, no desinformado.
 *   * Se puede abandonar. Cada paso se guarda, así que volver no es empezar de
 *     nuevo — y eso es lo que permite que sea "una sola" conversación aunque
 *     ocurra en tres ratos distintos.
 */

type Paso =
  | "bienvenida"
  | "rubro"
  | "cuentas"
  | "ingresos"
  | "gastos_fijos"
  | "deudas"
  | "preocupaciones"
  | "correo"
  | "cierre";

/*
 * El cuestionario de plata personal, en orden. `rubro` NO está acá a
 * propósito: es la rama del negocio, no un paso del cuestionario — no suma al
 * "N de 8" ni avanza con `avanzar()`, y por eso tampoco se guarda en el
 * servidor (recargar en esa pantalla devuelve a la elección, que es correcto).
 */
const ORDEN: Paso[] = [
  "bienvenida",
  "cuentas",
  "ingresos",
  "gastos_fijos",
  "deudas",
  "preocupaciones",
  "correo",
  "cierre",
];

/*
 * El camino corto (01/12/2026): tres preguntas y a ver el resultado.
 *
 * Antes eran ocho pasos —hasta deudas y "qué te preocupa"— y la pantalla final
 * contaba renglones ("Cuentas: 2"). Quien llega con plata ajustada no
 * necesita declarar sus deudas para empezar a ver su mes: necesita ver, en dos
 * minutos, cuánto le queda. Deudas, preocupaciones y avisos del banco siguen
 * existiendo, pero son un "sumar más" opcional desde el cierre.
 */
const CORTO: Paso[] = ["bienvenida", "cuentas", "ingresos", "gastos_fijos", "cierre"];
const EXTRAS: Paso[] = ["deudas", "preocupaciones", "correo"];

const TIPOS_CUENTA = ["banco", "cooperativa", "financiera", "billetera", "efectivo", "tarjeta_credito"] as const;
const TIPOS_DEUDA = ["prestamo", "tarjeta", "proveedor", "familiar", "impuesto", "otro"] as const;

type ClaveDeFalla = "sesion" | "avance" | "cuentas" | "fijos" | "deudas" | "algo";

/** Un paso que no se guardó: qué era, y lo que explicó el servidor si explicó algo. */
class NoSeGuardo extends Error {
  readonly clave: ClaveDeFalla;
  readonly delServidor: unknown;
  constructor(clave: ClaveDeFalla, delServidor?: unknown) {
    super(clave);
    this.clave = clave;
    this.delServidor = delServidor;
  }
}

type SaldoLibre = { moneda: string; tenes: number; libre: number };

/** El mismo número del Inicio. `null` si todavía no hay un saldo con qué calcularlo. */
async function leerSaldoLibre(): Promise<SaldoLibre | null> {
  const res = await fetch("/api/finanzas/estado", { cache: "no-store" });
  const e = res.ok ? await res.json() : null;
  return e?.configurado
    ? { moneda: e.moneda, tenes: Number(e.saldo_estimado), libre: Number(e.disponible_real) }
    : null;
}

/** Para sumar en pantalla: lo que no se entiende se avisa al guardar, no acá. */
function montoSeguro(crudo: string): number {
  try {
    return leerMontoEscrito(crudo, "") ?? 0;
  } catch {
    return 0;
  }
}

type Deuda = {
  id?: string;
  acreedor: string;
  tipo: string;
  saldo_declarado: string;
  cuota_monto: string;
  cuota_dia: string;
  preocupa: boolean;
};

const CUENTA_VACIA: Cuenta = { nombre: "", tipo: "banco", saldo: "", moneda: "PYG", recibe_avisos: false };
const DEUDA_VACIA: Deuda = {
  acreedor: "",
  tipo: "prestamo",
  saldo_declarado: "",
  cuota_monto: "",
  cuota_dia: "",
  preocupa: false,
};

type Props = { onListo?: (vista?: string) => void };

export default function OnboardingConversacion(props: Props) {
  return (
    <TextosDeSeccion archivo="bienvenida">
      <Conversacion {...props} />
    </TextosDeSeccion>
  );
}

function Conversacion({ onListo }: Props) {
  const t = useTranslations("bienvenida");
  const tc = useTranslations("common");
  const { dinero } = useFormato();
  const { delServidor } = useErrores();
  const escribir = useFrases();
  const [paso, setPaso] = useState<Paso>("bienvenida");
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  /** Se escribe al mostrarlo, así cambia con el idioma. */
  const [falla, setFalla] = useState<unknown>(null);
  const [rubroElegido, setRubroElegido] = useState<string | null>(null);
  /** "Las dos cosas": después del rubro sigue el cuestionario, no el chat. */
  const [tambienPersonal, setTambienPersonal] = useState(false);
  /** Quien eligió "sumar más" en el cierre recorre también deudas, preocupaciones y correo. */
  const [sumarMas, setSumarMas] = useState(false);

  const [cuentas, setCuentas] = useState<Cuenta[]>([{ ...CUENTA_VACIA }]);
  const [fijos, setFijos] = useState<Fijo[]>([]);
  const [deudas, setDeudas] = useState<Deuda[]>([{ ...DEUDA_VACIA }]);
  const [preocupacion, setPreocupacion] = useState("");
  const [evitaMirar, setEvitaMirar] = useState("");
  /** `undefined` mientras se calcula; `null` si no hay saldo. */
  const [saldoLibre, setSaldoLibre] = useState<SaldoLibre | null | undefined>(undefined);

  // Se retoma donde quedó. Es lo que permite que abandonar a la mitad no sea
  // perder todo, y por lo tanto que la conversación pueda ser "una sola".
  useEffect(() => {
    let activo = true;

    Promise.all([
      fetch("/api/onboarding", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)),
      fetch("/api/finanzas/cuentas", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)),
      fetch("/api/finanzas/fijos", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)),
      fetch("/api/finanzas/deudas", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)),
    ])
      .then(([onb, cts, fjs, dds]) => {
        if (!activo) return;

        const guardado = onb?.onboarding?.paso as Paso | "completado" | undefined;
        if (guardado && guardado !== "completado" && ORDEN.includes(guardado as Paso)) {
          setPaso(guardado as Paso);
          if (EXTRAS.includes(guardado as Paso)) setSumarMas(true);
        }
        setPreocupacion(onb?.onboarding?.preocupacion_principal ?? "");
        setEvitaMirar(onb?.onboarding?.evita_mirar ?? "");

        const cuentasGuardadas: Cuenta[] = (cts?.cuentas ?? []).map(
          (c: {
            nombre: string;
            tipo: string;
            institucion: string | null;
            moneda: string | null;
            saldo_declarado: number | null;
            saldo_declarado_el: string | null;
            recibe_avisos: boolean;
          }) => ({
            nombre: c.nombre,
            tipo: c.tipo,
            institucion: c.institucion,
            moneda: c.moneda === "USD" ? "USD" : "PYG",
            saldo: aTextoEditable(c.saldo_declarado),
            saldo_el: c.saldo_declarado_el,
            recibe_avisos: c.recibe_avisos,
          }),
        );
        if (cuentasGuardadas.length > 0) setCuentas(cuentasGuardadas);

        const fijosGuardados: Fijo[] = (fjs?.fijos ?? []).map(
          (f: { id: string; tipo: "ingreso" | "gasto"; descripcion: string; monto: number; dia_del_mes: number }) => ({
            id: f.id,
            tipo: f.tipo,
            descripcion: f.descripcion,
            monto: aTextoEditable(f.monto),
            dia_del_mes: String(f.dia_del_mes),
          }),
        );
        setFijos(fijosGuardados);

        const deudasGuardadas: Deuda[] = (dds?.deudas ?? []).map(
          (d: {
            id: string;
            acreedor: string;
            tipo: string;
            saldo_declarado: number;
            cuota_monto: number | null;
            cuota_dia: number | null;
            preocupa: boolean;
          }) => ({
            id: d.id,
            acreedor: d.acreedor,
            tipo: d.tipo,
            saldo_declarado: aTextoEditable(d.saldo_declarado),
            cuota_monto: aTextoEditable(d.cuota_monto),
            cuota_dia: d.cuota_dia === null ? "" : String(d.cuota_dia),
            preocupa: d.preocupa,
          }),
        );
        if (deudasGuardadas.length > 0) setDeudas(deudasGuardadas);
      })
      .catch(() => {})
      .finally(() => {
        if (activo) setCargando(false);
      });

    return () => {
      activo = false;
    };
  }, []);

  /**
   * Guarda el avance. Si falla, FALLA a la vista.
   *
   * La primera versión ignoraba el resultado, y con la sesión vencida el
   * usuario podía recorrer la conversación entera creyendo que quedaba
   * guardada. La pantalla promete "cada respuesta queda guardada": una promesa
   * que el código no cumple es peor que no hacerla.
   */
  const marcarPaso = useCallback(
    async (siguiente: Paso | "completado", extra?: Record<string, unknown>) => {
      const res = await fetch("/api/onboarding", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paso: siguiente, ...extra }),
      });

      if (!res.ok) {
        throw new NoSeGuardo(res.status === 401 ? "sesion" : "avance");
      }
    },
    [],
  );

  async function guardarCuentas() {
    const utiles = cuentasParaGuardar(cuentas, escribir);
    const res = await fetch("/api/finanzas/cuentas", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cuentas: utiles }),
    });
    if (!res.ok) throw new NoSeGuardo("cuentas");
  }

  async function guardarFijos() {
    const utiles = fijosParaGuardar(fijos);
    const res = await fetch("/api/finanzas/fijos", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fijos: utiles }),
    });
    if (!res.ok) throw new NoSeGuardo("fijos");
  }

  /**
   * Las deudas se guardan una por una y en cuanto se completan, no al final.
   * Es el dato más caro de volver a tipear y el que más cuesta emocionalmente
   * declarar: perderlo por un cierre de pestaña sería imperdonable.
   */
  async function guardarDeudas() {
    const nuevas = deudas.filter((d) => !d.id && d.acreedor.trim().length >= 2);

    for (const d of nuevas) {
      const res = await fetch("/api/finanzas/deudas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          acreedor: d.acreedor,
          tipo: d.tipo,
          saldo_declarado: leerMontoEscrito(d.saldo_declarado, d.acreedor) ?? 0,
          cuota_monto: leerMontoEscrito(d.cuota_monto, frase("carga.cuota_de", { nombre: d.acreedor })),
          cuota_dia: d.cuota_dia === "" ? null : Number(d.cuota_dia),
          preocupa: d.preocupa,
        }),
      });

      if (!res.ok) {
        const payload = await res.json().catch(() => null);
        throw new NoSeGuardo("deudas", payload?.error);
      }
    }
  }

  useEffect(() => {
    if (paso !== "cierre") return;
    let vigente = true;
    leerSaldoLibre()
      .catch(() => null)
      .then((s) => {
        if (vigente) setSaldoLibre(s);
      });
    return () => {
      vigente = false;
      setSaldoLibre(undefined);
    };
  }, [paso]);

  const secuencia = sumarMas ? ORDEN : CORTO;

  /** Desde el cierre: seguir con deudas, preocupaciones y avisos del banco. */
  async function sumarMasDatos() {
    setFalla(null);
    setGuardando(true);
    try {
      await marcarPaso("deudas");
      setSumarMas(true);
      setPaso("deudas");
    } catch (e) {
      setFalla(e);
    } finally {
      setGuardando(false);
    }
  }

  async function avanzar() {
    setFalla(null);
    setGuardando(true);

    try {
      const indice = secuencia.indexOf(paso);
      const siguiente = secuencia[indice + 1];

      if (paso === "cuentas") await guardarCuentas();
      // Se guardan juntos en el paso siguiente; acá solo se avisa si algo quedó a medias.
      if (paso === "ingresos") fijosParaGuardar(fijos.filter((f) => f.tipo === "ingreso"));
      if (paso === "gastos_fijos") await guardarFijos();
      if (paso === "deudas") await guardarDeudas();

      if (paso === "cierre") {
        await marcarPaso("completado");
        // Cae en su panel personal, con su mes a la vista; no en un chat vacío.
        onListo?.(tambienPersonal || !rubroElegido ? "p-inicio" : undefined);
        return;
      }

      await marcarPaso(
        siguiente,
        paso === "preocupaciones"
          ? { preocupacion_principal: preocupacion, evita_mirar: evitaMirar }
          : undefined,
      );

      setPaso(siguiente);
    } catch (e) {
      setFalla(e);
    } finally {
      setGuardando(false);
    }
  }

  /**
   * Salir del cuestionario sin contestarlo.
   *
   * Las cuentas que retienen (2026-09-18) usan EOS para cargar ventas y compras de
   * un negocio hablando, no las finanzas personales: obligar a pasar por seis
   * pantallas de plata personal antes del chat es la manera más segura de que
   * alguien no llegue nunca al chat. Queda completado para que el login no lo
   * vuelva a mostrar.
   */
  async function saltarAlChat() {
    setFalla(null);
    setGuardando(true);

    try {
      await marcarPaso("completado");
      onListo?.();
    } catch (e) {
      setFalla(e);
    } finally {
      setGuardando(false);
    }
  }

  /**
   * El camino del negocio (fila D3 del plan de diferenciación): elegir el
   * rubro y directo al chat, con ejemplos de ese rubro.
   *
   * Antes el primer paso era el cuestionario de plata personal y el negocio
   * era un botón secundario. Los datos dicen lo contrario: quienes se quedan
   * usan EOS para su negocio, y 3 de 5 cuentas reales nunca recibieron valor.
   * El cuestionario sigue intacto, en su propio camino.
   *
   * Con "las dos cosas" el rubro no termina la conversación: sigue el
   * cuestionario de plata personal, que es lo que esa opción prometió.
   *
   * El rubro va a los metadatos de la cuenta. Si no se pudo guardar, se sigue
   * igual: sin rubro, el chat muestra los ejemplos generales.
   */
  async function empezarConNegocio(clave: string) {
    setFalla(null);
    setRubroElegido(clave);
    setGuardando(true);

    try {
      const { error: errorRubro } = await createClient().auth.updateUser({ data: { rubro: clave } });
      if (errorRubro) console.error("Onboarding: no se pudo guardar el rubro:", errorRubro.message);

      if (tambienPersonal) {
        await marcarPaso("cuentas");
        setPaso("cuentas");
        return;
      }

      await marcarPaso("completado");
      onListo?.();
    } catch (e) {
      setFalla(e);
      setRubroElegido(null);
    } finally {
      setGuardando(false);
    }
  }

  function retroceder() {
    // Desde los rubros se vuelve a la elección, que es de dónde se llegó:
    // `rubro` no está en ORDEN y su índice sería -1.
    if (paso === "rubro") {
      setPaso("bienvenida");
      return;
    }

    const indice = secuencia.indexOf(paso);
    if (indice > 0) setPaso(secuencia[indice - 1]);
  }

  const explicar = (e: unknown) => {
    if (e instanceof DatoIncompleto) return escribir(e.frase);
    if (e instanceof NoSeGuardo) return delServidor(e.delServidor, t(`errores.${e.clave}`));
    return t("errores.algo");
  };

  if (cargando) {
    return (
      <div className="card fin-card">
        <p className="empty-note">{t("momento")}</p>
      </div>
    );
  }

  const indice = secuencia.indexOf(paso);
  const cuentasCiegas = cuentas.filter((c) => c.nombre.trim() && !c.recibe_avisos).length;
  /** Las dos pantallas de elección no son parte del "N de 8". */
  const enCuestionario = paso !== "bienvenida" && paso !== "rubro";

  return (
    <div className="card fin-card">
      <div className="fin-head">
        <span className="fin-badge fin-badge-neutral">
          <ShieldCheck size={14} />
          {t("etiqueta")}
        </span>
        {/* En la elección y en los rubros no: "1 de 8" le haría creer al dueño
            de un negocio que le esperan ocho pasos, cuando a él le alcanza con
            un toque. */}
        {enCuestionario && (
          <span className="fin-setup-progreso">
            {t("progreso", { paso: indice + 1, total: secuencia.length })}
          </span>
        )}
        {paso === "bienvenida" && <SelectorIdioma compacto />}
      </div>

      {enCuestionario && (
        <div className="fin-setup-barra">
          <div
            className="fin-setup-barra-fill"
            style={{ width: `${((indice + 1) / secuencia.length) * 100}%` }}
          />
        </div>
      )}

      {/*
       * Los tres caminos, con el mismo peso.
       *
       * Antes el negocio era el camino principal y la plata personal un link
       * chico abajo. EOS sirve igual a un negocio que a una persona —la plata
       * de cada ámbito ya vive separada por columna— y dejar uno de los dos
       * como letra chica escondía la mitad del producto. "Las dos cosas" es el
       * caso real de quien tiene un negocio Y quiere ordenar lo suyo: empieza
       * por el rubro y sigue con el cuestionario.
       */}
      {paso === "bienvenida" && (
        <>
          <div className="fin-setup-pregunta">{t("que_ordenar")}</div>
          <div className="fin-setup-ayuda">
            {t("que_ordenar_ayuda")}
          </div>

          <div className="onb-caminos">
            <button
              type="button"
              className="onb-camino onb-camino-negocio"
              onClick={() => {
                setTambienPersonal(false);
                setPaso("rubro");
              }}
              disabled={guardando}
            >
              <span className="onb-camino-icono">
                <ShoppingBag size={18} />
              </span>
              <span className="onb-camino-texto">
                <span className="onb-camino-titulo">{t("caminos.negocio")}</span>
                <span className="onb-camino-sub">
                  {t("caminos.negocio_sub")}
                </span>
              </span>
              <ArrowRight size={16} className="onb-camino-flecha" />
            </button>

            <button
              type="button"
              className="onb-camino onb-camino-personal"
              onClick={() => void avanzar()}
              disabled={guardando}
            >
              <span className="onb-camino-icono">
                <PiggyBank size={18} />
              </span>
              <span className="onb-camino-texto">
                <span className="onb-camino-titulo">{t("caminos.personal")}</span>
                <span className="onb-camino-sub">
                  {t("caminos.personal_sub")}
                </span>
              </span>
              <ArrowRight size={16} className="onb-camino-flecha" />
            </button>

            <button
              type="button"
              className="onb-camino onb-camino-ambos"
              onClick={() => {
                setTambienPersonal(true);
                setPaso("rubro");
              }}
              disabled={guardando}
            >
              <span className="onb-camino-icono">
                <Columns2 size={18} />
              </span>
              <span className="onb-camino-texto">
                <span className="onb-camino-titulo">{t("caminos.ambos")}</span>
                <span className="onb-camino-sub">
                  {t("caminos.ambos_sub")}
                </span>
              </span>
              <ArrowRight size={16} className="onb-camino-flecha" />
            </button>
          </div>
        </>
      )}

      {paso === "rubro" && (
        <>
          <div className="fin-setup-pregunta">{t("rubro.pregunta")}</div>
          <div className="fin-setup-ayuda">
            {t("rubro.ayuda")}
          </div>
          <div className="chip-row onb-rubros" role="group" aria-label={t("rubro.grupo")}>
            {RUBROS.map((r) => (
              <button
                key={r.clave}
                type="button"
                className={`chip${rubroElegido === r.clave ? " active" : ""}`}
                onClick={() => void empezarConNegocio(r.clave)}
                disabled={guardando}
              >
                {t(`rubro.nombres.${r.clave}`)}
              </button>
            ))}
          </div>
          {tambienPersonal && (
            <div className="fin-setup-ayuda">
              {t("rubro.despues")}
            </div>
          )}
        </>
      )}

      {paso === "cuentas" && (
        <>
          <div className="fin-setup-pregunta">{t("cuentas.pregunta")}</div>
          <div className="fin-setup-ayuda">
            {t("cuentas.ayuda")}
          </div>

          <div className="onb-lista">
            {cuentas.map((cuenta, i) => (
              <div key={i} className="onb-fila">
                <input
                  className="onb-campo onb-input"
                  placeholder={t("cuentas.nombre")}
                  value={cuenta.nombre}
                  onChange={(e) =>
                    setCuentas((prev) =>
                      prev.map((c, j) => (j === i ? { ...c, nombre: e.target.value } : c)),
                    )
                  }
                />
                <select
                  className="onb-campo onb-select"
                  aria-label={t("cuentas.tipo")}
                  value={cuenta.tipo}
                  onChange={(e) =>
                    setCuentas((prev) =>
                      prev.map((c, j) => (j === i ? { ...c, tipo: e.target.value } : c)),
                    )
                  }
                >
                  {TIPOS_CUENTA.map((tipo) => (
                    <option key={tipo} value={tipo}>
                      {t(`cuentas.tipos.${tipo}`)}
                    </option>
                  ))}
                </select>
                {(cuenta.tipo !== "tarjeta_credito" || cuenta.saldo_el) && (
                  <input
                    className="onb-campo onb-monto"
                    inputMode="decimal"
                    placeholder={t("cuentas.saldo", { simbolo: cuenta.moneda === "USD" ? "US$" : "₲" })}
                    aria-label={cuenta.nombre ? t("cuentas.saldo_de", { nombre: cuenta.nombre }) : t("cuentas.saldo_de_la_cuenta")}
                    value={cuenta.saldo}
                    onChange={(e) =>
                      setCuentas((prev) =>
                        prev.map((c, j) => (j === i ? { ...c, saldo: e.target.value, saldo_el: null } : c)),
                      )
                    }
                  />
                )}
                <label className="onb-check">
                  <input
                    type="checkbox"
                    checked={cuenta.recibe_avisos}
                    onChange={(e) =>
                      setCuentas((prev) =>
                        prev.map((c, j) => (j === i ? { ...c, recibe_avisos: e.target.checked } : c)),
                      )
                    }
                  />
                  {t("cuentas.avisos")}
                </label>
                {cuentas.length > 1 && (
                  <button
                    type="button"
                    className="fin-toggle onb-quitar"
                    onClick={() => setCuentas((prev) => prev.filter((_, j) => j !== i))}
                    aria-label={t("cuentas.quitar")}
                  >
                    <Trash2 size={13} />
                  </button>
                )}
              </div>
            ))}
          </div>

          <button
            type="button"
            className="fin-toggle"
            onClick={() => setCuentas((prev) => [...prev, { ...CUENTA_VACIA }])}
          >
            <Plus size={13} /> {t("agregar_otra")}
          </button>

          {cuentasCiegas > 0 && (
            <p className="fin-setup-ayuda onb-honestidad">
              <Landmark size={13} /> {t("cuentas.ciegas", { cantidad: cuentasCiegas })}
            </p>
          )}
        </>
      )}

      {(paso === "ingresos" || paso === "gastos_fijos") && (
        <ListaFijos
          tipo={paso === "ingresos" ? "ingreso" : "gasto"}
          fijos={fijos}
          setFijos={setFijos}
        />
      )}

      {paso === "deudas" && (
        <>
          <div className="fin-setup-pregunta">{t("deudas.pregunta")}</div>
          <div className="fin-setup-ayuda">
            {t("deudas.ayuda")}
          </div>

          <div className="onb-lista">
            {deudas.map((deuda, i) => (
              <div key={deuda.id ?? i} className="onb-fila onb-fila-deuda">
                <input
                  className="onb-campo onb-input"
                  placeholder={t("deudas.acreedor")}
                  value={deuda.acreedor}
                  disabled={Boolean(deuda.id)}
                  onChange={(e) =>
                    setDeudas((prev) =>
                      prev.map((d, j) => (j === i ? { ...d, acreedor: e.target.value } : d)),
                    )
                  }
                />
                <select
                  className="onb-campo onb-select"
                  aria-label={t("deudas.tipo")}
                  value={deuda.tipo}
                  disabled={Boolean(deuda.id)}
                  onChange={(e) =>
                    setDeudas((prev) => prev.map((d, j) => (j === i ? { ...d, tipo: e.target.value } : d)))
                  }
                >
                  {TIPOS_DEUDA.map((tipo) => (
                    <option key={tipo} value={tipo}>
                      {t(`deudas.tipos.${tipo}`)}
                    </option>
                  ))}
                </select>
                <input
                  className="onb-campo onb-monto"
                  inputMode="decimal"
                  placeholder={t("deudas.saldo", { simbolo: "₲" })}
                  value={deuda.saldo_declarado}
                  disabled={Boolean(deuda.id)}
                  onChange={(e) =>
                    setDeudas((prev) =>
                      prev.map((d, j) => (j === i ? { ...d, saldo_declarado: e.target.value } : d)),
                    )
                  }
                />
                <input
                  className="onb-campo onb-monto"
                  inputMode="decimal"
                  placeholder={t("deudas.cuota", { simbolo: "₲" })}
                  value={deuda.cuota_monto}
                  disabled={Boolean(deuda.id)}
                  onChange={(e) =>
                    setDeudas((prev) =>
                      prev.map((d, j) => (j === i ? { ...d, cuota_monto: e.target.value } : d)),
                    )
                  }
                />
                <input
                  className="onb-campo onb-dia"
                  inputMode="numeric"
                  placeholder={t("fijos.dia")}
                  value={deuda.cuota_dia}
                  disabled={Boolean(deuda.id)}
                  onChange={(e) =>
                    setDeudas((prev) =>
                      prev.map((d, j) => (j === i ? { ...d, cuota_dia: e.target.value } : d)),
                    )
                  }
                />
                <label className="onb-check">
                  <input
                    type="checkbox"
                    checked={deuda.preocupa}
                    disabled={Boolean(deuda.id)}
                    onChange={(e) =>
                      setDeudas((prev) =>
                        prev.map((d, j) => (j === i ? { ...d, preocupa: e.target.checked } : d)),
                      )
                    }
                  />
                  {t("deudas.preocupa")}
                </label>
                {!deuda.id && deudas.length > 1 && (
                  <button
                    type="button"
                    className="fin-toggle onb-quitar"
                    onClick={() => setDeudas((prev) => prev.filter((_, j) => j !== i))}
                    aria-label={t("deudas.quitar")}
                  >
                    <Trash2 size={13} />
                  </button>
                )}
              </div>
            ))}
          </div>

          <button
            type="button"
            className="fin-toggle"
            onClick={() => setDeudas((prev) => [...prev, { ...DEUDA_VACIA }])}
          >
            <Plus size={13} /> {t("agregar_otra")}
          </button>

          <p className="fin-setup-ayuda onb-honestidad">
            {t("deudas.fecha")}
          </p>
        </>
      )}

      {paso === "preocupaciones" && (
        <>
          <div className="fin-setup-pregunta">{t("preocupa.pregunta")}</div>
          <div className="fin-setup-ayuda">
            {t("preocupa.ayuda")}
          </div>
          <textarea
            className="onb-campo onb-texto"
            rows={3}
            value={preocupacion}
            onChange={(e) => setPreocupacion(e.target.value)}
            placeholder={t("preocupa.ejemplo")}
          />

          <div className="fin-setup-pregunta onb-pregunta-secundaria">
            {t("preocupa.evita")}
          </div>
          <div className="fin-setup-ayuda">
            {t("preocupa.evita_ayuda")}
          </div>
          <textarea
            className="onb-campo onb-texto"
            rows={2}
            value={evitaMirar}
            onChange={(e) => setEvitaMirar(e.target.value)}
            placeholder={t("preocupa.evita_ejemplo")}
          />
        </>
      )}

      {paso === "correo" && (
        <>
          <div className="fin-setup-pregunta">{t("correo.pregunta")}</div>
          <div className="fin-setup-ayuda">
            {t("correo.ayuda")}
          </div>
          <FinanzasBuzon />
        </>
      )}

      {paso === "cierre" && (() => {
        const suma = (tipo: "ingreso" | "gasto") =>
          fijos.filter((f) => f.tipo === tipo).reduce((a, f) => a + montoSeguro(f.monto), 0);
        const entra = suma("ingreso");
        const sale = suma("gasto");
        const sobra = entra - sale;
        const hayNumeros = entra > 0 || sale > 0;
        const cuota = deudas.filter((d) => d.acreedor.trim()).reduce((a, d) => a + montoSeguro(d.cuota_monto), 0);

        return (
          <>
            <div className="fin-setup-pregunta">
              {hayNumeros
                ? t("cierre.tu_mes")
                : saldoLibre
                  ? t("cierre.tu_saldo")
                  : t("cierre.listo")}
            </div>
            {hayNumeros ? (
              <>
                <div className="fin-rows onb-resumen">
                  <div className="fin-row">
                    <span className="fin-row-label">{t("cierre.entra")}</span>
                    <span className="fin-row-value">{dinero(entra, "PYG")}</span>
                  </div>
                  <div className="fin-row">
                    <span className="fin-row-label">{t("cierre.sale")}</span>
                    <span className="fin-row-value">{dinero(sale, "PYG")}</span>
                  </div>
                  {cuota > 0 && (
                    <div className="fin-row">
                      <span className="fin-row-label">{t("cierre.cuotas")}</span>
                      <span className="fin-row-value">{dinero(cuota, "PYG")}</span>
                    </div>
                  )}
                  <div className="fin-row">
                    <span className="fin-row-label">
                      <b>{sobra - cuota >= 0 ? t("cierre.queda") : t("cierre.falta")}</b>
                    </span>
                    <span className="fin-row-value">
                      <b>{dinero(Math.abs(sobra - cuota), "PYG")}</b>
                    </span>
                  </div>
                </div>
                <div className="fin-setup-ayuda">
                  {sobra - cuota >= 0
                    ? t("cierre.queda_ayuda")
                    : t("cierre.falta_ayuda")}
                </div>
              </>
            ) : (
              <div className="fin-setup-ayuda">
                {t("cierre.sin_numeros")}
              </div>
            )}
            {saldoLibre ? (
              <>
                <div className="fin-rows onb-resumen">
                  <div className="fin-row">
                    <span className="fin-row-label">{t("cierre.tenes")}</span>
                    <span className="fin-row-value">{dinero(saldoLibre.tenes, saldoLibre.moneda)}</span>
                  </div>
                  <div className="fin-row">
                    <span className="fin-row-label">
                      <b>{saldoLibre.libre >= 0 ? t("cierre.saldo_libre") : t("cierre.no_cubre")}</b>
                    </span>
                    <span className="fin-row-value">
                      <b>{dinero(Math.abs(saldoLibre.libre), saldoLibre.moneda)}</b>
                    </span>
                  </div>
                </div>
                <div className="fin-setup-ayuda">
                  {t("cierre.saldo_ayuda")}
                </div>
              </>
            ) : saldoLibre === null ? (
              <div className="fin-setup-ayuda">
                {t("cierre.sin_saldo")}
              </div>
            ) : null}
            {!sumarMas && (
              <button type="button" className="fin-toggle" onClick={() => void sumarMasDatos()} disabled={guardando}>
                <Plus size={13} /> {t("cierre.sumar")}
              </button>
            )}
          </>
        );
      })()}

      {falla !== null && <p className="fin-setup-error" role="alert">{explicar(falla)}</p>}

      {/*
       * En la elección no hay pie: los tres caminos SON las acciones. En los
       * rubros, solo volver — elegir uno ya avanza.
       */}
      {paso === "bienvenida" ? null : paso === "rubro" ? (
        <div className="fin-setup-acciones">
          <button type="button" className="fin-toggle" onClick={retroceder} disabled={guardando}>
            <ArrowLeft size={13} />
            {t("atras")}
          </button>
          {guardando && rubroElegido && (
            <span className="fin-setup-ayuda">
              <Loader2 size={12} className="fin-spin onb-icono" />
              {tambienPersonal ? tc("acciones.guardando") : t("preparando")}
            </span>
          )}
        </div>
      ) : (
      <div className="fin-setup-acciones">
        {indice > 0 ? (
          <button type="button" className="fin-toggle" onClick={retroceder} disabled={guardando}>
            <ArrowLeft size={13} />
            {t("atras")}
          </button>
        ) : (
          <button type="button" className="fin-toggle" onClick={() => void saltarAlChat()} disabled={guardando}>
            {t("hablando")}
          </button>
        )}

        <button type="button" className="reco-btn" onClick={() => void avanzar()} disabled={guardando}>
          {guardando ? (
            <>
              <Loader2 size={12} className="fin-spin onb-icono" />
              {tc("acciones.guardando")}
            </>
          ) : paso === "cierre" ? (
            <>
              <Check size={12} className="onb-icono" />
              {t("empezar")}
            </>
          ) : (
            <>
              {t("seguir")}
              <ArrowRight size={12} className="onb-icono onb-icono-der" />
            </>
          )}
        </button>
      </div>
      )}
    </div>
  );
}

/**
 * Ingresos y gastos fijos comparten pantalla y tabla, pero se preguntan por
 * separado. Mezclarlos en una sola lista obligaría al usuario a clasificar cada
 * renglón, que es trabajo de EOS, no suyo.
 */
function ListaFijos({
  tipo,
  fijos,
  setFijos,
}: {
  tipo: "ingreso" | "gasto";
  fijos: Fijo[];
  setFijos: React.Dispatch<React.SetStateAction<Fijo[]>>;
}) {
  const t = useTranslations("bienvenida");
  const tc = useTranslations("common");
  const propios = fijos.map((f, i) => ({ f, i })).filter(({ f }) => f.tipo === tipo);

  function agregar() {
    setFijos((prev) => [...prev, { tipo, descripcion: "", monto: "", dia_del_mes: "" }]);
  }

  return (
    <>
      <div className="fin-setup-pregunta">{t(`fijos.pregunta_${tipo}`)}</div>
      <div className="fin-setup-ayuda">{t(`fijos.ayuda_${tipo}`)}</div>

      <div className="onb-lista">
        {propios.length === 0 && <p className="empty-note">{t("fijos.vacio")}</p>}

        {propios.map(({ f, i }) => (
          <div key={i} className="onb-fila">
            <input
              className="onb-campo onb-input"
              placeholder={t(`fijos.ej_${tipo}`)}
              value={f.descripcion}
              onChange={(e) =>
                setFijos((prev) =>
                  prev.map((x, j) => (j === i ? { ...x, descripcion: e.target.value } : x)),
                )
              }
            />
            <input
              className="onb-campo onb-monto"
              inputMode="decimal"
              placeholder={t("fijos.monto", { simbolo: "₲" })}
              value={f.monto}
              onChange={(e) =>
                setFijos((prev) => prev.map((x, j) => (j === i ? { ...x, monto: e.target.value } : x)))
              }
            />
            <input
              className="onb-campo onb-dia"
              inputMode="numeric"
              placeholder={t("fijos.dia")}
              value={f.dia_del_mes}
              onChange={(e) =>
                setFijos((prev) =>
                  prev.map((x, j) => (j === i ? { ...x, dia_del_mes: e.target.value } : x)),
                )
              }
            />
            <button
              type="button"
              className="fin-toggle onb-quitar"
              onClick={() => setFijos((prev) => prev.filter((_, j) => j !== i))}
              aria-label={tc("acciones.quitar")}
            >
              <Trash2 size={13} />
            </button>
          </div>
        ))}
      </div>

      <button type="button" className="fin-toggle" onClick={agregar}>
        <Plus size={13} /> {t(`fijos.agregar_${tipo}`)}
      </button>
    </>
  );
}
