"use client";

import { createClient } from "@/lib/supabase/client";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";

import "./eosApp.css";
import "./shell.css";
import "./escritorio.css";
import "./prestamos.css";
import "./presupuestos.css";
import "./cambio.css";
import "./tareas.css";
import "./medeben.css";

import { X } from "lucide-react";
import { useTranslations } from "use-intl";
import ChatView from "../components/ChatView";
import BriefingView from "../components/BriefingView";
import DashboardView from "../components/DashboardView";
import NegocioView, { type Pestania } from "../components/NegocioView";
import CRMView, { type PestaniaCRM } from "../components/CRMView";
import CalendarioView from "../components/CalendarioView";
import GastosView, { type Subarea } from "../components/GastosView";
import FijosView from "../components/FijosView";
import DecisionsView from "../components/DecisionsView";
import LearningsView from "../components/LearningsView";
import AjustesNegocio from "../components/AjustesNegocio";
import ProfileView, { type ParteCuenta } from "../components/ProfileView";
import Soporte from "../components/Soporte";
import Cajas from "../components/negocio/Cajas";
import CerrarMes from "../components/negocio/CerrarMes";
import LeerComprobante from "../components/negocio/LeerComprobante";
import Recordar from "../components/negocio/Recordar";
import LeerExtracto from "../components/extracto/LeerExtracto";
import { ProveedorEspacio } from "../components/EspacioContext";
import {
  destinoDesdeUrl,
  esLugar,
  espacioDe,
  nombreDeDestino,
  parteValida,
  seccionDeParte,
  type Destino,
  type Espacio,
  type FuncionOcultable,
  type Lugar,
  type SeccionId,
} from "../components/espacios";
import Aprobaciones from "../components/shell/Aprobaciones";
import { BarraSuperior, Muelle } from "../components/shell/Barras";
import Capturar from "../components/shell/Capturar";
import EosPay from "../components/shell/EosPay";
import Escudo from "../components/shell/Escudo";
import Hoja from "../components/shell/Hoja";
import { BuscadorFunciones, FuncionesEncontradas } from "../components/shell/BuscadorFunciones";
import InicioNegocio from "../components/shell/InicioNegocio";
import InicioPersonal from "../components/shell/InicioPersonal";
import ListaChats, { type ListaChatsProps } from "../components/shell/ListaChats";
import Mas from "../components/shell/Mas";
import MenuLateral, { type OpcionEspacio } from "../components/shell/MenuLateral";
import PorVencer from "../components/shell/PorVencer";
import MeDeben from "../components/medeben/MeDeben";
import Prestamos from "../components/prestamos/Prestamos";
import Presupuestos from "../components/presupuestos/Presupuestos";
import TipoDeCambio from "../components/cambio/TipoDeCambio";
import { TextosDe } from "../components/regional/ProveedorRegional";
import TextosDeSeccion from "../components/regional/TextosDeSeccion";
import Proximamente from "../components/shell/Proximamente";
import Seccion from "../components/shell/Seccion";
import { ProveedorShell, type Shell, type TipoCaptura } from "../components/shell/ShellContext";

import { useEscape } from "../components/useEscape";
import { useTema } from "../components/useTema";
import { useBriefing } from "../hooks/useBriefing";
import { tieneTituloPorDefecto, useConversations } from "../hooks/useConversations";
import { useChat } from "../hooks/useChat";
import { useBusquedaChats } from "../hooks/useBusquedaChats";

import type { Escudo as DatosEscudo } from "@/lib/finanzas/escudo";
import { revisarAdjuntos } from "@/lib/eos/adjuntos";
import { ErrorConAviso, type Aviso } from "@/lib/regional/aviso";
import { convertirArchivoABase64 } from "../services/uploads";
import { textoParaCompartir } from "../services/supabaseChat";
import type { ArchivoAdjunto } from "../types/chat";

function formatearTamanio(bytes?: number): string {
  if (!bytes || bytes <= 0) return "";

  const unidades = ["B", "KB", "MB", "GB"];
  const indice = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), unidades.length - 1);

  const valor = bytes / 1024 ** indice;
  const decimales = indice === 0 || valor >= 10 ? 0 : 1;

  return `${valor.toFixed(decimales)} ${unidades[indice]}`;
}

function obtenerEtiquetaArchivo(archivo: ArchivoAdjunto, imagen: string, otro: string): string {
  const tipo = archivo.tipo.toLowerCase();
  const extension = archivo.extension || archivo.nombre.split(".").pop()?.toLowerCase() || "";

  if (tipo.startsWith("image/")) return imagen;
  if (tipo === "application/pdf" || extension === "pdf") return "PDF";
  if (tipo.includes("word") || ["doc", "docx"].includes(extension)) return "WORD";
  if (tipo.includes("excel") || tipo.includes("spreadsheet") || ["xls", "xlsx"].includes(extension)) return "EXCEL";
  if (tipo === "text/csv" || extension === "csv") return "CSV";
  if (tipo === "text/plain" || extension === "txt") return "TXT";

  return extension ? extension.toUpperCase() : otro;
}

