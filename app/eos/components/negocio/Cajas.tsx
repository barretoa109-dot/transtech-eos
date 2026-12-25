"use client";

import { useEffect, useState } from "react";
import { Wallet } from "lucide-react";
import { useLocale, useTranslations } from "use-intl";
import { diaYMesCorto } from "@/lib/eos/fecha-corta";
import { redondearMonto } from "@/lib/finanzas/monedas";
import { leerCasilla, MontoIlegible } from "@/lib/regional/formato";
import type { Frase } from "@/lib/regional/frases";
import { useFormato } from "../regional/ProveedorRegional";
import TextosDeSeccion from "../regional/TextosDeSeccion";
import { useErrores } from "../regional/useErrores";
import { useFrases } from "../regional/useFrases";
import { useEscape } from "../useEscape";

/**
 * Dónde tiene la plata el negocio.
 *
 * ============================================================
 * SE PIDE EL SALDO, NO UN LIBRO DE CAJA
 * ============================================================
 *
 * Un módulo de tesorería completo —turnos, arqueos, conciliación— es otro
 * producto. Lo que hace falta para que la liquidez, la prueba ácida y el día
 * de quiebre existan es UN número: cuánto hay hoy. Se pide eso y nada más.
 *
 * Después EOS le arrastra solo los cobros y pagos que ve, así que el número
 * mejora sin que nadie vuelva a tocarlo. Cuando envejece, se avisa.
 *
 * ============================================================
 * "CONTÉ Y HAY ESTO" ES LA ACCIÓN, NO "EDITAR"
 * ============================================================
 *
 * Nadie edita un saldo: lo vuelve a contar. El botón dice eso, y la fecha se
 * pone sola en hoy — que es cuándo contaron. Pedirle además la fecha a alguien
 * que acaba de contar la plata es pedirle un dato que ya dio.
 */

type Caja = {
  id: string;
  nombre: string;
  tipo: string;
  moneda: string;
  saldo_declarado: number | null;
  saldo_declarado_el: string | null;
  activa: boolean;
  /** Declarado + lo anotado después CON ESTA CAJA puntual (v240/v242/PR E). */
  segun_movimientos?: number | null;
};

type Saldo = {
  moneda: string;
  saldo: number;
  declarado: number;
  arrastrado: number;
  cajas: number;
  dias_del_mas_viejo: number;
  confianza: number;
  frases: Frase[];
};

type Respuesta = { hoy: string; cajas: Caja[]; saldos: Saldo[] };

const TIPOS = ["efectivo", "banco", "cooperativa", "financiera", "billetera"] as const;

export default function Cajas() {
  return (
    <TextosDeSeccion archivo="empresa">
      <ListaDeCajas />
    </TextosDeSeccion>
  );
}