/** Lo que se dice cuando un archivo no se pudo leer y no se sabe por qué. */
const ILEGIBLE: Aviso = { clave: "archivo_ilegible" };

/** El último espacio usado en este dispositivo. En una cookie, para que el servidor ya arme el correcto. */
const COOKIE_ESPACIO = "eos-espacio";
const CLAVE_MONTOS = "eos-montos-ocultos";

/** Marca las entradas del historial que abrió la app: solo esas se pueden deshacer con "Volver". */
const MARCA_HISTORIAL = "eosSeccion";

/** Un rol nuevo que no esté en `mensajes/` se muestra tal cual. */
const claveDeRol = (rol: string) => `menu.roles.${rol}` as "menu.roles.administrador";

type Abierta = { id: SeccionId; parte: string };

type Empresa = {
  id: string;
  nombre: string;
  rol: string;
  activa: boolean;
  funciones_ocultas: FuncionOcultable[];
};

/** Las secciones que muestran partes de cada pantalla grande. */
const DE_GASTOS: SeccionId[] = ["movimientos", "pagos", "cuentas", "metas", "informes"];
const DE_GESTION: SeccionId[] = ["ventas", "compras", "catalogo", "numeros"];

/**
 * Lo que el servidor ya averiguó antes de mandar la página (ver `page.tsx`).
 * Viene completo salvo que la sesión no se pudiera leer ahí, en cuyo caso el
 * cliente lo resuelve solo, como antes.
 */
export type DatosIniciales = {
  usuarioId: string;
  nombre: string;
  plan: string;
  email: string;
  rubro: string | null;
};

/** Con qué abrir: lo que pide el enlace y el último espacio usado. */
export type Llegada = { vista: string | null; parte: string | null; espacio: Espacio };

export default function EOSPage({ inicial, llegada }: { inicial: DatosIniciales | null; llegada: Llegada }) {
  const t = useTranslations("marco");
  const tc = useTranslations("common");
  const th = useTranslations("chat");
  /*
   * Arranca con lo que resolvió el servidor, así el saludo sale bien en el
   * primer pintado. Antes esto empezaba en "Usuario" y el nombre real llegaba
   * después de dos viajes a Supabase desde el navegador: se leía "Buenas
   * tardes, Usuario" y recién después saltaba al nombre del cliente.
   *
   * Si el servidor no pudo (`inicial` en null), queda vacío y lo resuelve
   * `iniciarEOS`; mientras tanto ninguna pantalla inventa un nombre.
   */
  const [nombre, setNombre] = useState(inicial?.nombre ?? "");
  // El rubro que eligió al empezar: da ejemplos suyos en el chat vacío.
  const [rubro, setRubro] = useState<string | null>(inicial?.rubro ?? null);
  const [plan, setPlan] = useState(inicial?.plan ?? "free");
  const [email, setEmail] = useState(inicial?.email ?? "");
  const [usuarioId, setUsuarioId] = useState(inicial?.usuarioId ?? "");
  const [usuarioCargado, setUsuarioCargado] = useState(Boolean(inicial));

  // El enlace puede pedir una sección, una parte y hasta un espacio.
  const [pedido] = useState(() => destinoDesdeUrl(llegada.vista, llegada.parte));
  const destinoPedido = pedido?.destino ?? "inicio";
  const [lugar, setLugar] = useState<Lugar>(esLugar(destinoPedido) ? destinoPedido : "inicio");
  const [seccion, setSeccion] = useState<Abierta | null>(
    esLugar(destinoPedido) ? null : { id: destinoPedido, parte: parteValida(destinoPedido, pedido?.parte) },
  );
  /** La sección que se está yendo: sigue dibujada hasta que termina de salir. */
  const [saliendo, setSaliendo] = useState(false);
  const [espacio, setEspacio] = useState<Espacio>(pedido?.espacio ?? espacioDe(destinoPedido) ?? llegada.espacio);

  const [empresas, setEmpresas] = useState<Empresa[]>([]);
  const [puedoAdministrar, setPuedoAdministrar] = useState(false);
  const [fijosVencidos, setFijosVencidos] = useState(0);
  const [escudo, setEscudo] = useState<DatosEscudo | null>(null);
  const cobros = escudo?.hallazgos.length ?? 0;
  const [aprobaciones, setAprobaciones] = useState(0);
  const [busqueda, setBusqueda] = useState("");
  const [busquedaMas, setBusquedaMas] = useState("");
  const [busquedaInicio, setBusquedaInicio] = useState("");
  const [menuAbierto, setMenuAbierto] = useState(false);
  /** Los lugares que se deslizaron: algo pasa por debajo de la barra de arriba. */
  const [bajada, setBajada] = useState<Record<Lugar, boolean>>({ inicio: false, chat: false, mas: false });
  const [hoja, setHoja] = useState<"captura" | "chats" | null>(null);
  const [tipoCaptura, setTipoCaptura] = useState<TipoCaptura | undefined>(undefined);
  const [aviso, setAviso] = useState("");
  const [montosOcultos, setMontosOcultos] = useState(false);
  /** Sube cuando se anotó algo o cambió algo que los Inicios muestran. */
  const [version, setVersion] = useState(0);
  const refrescar = useCallback(() => setVersion((v) => v + 1), []);

  const fotoRef = useRef<HTMLInputElement | null>(null);
  const archivoRef = useRef<HTMLInputElement | null>(null);
  const gesto = useRef<{ x: number; y: number } | null>(null);

  const destino: Destino = seccion && !saliendo ? seccion.id : lugar;
  const chatRef = useRef<HTMLDivElement | null>(null);

  const tema = useTema();

  const {
    briefingVisible,
    history: briefingHistory,
    scoreHistory,
    scoreSeries,
    scoreDiagnostico,
    isStale: briefingIsStale,
    loading: briefingLoading,
    refreshing: briefingRefreshing,
    error: briefingError,
    cargarBriefing,
    refresh: refreshBriefing,
  } = useBriefing(nombre);

  const {
    conversacionId,
    conversaciones,
    historial,
    setHistorial,
    cargarConversaciones,
    nuevaConversacion,
    abrirConversacion,
    actualizarTituloSiHaceFalta,
    mejorarTitulo,
    renombrar,
    archivar,
    eliminar,
  } = useConversations();

  const nuevaConversacionEnEspacio = useCallback(
    (id: string) => nuevaConversacion(id, espacio),
    [nuevaConversacion, espacio],
  );

  const { mensaje, setMensaje, cargando, fase, vivo, archivosAdjuntos, setArchivosAdjuntos, cita, setCita, enviarMensaje, regenerarRespuesta } = useChat({
    usuarioId,
    nombre,
    plan,
    conversacionId,
    historial,
    setHistorial,
    nuevaConversacion: nuevaConversacionEnEspacio,
    actualizarTituloSiHaceFalta,
    cargarBriefing,
    alResponder: (id) => void mejorarTitulo(id),
    // Lo que decide qué datos recibe el modelo en este mensaje (v259): en
    // "Mi negocio" no viaja la plata de la persona, y al revés.
    espacio,
  });

  async function iniciarEOS() {
    const supabase = createClient();

    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      window.location.replace("/login");
      return;
    }

    const { data: usuario } = await supabase
      .from("usuarios")
      .select("nombre, plan, email")
      .eq("id", user.id)
      .maybeSingle();

    const nombreUsuario = usuario?.nombre ?? user.user_metadata?.nombre ?? user.email?.split("@")[0] ?? "Usuario";

    const planUsuario = usuario?.plan ?? "free";

    setUsuarioId(user.id);
    setNombre(nombreUsuario);
    setRubro(typeof user.user_metadata?.rubro === "string" ? user.user_metadata.rubro : null);
    setPlan(planUsuario);
    setEmail(usuario?.email ?? user.email ?? "");
    setUsuarioCargado(true);

    await cargarBriefing(user.id);
  }

  useEffect(() => {
    const timeout = window.setTimeout(() => void iniciarEOS(), 0);
    return () => window.clearTimeout(timeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /*
   * El historial de chats es de cada espacio: Personal y el negocio no
   * comparten conversaciones. Se recarga cada vez que el espacio activo
   * cambia, además de la primera vez que se conoce el usuario.
   */
  useEffect(() => {
    if (!usuarioCargado || !usuarioId) return;
    void cargarConversaciones(usuarioId, espacio);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [usuarioCargado, usuarioId, espacio]);

  const enChat = lugar === "chat";
  useEffect(() => {
    if (historial.length === 0) return;
    const timeout = window.setTimeout(() => {
      chatRef.current?.scrollTo({ top: chatRef.current.scrollHeight, behavior: "smooth" });
    }, 100);

    return () => window.clearTimeout(timeout);
  }, [historial, enChat]);

  useEscape(menuAbierto, () => setMenuAbierto(false));

  useEffect(() => {
    if (!aviso) return;
    const timeout = window.setTimeout(() => setAviso(""), 3800);
    return () => window.clearTimeout(timeout);
  }, [aviso]);

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      try {
        setMontosOcultos(window.localStorage.getItem(CLAVE_MONTOS) === "si");
      } catch {
        // Sin almacenamiento: los montos se ven.
      }
    }, 0);
    return () => window.clearTimeout(timeout);
  }, []);

  function alternarMontos() {
    const nuevo = !montosOcultos;
    setMontosOcultos(nuevo);
    try {
      window.localStorage.setItem(CLAVE_MONTOS, nuevo ? "si" : "no");
    } catch {
      // Sin almacenamiento, dura lo que dura la sesión.
    }
  }

  async function manejarNuevoChat() {
    if (!usuarioId) return;

    await nuevaConversacion(usuarioId, espacio);
    setHoja(null);
    irA("chat");
  }

  /*
   * Se ACUMULAN, no se reemplazan.
   *
   * Alguien que quiere mandar seis fotos las elige de a tandas: tres del
   * carrete, después la que sacó recién. Si cada selección pisara la anterior,
   * el segundo toque le borraría las tres primeras sin decir nada.
   */
  async function manejarArchivos(files: File[]) {
    const nuevos: ArchivoAdjunto[] = [];

    for (const file of files) {
      try {
        nuevos.push(await convertirArchivoABase64(file));
      } catch (error) {
        console.error("No se pudo cargar el archivo:", error);
        const { clave, datos } = error instanceof ErrorConAviso ? error.aviso : ILEGIBLE;
        window.alert(th(`avisos.${clave}`, datos ?? {}));
      }
    }

    if (nuevos.length === 0) return;

    const juntos = [...archivosAdjuntos, ...nuevos];
    const rechazo = revisarAdjuntos(juntos);

    if (rechazo) {
      window.alert(th(`avisos.${rechazo.clave}`, rechazo.datos ?? {}));
      return;
    }

    // El campo no se llena solo: lo que se escribe es de la persona. Si manda
    // las fotos sin texto, `useChat` completa el pedido para EOS y la burbuja
    // muestra solo las fotos.
    setArchivosAdjuntos(juntos);
  }

  async function manejarAbrirConversacion(id: string) {
    await abrirConversacion(id);
    setHoja(null);
    irA("chat");
  }

  const activarEspacio = useCallback((nuevo: Espacio) => {
    setEspacio(nuevo);
    try {
      document.cookie = `${COOKIE_ESPACIO}=${nuevo}; path=/eos; max-age=31536000; samesite=lax`;
    } catch {
      // Sin cookies: no pasa nada, solo no se recuerda.
    }
  }, []);

  /** Lo que se ve, según un destino. No toca la dirección. */
  const mostrar = useCallback(
    (nuevo: Destino, parte?: string) => {
      setMenuAbierto(false);
      if (esLugar(nuevo)) {
        setLugar(nuevo);
        setSaliendo(true);
        return;
      }
      setSaliendo(false);
      setSeccion({ id: nuevo, parte: parteValida(nuevo, parte) });
      const suyo = espacioDe(nuevo);
      if (suyo) activarEspacio(suyo);
    },
    [activarEspacio],
  );

  /*
   * Ir a un lugar o abrir una sección.
   *
   * El destino queda en la dirección (`?vista=`, `?parte=`) sin recargar: al
   * refrescar o al volver a abrir la app instalada, la persona sigue donde
   * estaba. Cada sección suma una entrada al historial, así que el "atrás" del
   * teléfono la cierra en vez de salir de EOS.
   */
  const irA = useCallback(
    (nuevo: Destino, parte?: string) => {
      const desde = new URL(window.location.href);
      const url = new URL(desde);
      url.searchParams.delete("parte");
      if (nuevo === "inicio") url.searchParams.delete("vista");
      else url.searchParams.set("vista", nuevo);
      if (!esLugar(nuevo) && parte) url.searchParams.set("parte", parte);

      const vistaActual = destinoDesdeUrl(desde.searchParams.get("vista"))?.destino ?? "inicio";
      if (url.href !== desde.href) {
        // Entre lugares no se apila nada: el "atrás" no tiene que recorrer pestañas.
        if (esLugar(nuevo) && esLugar(vistaActual)) {
          window.history.replaceState(window.history.state, "", url);
          if (nuevo === "inicio") refrescar();
        } else window.history.pushState({ [MARCA_HISTORIAL]: true }, "", url);
      }
      mostrar(nuevo, parte);
    },
    [mostrar, refrescar],
  );

  useEffect(() => {
    const alVolver = () => {
      const p = new URLSearchParams(window.location.search);
      const a = destinoDesdeUrl(p.get("vista"), p.get("parte"));
      mostrar(a?.destino ?? "inicio", a?.parte);
    };
    window.addEventListener("popstate", alVolver);
    return () => window.removeEventListener("popstate", alVolver);
  }, [mostrar]);

  const abrirChat = useCallback(() => irA("chat"), [irA]);

  /** La flecha de arriba de una sección. */
  function volver() {
    if (window.history.state?.[MARCA_HISTORIAL]) window.history.back();
    else irA(lugar);
  }

  function cambiarParte(parte: string) {
    if (!seccion) return;
    const url = new URL(window.location.href);
    url.searchParams.set("vista", seccion.id);
    url.searchParams.set("parte", parte);
    window.history.replaceState(window.history.state, "", url);
    setSeccion({ id: seccion.id, parte });
  }

  const cargarEmpresas = useCallback(async () => {
    try {
      const r = await fetch("/api/empresa", { cache: "no-store" });
      if (!r.ok) return;
      const datos = await r.json();
      setEmpresas((datos?.empresas ?? []) as Empresa[]);
      setPuedoAdministrar(datos?.puedo_administrar === true);
    } catch {
      // Sin la lista, el selector muestra "Mi negocio" y todo lo demás sigue andando.
    }
  }, []);

  useEffect(() => {
    if (!usuarioCargado) return;
    const timeout = window.setTimeout(() => void cargarEmpresas(), 0);
    return () => window.clearTimeout(timeout);
  }, [usuarioCargado, cargarEmpresas]);

  const empresaActiva = empresas.find((e) => e.activa) ?? empresas[0] ?? null;
  const funcionesOcultas = useMemo(() => empresaActiva?.funciones_ocultas ?? [], [empresaActiva]);

  /*
   * Si el negocio apagó el catálogo o los clientes y alguien llega por un
   * enlace viejo a esa sección, va al Inicio en vez de a una pantalla que el
   * menú no muestra.
   */
  useEffect(() => {
    if (!seccion || saliendo || !funcionesOcultas.includes(seccion.id as FuncionOcultable)) return;
    const timeout = window.setTimeout(() => irA("inicio"), 0);
    return () => window.clearTimeout(timeout);
  }, [seccion, saliendo, funcionesOcultas, irA]);

  /** Cuántos fijos del espacio activo vencieron o están por vencer sin registrar. Se avisa en el Inicio y en el menú. */
  useEffect(() => {
    if (!usuarioCargado) return;
    let vigente = true;
    fetch(`/api/finanzas/fijos?ambito=${espacio}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((datos) => {
        if (!vigente || !datos) return;
        const lista = (datos.fijos ?? []) as { estado?: { estado?: string } }[];
        setFijosVencidos(lista.filter((f) => f.estado?.estado === "vencido").length);
      })
      .catch(() => undefined);
    return () => {
      vigente = false;
    };
  }, [usuarioCargado, espacio, version]);

  /** Los cobros que el Escudo señaló en el espacio activo. */
  useEffect(() => {
    if (!usuarioCargado) return;
    let vigente = true;
    fetch(`/api/finanzas/escudo?ambito=${espacio}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((datos) => {
        // Sin respuesta no se arrastra lo del otro espacio.
        if (vigente) setEscudo(Array.isArray(datos?.hallazgos) ? { comisiones_90_dias: [], ...datos } : null);
      })
      .catch(() => undefined);
    return () => {
      vigente = false;
    };
  }, [usuarioCargado, espacio, version]);

  useEffect(() => {
    if (!usuarioCargado) return;
    let vigente = true;
    fetch("/api/autonomy/approvals", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((datos) => {
        if (vigente && Array.isArray(datos?.approvals)) setAprobaciones(datos.approvals.length);
      })
      .catch(() => undefined);
    return () => {
      vigente = false;
    };
  }, [usuarioCargado, version]);

  const primerNombre = nombre.trim().split(/\s+/)[0] || tc("espacios.personal");

  const opcionesEspacio: OpcionEspacio[] = useMemo(
    () => [
      { clave: "personal", espacio: "personal", nombre: tc("espacios.personal"), detalle: t("mas.tu_plata") },
      ...(empresas.length > 0
        ? empresas.map((e) => ({
            clave: e.id,
            espacio: "negocio" as const,
            nombre: e.nombre,
            detalle: e.rol === "propietario"
                ? t("mas.tu_negocio")
                : t("menu.invitado", {
                    rol: t.has(claveDeRol(e.rol)) ? t(claveDeRol(e.rol)) : e.rol.replace("_", " "),
                  }),
          }))
        : [{ clave: "negocio", espacio: "negocio" as const, nombre: t("menu.mi_negocio"), detalle: t("mas.tu_negocio") }]),
    ],
    [empresas, t, tc],
  );

  const claveEspacioActivo = espacio === "personal" ? "personal" : (empresaActiva?.id ?? "negocio");
  const nombreEspacio = espacio === "personal" ? primerNombre : (empresaActiva?.nombre ?? t("menu.mi_negocio"));

  async function elegirEspacio(opcion: OpcionEspacio) {
    if (opcion.espacio === "negocio" && empresaActiva && opcion.clave !== empresaActiva.id) {
      /*
       * Otro negocio: se cambia la empresa activa en el servidor (v114), que
       * es la que filtran ventas, compras, catálogo y clientes. Si falla, no
       * se cambia de espacio: mostrar el menú de un negocio con los datos de
       * otro sería peor que quedarse donde estaba.
       */
      try {
        const r = await fetch("/api/empresa", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ empresa_id: opcion.clave }),
        });
        if (!r.ok) throw new Error();
        await cargarEmpresas();
      } catch {
        window.alert(t("menu.error_negocio"));
        return;
      }
    }
    cambiarEspacio(opcion.espacio);
  }

  /*
   * Personal ⇄ Negocio. En Inicio, Chat y Más se queda en el mismo lugar: solo
   * cambian los números y las conversaciones. Una sección del otro espacio no
   * tiene sentido acá, así que se cierra.
   */
  function cambiarEspacio(nuevo: Espacio) {
    activarEspacio(nuevo);
    setBusquedaMas("");
    setMenuAbierto(false);
    if (seccion && !saliendo && espacioDe(seccion.id) !== null && espacioDe(seccion.id) !== nuevo) irA("inicio");
  }

  const avisosMenu: Partial<Record<string, number>> = {
    ...(fijosVencidos > 0 ? { [espacio === "personal" ? "pagos" : "compras"]: fijosVencidos } : {}),
    ...(cobros > 0 ? { escudo: cobros } : {}),
    ...(aprobaciones > 0 ? { aprobaciones } : {}),
  };

  function quitarArchivoAdjunto(indice: number) {
    setArchivosAdjuntos(archivosAdjuntos.filter((_, i) => i !== indice));
  }

  const { coincidencias, buscando } = useBusquedaChats(usuarioId, busqueda);

  const chats: ListaChatsProps = {
    abierta: destino === "chat" ? conversacionId : null,
    conversaciones,
    busqueda,
    coincidencias,
    buscando,
    onBusqueda: setBusqueda,
    onNuevo: () => void manejarNuevoChat(),
    onAbrir: (id) => void manejarAbrirConversacion(id),
    onRenombrar: renombrar,
    onArchivar: (id, archivarlo) => archivar(id, archivarlo, usuarioId, espacio),
    onEliminar: (id) => eliminar(id, usuarioId, espacio),
    onTextoParaCompartir: textoParaCompartir,
  };

  const shell: Shell = {
    irA,
    preguntar: (texto) => {
      irA("chat");
      // Si EOS todavía está contestando, la frase queda en la caja para mandarla después.
      if (cargando) setMensaje(texto);
      else void enviarMensaje(texto);
    },
    preguntarSobre: (tema) => {
      irA("chat");
      // Lo que ya estaba escrito no se pisa.
      if (!mensaje.trim()) setMensaje(`${t("seccion.sobre", { tema })} `);
    },
    capturar: (tipo) => {
      setTipoCaptura(tipo);
      setHoja("captura");
    },
    sacarFoto: () => fotoRef.current?.click(),
    subirArchivo: () => archivoRef.current?.click(),
    avisar: setAviso,
    montosOcultos,
  };

  function recibirArchivos(evento: React.ChangeEvent<HTMLInputElement>) {
    const archivos = Array.from(evento.target.files ?? []);
    // Se limpia siempre: sin esto, volver a elegir el mismo archivo no dispara `change`.
    evento.target.value = "";
    if (archivos.length === 0) return;
    void manejarArchivos(archivos);
    irA("chat");
  }

  // Lo que era Dashboard: hallazgos, indicadores y el puntaje, tal cual.
  const indicadores = (
    <div className="incrustado">
      <DashboardView
        key={`${usuarioId}-${nombre}`}
        briefing={briefingVisible}
        briefingHistory={briefingHistory}
        scoreHistory={scoreHistory}
        scoreSeries={scoreSeries}
        scoreDiagnostico={scoreDiagnostico}
        plan={plan}
        totalConversations={conversaciones.length}
        totalMessages={historial.length}
        onOpenChat={() => irA("chat")}
      />
    </div>
  );

  /** Lo que va adentro de una sección. Las pantallas son las de siempre, sin su encabezado. */
  function contenidoDe({ id, parte }: Abierta): React.ReactNode {
    if (id === "sin-burocracia") return <Proximamente id={id} />;
    if (!usuarioCargado) {
      return (
        <div className="neg-loading" role="status">
          <span /> {tc("estados.cargando")}
        </div>
      );
    }

    if (id === "eos-pay") return <EosPay />;
    if (id === "escudo") return <Escudo key={espacio} espacio={espacio} onCambio={refrescar} />;
    if (parte === "prestamos") {
      return (
        <Suspense fallback={null}>
          <TextosDe archivo="loans">
            <Prestamos key={`${espacio}-${empresaActiva?.id ?? ""}`} espacio={espacio} />
          </TextosDe>
        </Suspense>
      );
    }
    if (id === "presupuestos") {
      return (
        <Suspense fallback={null}>
          <TextosDe archivo="budgets">
            <Presupuestos key={`${espacio}-${empresaActiva?.id ?? ""}`} espacio={espacio} />
          </TextosDe>
        </Suspense>
      );
    }
    if (id === "cambio") {
      return (
        <Suspense fallback={null}>
          <TextosDe archivo="cambio">
            <TipoDeCambio />
          </TextosDe>
        </Suspense>
      );
    }
    if (id === "ventas" && (parte === "recordar" || parte === "comprobante")) {
      return (
        <TextosDeSeccion archivo="cobros">
          {parte === "recordar" ? (
            <Recordar key={empresaActiva?.id ?? ""} />
          ) : (
            <LeerComprobante key={empresaActiva?.id ?? ""} onCobrado={refrescar} />
          )}
        </TextosDeSeccion>
      );
    }
    if (id === "numeros" && parte === "cierre") {
      return (
        <TextosDeSeccion archivo="cierre">
          <CerrarMes key={empresaActiva?.id ?? ""} />
        </TextosDeSeccion>
      );
    }
    if (id === "movimientos" && parte === "extracto") {
      return (
        <TextosDeSeccion archivo="extracto">
          <LeerExtracto onGuardado={refrescar} />
        </TextosDeSeccion>
      );
    }
    if (id === "cuentas" && parte === "me-deben") {
      return (
        <TextosDeSeccion archivo="medeben">
          <MeDeben onCambio={refrescar} />
        </TextosDeSeccion>
      );
    }
    if (parte === "vencer") return <PorVencer key={espacio} espacio={espacio} />;
    if (id === "pagos" && parte === "fijos") return <FijosView key="personal" ambito="personal" />;
    if (id === "compras" && parte === "fijos") return <FijosView key="negocio" ambito="negocio" />;
    if (id === "numeros" && parte === "caja") return <Cajas />;
    if (id === "numeros" && parte === "briefing") {
      return (
        <BriefingView
          briefing={briefingVisible}
          loading={briefingLoading}
          refreshing={briefingRefreshing}
          error={briefingError}
          isStale={briefingIsStale}
          historyCount={briefingHistory.length}
          onRefresh={refreshBriefing}
          onGoToDecisions={() => irA("decisiones")}
        />
      );
    }

    if (DE_GASTOS.includes(id) || (id === "ajustes" && parte === "base")) {
      return (
        <GastosView
          key={version}
          parte={parte as Subarea}
          onIrAParte={(p) => irA(seccionDeParte("personal", p), p)}
          onAnotar={() => shell.capturar()}
        />
      );
    }
    if (DE_GESTION.includes(id)) {
      return <NegocioView key={empresaActiva?.id ?? ""} parte={parte as Pestania} indicadores={indicadores} />;
    }

    switch (id) {
      case "clientes":
        return <CRMView key={empresaActiva?.id ?? ""} parte={parte as PestaniaCRM} onIrAParte={cambiarParte} />;
      case "agenda":
        return <CalendarioView />;
      case "decisiones":
        return parte === "aprendizajes" ? <LearningsView /> : <DecisionsView />;
      case "aprobaciones":
        return <Aprobaciones onCambio={refrescar} />;
      case "ayuda":
        return <Soporte pantalla={nombreDeDestino(lugar)} abiertoInicial />;
      case "ajustes":
        return parte === "negocio" ? (
          <AjustesNegocio
            empresaId={empresaActiva?.id ?? null}
            funcionesOcultas={funcionesOcultas}
            puedoAdministrar={puedoAdministrar}
            onFuncionesCambiadas={(ocultas) =>
              setEmpresas((lista) =>
                lista.map((e) => (e.id === empresaActiva?.id ? { ...e, funciones_ocultas: ocultas } : e)),
              )
            }
          />
        ) : (
          <ProfileView
            parte={parte as ParteCuenta}
            nombre={nombre}
            email={email}
            usuarioId={usuarioId}
            conversaciones={conversaciones.length}
            tema={tema}
          />
        );
      default:
        return null;
    }
  }

  const conSeccion = seccion !== null && !saliendo;
  const vista = (de: Lugar) => ({
    className: `eo-vista${lugar === de ? " activa" : ""}`,
    // En la captura, porque el chat se desliza en una caja de adentro.
    onScrollCapture: (e: React.UIEvent<HTMLElement>) => {
      const caja = e.target as HTMLElement;
      if (!caja.matches(".eo-vista, .messages")) return;
      const nueva = caja.scrollTop > 4;
      setBajada((v) => (v[de] === nueva ? v : { ...v, [de]: nueva }));
    },
    inert: lugar !== de,
  });

  return (
    <ProveedorEspacio value={{ espacio, nombre: nombreEspacio }}>
      <ProveedorShell value={shell}>
        <div
          className="eos-app"
          data-eos-theme={tema.aplicado === "oscuro" ? "dark" : "light"}
          data-menu={menuAbierto ? "" : undefined}
          data-montos={montosOcultos ? "ocultos" : undefined}
        >
          <div className="eo-marco">
            <MenuLateral
              destino={destino}
              espacio={espacio}
              opciones={opcionesEspacio}
              claveActiva={claveEspacioActivo}
              ocultas={funcionesOcultas}
              avisos={avisosMenu}
              abierto={menuAbierto}
              onElegir={(o) => void elegirEspacio(o)}
              onEspacio={cambiarEspacio}
              nombre={nombre}
              onChats={() => setHoja("chats")}
              onNuevoChat={chats.onNuevo}
            />

            <div
              className="eo-escena"
              /* Desde el borde izquierdo: abre el menú, o vuelve si hay una sección abierta. */
              onTouchStart={(e) => {
                const t = e.touches[0];
                gesto.current = t.clientX < 28 && e.touches.length === 1 ? { x: t.clientX, y: t.clientY } : null;
              }}
              onTouchEnd={(e) => {
                const inicio = gesto.current;
                gesto.current = null;
                if (!inicio) return;
                const t = e.changedTouches[0];
                const dx = t.clientX - inicio.x;
                if (dx < 64 || Math.abs(t.clientY - inicio.y) > dx * 0.6) return;
                if (conSeccion) volver();
                else if (!menuAbierto) setMenuAbierto(true);
              }}
            >
              <div className={`eo-fondo${conSeccion ? " atras" : ""}`} inert={conSeccion || menuAbierto}>
                <BarraSuperior
                  lugar={lugar}
                  corrida={bajada[lugar]}
                  espacio={espacio}
                  nombre={nombre}
                  onMenu={() => setMenuAbierto(true)}
                  onEspacio={cambiarEspacio}
                  onChats={() => setHoja("chats")}
                  onOcultarMontos={alternarMontos}
                />

                <main {...vista("inicio")}>
                  {!usuarioCargado ? null : espacio === "personal" ? (
                    <InicioPersonal version={version} vencidos={fijosVencidos} escudo={escudo} aprobaciones={aprobaciones} />
                  ) : (
                    <>
                      <div className="eo-columna con-inicio">
                        <BuscadorFunciones valor={busquedaInicio} onCambiar={setBusquedaInicio} />
                        {busquedaInicio.trim() ? (
                          <FuncionesEncontradas texto={busquedaInicio} espacio={espacio} ocultas={funcionesOcultas} />
                        ) : null}
                      </div>
                      {/* Se esconde en vez de desmontarse: al borrar la búsqueda no vuelve a leer todo. */}
                      <div hidden={Boolean(busquedaInicio.trim())}>
                        <InicioNegocio
                          key={empresaActiva?.id ?? ""}
                          version={version}
                          vencidos={fijosVencidos}
                          escudo={escudo}
                          aprobaciones={aprobaciones}
                          briefing={
                            briefingVisible.briefing_date && !briefingIsStale
                              ? (briefingVisible.titulo_dia ?? briefingVisible.resumen ?? null)
                              : null
                          }
                          indicadores={indicadores}
                        />
                      </div>
                    </>
                  )}
                </main>

                {/* Siempre montado: escucha lo que se comparte desde otras apps y los toques de los avisos. */}
                <main {...vista("chat")}>
                  <ChatView
                    espacio={espacio}
                    historial={historial}
                    nombre={nombre}
                    mensaje={mensaje}
                    cargando={cargando}
                    fase={fase}
                    vivo={vivo}
                    archivosAdjuntos={archivosAdjuntos}
                    cita={cita}
                    onCitaChange={setCita}
                    chatRef={chatRef}
                    onMensajeChange={setMensaje}
                    onEnviar={(texto) => enviarMensaje(texto)}
                    onArchivosSeleccionados={manejarArchivos}
                    onQuitarArchivo={quitarArchivoAdjunto}
                    obtenerEtiquetaArchivo={(archivo) => obtenerEtiquetaArchivo(archivo, th("caja.imagen"), th("caja.archivo"))}
                    formatearTamanio={formatearTamanio}
                    onRegenerar={regenerarRespuesta}
                    cuentaNueva={conversaciones.length > 0 && conversaciones.every(tieneTituloPorDefecto)}
                    rubro={rubro}
                    usuarioCargado={usuarioCargado}
                    onCompartido={abrirChat}
                  />
                </main>

                <main {...vista("mas")}>
                  <Mas
                    espacio={espacio}
                    ocultas={funcionesOcultas}
                    busqueda={busquedaMas}
                    onBusqueda={setBusquedaMas}
                    avisos={avisosMenu}
                    activo={lugar === "mas" && !conSeccion}
                  />
                </main>

                <Muelle lugar={lugar} espacio={espacio} />
              </div>

              {seccion ? (
                <Seccion
                  key={seccion.id}
                  id={seccion.id}
                  parte={seccion.parte}
                  nombre={nombre}
                  saliendo={saliendo}
                  onParte={cambiarParte}
                  onVolver={volver}
                  onSalio={() => {
                    setSeccion(null);
                    setSaliendo(false);
                    // En la sección pudo cambiar algo que el Inicio muestra.
                    refrescar();
                  }}
                >
                  {contenidoDe(seccion)}
                </Seccion>
              ) : null}

              {/* Oscurece la pantalla corrida y pone la X donde estaba el botón del menú. */}
              <button
                type="button"
                className="eo-tapa"
                aria-label={t("barra.cerrar_menu")}
                inert={!menuAbierto}
                onClick={() => setMenuAbierto(false)}
              >
                <span className="eo-redondo">
                  <X size={22} />
                </span>
              </button>
            </div>
          </div>

          <Hoja
            abierta={hoja === "captura"}
            titulo={
              tipoCaptura === "venta"
                ? t("capturar.titulo_venta")
                : tipoCaptura === "compra"
                  ? t("capturar.titulo_compra")
                  : t("capturar.titulo")
            }
            onCerrar={() => setHoja(null)}
          >
            <Capturar espacio={espacio} tipo={tipoCaptura} onCerrar={() => setHoja(null)} onAnotado={refrescar} />
          </Hoja>

          <Hoja abierta={hoja === "chats"} titulo={t("barra.conversaciones")} onCerrar={() => setHoja(null)}>
            <ListaChats {...chats} />
          </Hoja>

          <div className={`eo-toast${aviso ? " visible" : ""}`} role="status">
            {aviso}
          </div>

          <input ref={fotoRef} type="file" accept="image/*" capture="environment" hidden onChange={recibirArchivos} />
          <input ref={archivoRef} type="file" multiple hidden onChange={recibirArchivos} />
        </div>
      </ProveedorShell>
    </ProveedorEspacio>
  );
}