function ListaDeCajas() {
  const t = useTranslations("empresa");
  const tc = useTranslations("common");
  const idioma = useLocale();
  const formato = useFormato();
  const escribir = useFrases();
  const { dinero, paraEditar } = formato;
  const { deGuardado, delServidor } = useErrores();
  const nombreDeTipo = (tipo: string) => {
    const conocido = TIPOS.find((x) => x === tipo);
    return conocido ? t(`cajas.tipo.${conocido}`) : tipo;
  };
  const [datos, setDatos] = useState<Respuesta | null>(null);
  const [cargando, setCargando] = useState(true);
  const [aviso, setAviso] = useState("");
  const [ocupado, setOcupado] = useState(false);

  // El alta y el reconteo comparten el estado del monto: nunca están los dos
  // abiertos a la vez.
  const [nombre, setNombre] = useState("");
  const [tipo, setTipo] = useState("efectivo");
  const [monto, setMonto] = useState("");
  const [contando, setContando] = useState<string | null>(null);

  // Escape cierra lo que se abrió en el lugar del botón: con teclado,
  // llegar hasta "Cancelar" son varios Tab en una dirección que la
  // persona no puede prever. Ver `useEscape`.
  useEscape(contando !== null, () => {
    setContando(null);
    setMonto("");
  });

  useEffect(() => {
    let vivo = true;
    (async () => {
      const res = await traer();
      if (!vivo) return;
      if (res) setDatos(res);
      setCargando(false);
    })();
    return () => {
      vivo = false;
    };
  }, []);

  async function pedir(opciones: RequestInit) {
    setOcupado(true);
    setAviso("");
    try {
      const r = await fetch("/api/empresa/cajas", opciones);
      const cuerpo = await r.json().catch(() => ({}));
      if (!r.ok) {
        setAviso(delServidor(cuerpo?.error, t("cajas.no_guardo")));
        return false;
      }
      const res = await traer();
      if (res) setDatos(res);
      return true;
    } catch {
      setAviso(t("cajas.no_guardo"));
      return false;
    } finally {
      setOcupado(false);
    }
  }

  /*
   * Mientras carga no se muestra nada: es una tarjeta entre varias del perfil,
   * y un esqueleto parpadeando ahí es más ruido que información.
   *
   * Pero si FALLÓ hay que decirlo. Con `cargando || !datos` en una sola línea,
   * un error hacía desaparecer la tarjeta entera: alguien entraba al perfil a
   * ver su caja y simplemente no estaba, sin forma de saber que hubo un
   * problema en vez de no haber cargado ninguna.
   */
  if (cargando) return null;

  if (!datos) {
    return (
      <div className="card">
        <div className="card-title">
          <Wallet size={15} /> {t("cajas.titulo")}
        </div>
        <p className="neg-load-error" role="alert">
          {t("cajas.no_leyo")}
        </p>
      </div>
    );
  }

  const vivas = datos.cajas.filter((c) => c.activa);

  return (
    <div className="card">
      <div className="card-title">
        <Wallet size={15} /> {t("cajas.titulo")}
      </div>
      <div className="card-sub">
        {vivas.length === 0
          ? t("cajas.vacio")
          : t("cajas.que_es")}
      </div>

      {/*
        Solo se muestra el saldo de las monedas donde ALGO se declaró.
        `cajas: 0` significa que nadie dijo cuánto hay, y su saldo llega en
        cero: mostrarlo diría "no tenés plata en dólares" cuando lo cierto es
        "no sabemos cuánta". El aviso de abajo ya explica qué falta.
      */}
      {datos.saldos
        .filter((s) => s.cajas > 0)
        .map((s) => (
        <div key={s.moneda} className="neg-metricas">
          <div className="neg-metrica">
            <span>{t("cajas.tenes_en", { moneda: s.moneda })}</span>
            <strong>{dinero(s.saldo, s.moneda)}</strong>
            {s.arrastrado !== 0 && (
              <small className="neg-metrica-nota">
                {t("cajas.desglose", {
                  declarado: dinero(s.declarado, s.moneda),
                  signo: s.arrastrado > 0 ? "mas" : "menos",
                  movido: dinero(Math.abs(s.arrastrado), s.moneda),
                })}
              </small>
            )}
          </div>
        </div>
      ))}

      {/*
        Los avisos van con el número y no escondidos: un saldo de hace tres
        meses se lee igual de firme que uno de ayer si nadie dice cuál es cuál.
      */}
      {datos.saldos.flatMap((s) => s.frases).length > 0 && (
        <div className="pron-faltantes">
          {[...new Set(datos.saldos.flatMap((s) => s.frases.map(escribir)))].map((a) => (
            <p key={a}>{a}</p>
          ))}
        </div>
      )}

      <div className="neg-lista">
        {vivas.map((c) => (
          <div key={c.id} className="neg-fila">
            <div className="neg-fila-texto">
              <strong>{c.nombre}</strong>
              <small>
                {nombreDeTipo(c.tipo)} · {c.moneda} ·{" "}
                {c.saldo_declarado_el
                  ? t("cajas.contado", { fecha: diaYMesCorto(c.saldo_declarado_el, idioma) })
                  : t("cajas.sin_saldo")}
              </small>
            </div>

            {contando === c.id ? (
              <div className="cartera-cobro">
                <input
                  className="neg-input neg-cantidad"
                  inputMode="decimal"
                  autoFocus
                  placeholder={c.saldo_declarado === null ? "0" : paraEditar(c.saldo_declarado, c.moneda)}
                  value={monto}
                  onChange={(e) => setMonto(e.target.value)}
                  aria-label={t("cajas.cuanto_hay", { caja: c.nombre })}
                />
                <button
                  type="button"
                  className="reco-btn"
                  disabled={ocupado || !monto.trim()}
                  onClick={async () => {
                    let contado: number | null;
                    try {
                      // Una cuenta en descubierto se escribe con el menos adelante.
                      const [, menos, sinSigno] = /^\s*([-−]?)(.*)$/.exec(monto) ?? ["", "", monto];
                      contado = leerCasilla(formato, sinSigno, c.moneda);
                      if (contado !== null && menos) contado = -contado;
                    } catch (e) {
                      if (!(e instanceof MontoIlegible)) throw e;
                      setAviso(deGuardado(e));
                      return;
                    }
                    const ok = await pedir({
                      method: "PATCH",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ id: c.id, saldo_declarado: contado }),
                    });
                    if (ok) {
                      setContando(null);
                      setMonto("");
                    }
                  }}
                >
                  {tc("acciones.guardar")}
                </button>
                <button
                  type="button"
                  className="chip"
                  disabled={ocupado}
                  onClick={() => {
                    setContando(null);
                    setMonto("");
                  }}
                >
                  {tc("acciones.cancelar")}
                </button>
              </div>
            ) : (
              <div className="emp-acciones">
                <div style={{ textAlign: "right" }}>
                  <div className="neg-fila-monto">
                    {c.saldo_declarado === null ? "—" : dinero(c.saldo_declarado, c.moneda)}
                  </div>
                  {c.segun_movimientos != null &&
                    c.saldo_declarado != null &&
                    redondearMonto(c.segun_movimientos, c.moneda) !== redondearMonto(c.saldo_declarado, c.moneda) && (
                      <small className="neg-metrica-nota">
                        {t("cajas.segun", { monto: dinero(c.segun_movimientos, c.moneda) })}
                      </small>
                    )}
                </div>
                <button
                  type="button"
                  className="chip"
                  disabled={ocupado}
                  onClick={() => {
                    setContando(c.id);
                    setMonto("");
                  }}
                >
                  {t("cajas.conte")}
                </button>
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="emp-invitar">
        <div className="emp-subtitulo">{t("cajas.agregar")}</div>
        <div className="neg-form">
          <input
            className="neg-input neg-field-wide"
            placeholder={t("cajas.ejemplo")}
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
            aria-label={t("cajas.nombre")}
          />
          <select
            className="neg-input"
            value={tipo}
            onChange={(e) => setTipo(e.target.value)}
            aria-label={t("cajas.tipo_etiqueta")}
          >
            {TIPOS.map((x) => (
              <option key={x} value={x}>
                {nombreDeTipo(x)}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="reco-btn"
            disabled={ocupado || !nombre.trim()}
            onClick={async () => {
              const ok = await pedir({
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ nombre: nombre.trim(), tipo }),
              });
              if (ok) setNombre("");
            }}
          >
            {tc("acciones.agregar")}
          </button>
        </div>
      </div>

      {aviso && <p className="neg-error">{aviso}</p>}
    </div>
  );
}

/** Fuera del componente: así el efecto no toca estado antes de su primer await. */
async function traer(): Promise<Respuesta | null> {
  try {
    const r = await fetch("/api/empresa/cajas", { cache: "no-store" });
    if (!r.ok) return null;
    return (await r.json()) as Respuesta;
  } catch {
    return null;
  }
}
