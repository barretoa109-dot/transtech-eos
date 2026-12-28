import {
  ArrowLeftRight,
  BadgeCheck,
  CalendarClock,
  CalendarDays,
  ChartColumn,
  ChartLine,
  ChartPie,
  Coins,
  CreditCard,
  FolderClosed,
  LifeBuoy,
  Package,
  ScrollText,
  Settings,
  ShieldCheck,
  ShoppingCart,
  Tag,
  Target,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";

/**
 * Los espacios de EOS y el mapa de la app.
 *
 * ============================================================
 * TRES LUGARES Y UNA LISTA (23/12/2026)
 * ============================================================
 *
 * La app tiene tres lugares fijos —Inicio, Chat y Más— y todo lo demás es una
 * SECCIÓN que se abre encima. Cada sección dice para qué sirve en una línea y
 * se divide en partes, cada una con la suya. Es la organización que aprobó el
 * dueño: ninguna función se sacó, cambió dónde se encuentra.
 *
 * Este archivo es la única lista. De acá salen el menú, Más, el encabezado de
 * cada sección y los enlaces, así que agregar una parte es agregar una línea.
 *
 * Personal y Negocio siguen siendo dos espacios separados también en la base
 * (`ambito` desde la v136, `empresa_id` desde la v110).
 */

export type Espacio = "personal" | "negocio";

/** Los tres lugares de la barra de abajo. */
export type Lugar = "inicio" | "chat" | "mas";

export type SeccionId =
  | "movimientos"
  | "pagos"
  | "cuentas"
  | "metas"
  | "informes"
  | "ventas"
  | "compras"
  | "catalogo"
  | "clientes"
  | "numeros"
  | "presupuestos"
  | "cambio"
  | "escudo"
  | "agenda"
  | "decisiones"
  | "aprobaciones"
  | "ajustes"
  | "ayuda"
  | "sin-burocracia"
  | "eos-pay";

export type Destino = Lugar | SeccionId;

/** Lo que un negocio puede sacar de su menú (v232). */
export type FuncionOcultable = "catalogo" | "clientes";

export type Parte = {
  clave: string;
  etiqueta: string;
  /** Una línea que dice qué hay adentro y qué se puede hacer. */
  explica: string;
  /** Otras palabras con que se la busca. En español salen de `TAMBIEN`. */
  busca?: string;
  /** Solo se ofrece en este espacio. Sin esto, en los dos. */
  solo?: Espacio;
};

export type SeccionEOS = {
  id: SeccionId;
  etiqueta: string;
  /** Para qué sirve, en una línea. */
  detalle: string;
  Icono: LucideIcon;
  /** `null` = sirve en los dos espacios. */
  espacio: Espacio | null;
  partes: Parte[];
  /** Todavía no se puede usar: se explica y nada simula que funciona. */
  proximamente?: boolean;
};

export const SECCIONES: Record<SeccionId, SeccionEOS> = {
  movimientos: {
    id: "movimientos",
    etiqueta: "Movimientos",
    detalle: "Todo lo que entró y lo que salió",
    Icono: ArrowLeftRight,
    espacio: "personal",
    partes: [
      { clave: "movimientos", etiqueta: "Todo", explica: "Cada cosa que anotaste. Con el lápiz la corregís, con el tacho la borrás." },
      { clave: "fue", etiqueta: "En qué se fue", explica: "Tus gastos por categoría, del más grande al más chico." },
      { clave: "presupuesto", etiqueta: "Cuánto me queda", explica: "Lo que podés gastar en el día a día y cómo venís este mes." },
      { clave: "categorias", etiqueta: "Categorías", explica: "EOS clasifica solo. Vos corregís una vez y lo recuerda." },
      { clave: "extracto", etiqueta: "Leer extracto", explica: "Subí el extracto de tu banco y elegí qué se anota. No guarda nada sin tu sí." },
    ],
  },
  pagos: {
    id: "pagos",
    etiqueta: "Pagos",
    detalle: "Lo que vence y cuándo",
    Icono: CalendarClock,
    espacio: "personal",
    partes: [
      { clave: "fijos", etiqueta: "Fijos", explica: "Lo que pagás o cobrás todos los meses. Registrá el pago cuando lo hagas." },
      { clave: "calendario", etiqueta: "Calendario", explica: "Qué vence y qué cobrás, en orden, con el saldo que va quedando." },
      { clave: "curva", etiqueta: "Próximos 45 días", explica: "Cuánta plata vas a tener, contando pagos e ingresos fijos." },
      { clave: "vencer", etiqueta: "Por vencer", explica: "Lo que vence en 7 días. EOS te avisa una semana antes, 72 horas antes y el mismo día." },
    ],
  },
  cuentas: {
    id: "cuentas",
    etiqueta: "Cuentas y deudas",
    detalle: "Lo que tenés y lo que debés",
    Icono: Wallet,
    espacio: "personal",
    partes: [
      { clave: "cuentas", etiqueta: "Cuentas", explica: "Bancos, billeteras, cooperativas y efectivo. Si el saldo no coincide, ajustalo." },
      { clave: "tarjetas", etiqueta: "Tarjetas", explica: "Cuánto usaste, cuándo cierra y cuándo vence." },
      { clave: "deudas", etiqueta: "Deudas", explica: "A quién le debés y en qué orden te conviene pagar." },
      { clave: "me-deben", etiqueta: "Me deben", explica: "A quién le prestaste, cuánto falta y el recordatorio ya escrito. Lo enviás vos." },
      { clave: "prestamos", etiqueta: "Préstamos", explica: "Mirá cuánto pagarías antes de pedirlo y compará hasta tres ofertas." },
      { clave: "patrimonio", etiqueta: "Patrimonio", explica: "Lo que es tuyo menos lo que debés." },
    ],
  },
  metas: {
    id: "metas",
    etiqueta: "Metas",
    detalle: "Para qué estás guardando",
    Icono: Target,
    espacio: "personal",
    partes: [
      { clave: "objetivos", etiqueta: "Objetivos", explica: "Cada objetivo te dice cuánto guardar por mes para llegar." },
      { clave: "fondo", etiqueta: "Fondo de emergencia", explica: "Tu colchón para imprevistos: cuánto tenés y cuánto falta." },
      { clave: "comprar", etiqueta: "¿Puedo comprarlo?", explica: "Poné un precio y EOS te dice cómo quedás si lo comprás." },
    ],
  },
  informes: {
    id: "informes",
    etiqueta: "Informes",
    detalle: "Cómo venís y qué cambió",
    Icono: ChartColumn,
    espacio: "personal",
    partes: [
      { clave: "estoy", etiqueta: "¿Cómo estoy?", explica: "Tu puntaje, qué cambió y por qué." },
      { clave: "progreso", etiqueta: "Tu progreso", explica: "Cómo viene tu plata desde que empezaste." },
      { clave: "impacto", etiqueta: "Tu impacto", explica: "Lo que EOS hizo por vos este mes." },
      { clave: "balance", etiqueta: "Tu balance", explica: "Bajá tus movimientos en PDF, Excel o Word." },
    ],
  },

  ventas: {
    id: "ventas",
    etiqueta: "Ventas y cobros",
    detalle: "Lo vendido y lo que te deben",
    Icono: Tag,
    espacio: "negocio",
    partes: [
      { clave: "ventas", etiqueta: "Ventas", explica: "Anotá una venta, corregila, cobrala o hacé su comprobante." },
      { clave: "cobrar", etiqueta: "Por cobrar", explica: "Quién te debe, del atraso más viejo al más nuevo." },
      { clave: "recordar", etiqueta: "Recordar cobros", explica: "A quién escribirle hoy, con el mensaje listo. Lo enviás vos." },
      { clave: "comprobante", etiqueta: "Leer comprobante", explica: "Subí la transferencia que te mandó un cliente. EOS busca la venta y vos confirmás el cobro." },
    ],
  },
  compras: {
    id: "compras",
    etiqueta: "Compras y pagos",
    detalle: "Lo comprado y lo que debés",
    Icono: ShoppingCart,
    espacio: "negocio",
    partes: [
      { clave: "pagar", etiqueta: "Por pagar", explica: "Lo que les debés a tus proveedores y cuándo vence." },
      { clave: "compras", etiqueta: "Compras", explica: "Al anotar una compra se actualizan el stock y los costos. Acá también esperan tu sí las facturas que EOS leyó del correo." },
      { clave: "fijos", etiqueta: "Fijos", explica: "Lo que el negocio paga todos los meses." },
      { clave: "vencer", etiqueta: "Por vencer", explica: "Los pagos fijos y cuotas que vencen en 7 días. EOS te avisa una semana antes, 72 horas antes y el mismo día." },
      { clave: "prestamos", etiqueta: "Préstamos", explica: "Capital de trabajo o línea comercial: mirá cuánto pagaría el negocio y compará hasta tres ofertas." },
    ],
  },
  catalogo: {
    id: "catalogo",
    etiqueta: "Catálogo",
    detalle: "Tus precios y cuánto queda",
    Icono: Package,
    espacio: "negocio",
    partes: [
      { clave: "productos", etiqueta: "Productos", explica: "Precio, costo, foto y stock de cada cosa que vendés." },
      { clave: "inventario", etiqueta: "Inventario", explica: "Cuánta plata tenés en mercadería y qué no se mueve." },
    ],
  },
  clientes: {
    id: "clientes",
    etiqueta: "Clientes",
    detalle: "Quiénes son y a quién escribirle",
    Icono: Users,
    espacio: "negocio",
    partes: [
      { clave: "seguimientos", etiqueta: "Para retomar", explica: "A quién te conviene escribirle hoy." },
      { clave: "oportunidades", etiqueta: "Oportunidades", explica: "Ventas que todavía no cerraste, por etapa." },
      { clave: "contactos", etiqueta: "Contactos", explica: "La ficha de cada cliente y proveedor." },
      { clave: "conversaciones", etiqueta: "WhatsApp", explica: "Los mensajes de tus clientes, sin salir de EOS." },
    ],
  },
  numeros: {
    id: "numeros",
    etiqueta: "Números",
    detalle: "Si estás ganando y por qué",
    Icono: ChartLine,
    espacio: "negocio",
    partes: [
      { clave: "resultado", etiqueta: "Resultado", explica: "Lo que vendiste menos lo que gastaste." },
      { clave: "caja", etiqueta: "Caja", explica: "Contá la plata y decile a EOS cuánto hay. De ahí sale tu Saldo Libre Real." },
      { clave: "pronostico", etiqueta: "Pronóstico", explica: "Cómo puede venir la caja en los próximos 90 días." },
      { clave: "rentabilidad", etiqueta: "Rentabilidad", explica: "Cuánto te deja cada producto después del costo." },
      { clave: "indicadores", etiqueta: "Indicadores", explica: "Lo que EOS encontró en tu negocio y su puntaje." },
      { clave: "briefing", etiqueta: "Briefing del día", explica: "El resumen que EOS te prepara cada mañana." },
      { clave: "cierre", etiqueta: "Cerrar el mes", explica: "El IVA del mes, lo que falta resolver y el Excel para tu contador." },
    ],
  },

  presupuestos: {
    id: "presupuestos",
    etiqueta: "Presupuestos",
    detalle: "Cuánto pensás gastar y cómo venís",
    Icono: ChartPie,
    espacio: null,
    partes: [{ clave: "general", etiqueta: "General", explica: "Lo previsto contra lo que ya gastaste, por categoría." }],
  },
  cambio: {
    id: "cambio",
    etiqueta: "Tipo de cambio",
    detalle: "El oficial del Banco Central",
    Icono: Coins,
    espacio: null,
    partes: [{ clave: "oficial", etiqueta: "Oficial", explica: "Cuántos guaraníes vale cada moneda, según el Banco Central del Paraguay." }],
  },
  escudo: {
    id: "escudo",
    // Con guion que no corta, para que el nombre no se parta en "Anti-".
    etiqueta: "Escudo Anti‑Comisiones",
    detalle: "Cobros dobles, comisiones y suscripciones",
    Icono: ShieldCheck,
    espacio: null,
    partes: [
      { clave: "escudo", etiqueta: "Escudo Anti‑Comisiones", explica: "EOS te muestra los cobros que conviene mirar. Vos decidís si están bien." },
    ],
  },
  agenda: {
    id: "agenda",
    etiqueta: "Agenda",
    detalle: "Todo lo que tiene fecha, junto",
    Icono: CalendarDays,
    espacio: null,
    partes: [{ clave: "agenda", etiqueta: "Agenda", explica: "Pagos, cobros y eventos de Personal y del negocio." }],
  },
  decisiones: {
    id: "decisiones",
    etiqueta: "Decisiones",
    detalle: "Lo que decidiste y lo que EOS aprendió",
    Icono: ScrollText,
    espacio: null,
    partes: [
      { clave: "decisiones", etiqueta: "Decisiones", explica: "Lo que decidiste con EOS y cómo resultó." },
      { clave: "aprendizajes", etiqueta: "Aprendizajes", explica: "Los patrones que EOS comprobó con tus datos." },
    ],
  },
  aprobaciones: {
    id: "aprobaciones",
    etiqueta: "Aprobaciones",
    detalle: "Lo que EOS quiere hacer y espera tu sí",
    Icono: BadgeCheck,
    espacio: null,
    partes: [{ clave: "aprobaciones", etiqueta: "Aprobaciones", explica: "Estas acciones no se hacen hasta que las aprobás." }],
  },
  ajustes: {
    id: "ajustes",
    etiqueta: "Cuenta y ajustes",
    detalle: "Tu plan, avisos, conexiones y tu negocio",
    Icono: Settings,
    espacio: null,
    partes: [
      { clave: "cuenta", etiqueta: "Mi cuenta", explica: "Tus datos, el aspecto de la app y cómo salir." },
      { clave: "plan", etiqueta: "Mi plan", explica: "Qué tenés contratado, cuánto usaste y con qué pagás." },
      { clave: "avisos", etiqueta: "Avisos", explica: "Cuándo querés que EOS te escriba." },
      { clave: "conexiones", etiqueta: "Conexiones", explica: "WhatsApp y los correos de tu banco, para que EOS anote solo." },
      { clave: "base", etiqueta: "Mis datos base", explica: "Lo que EOS te preguntó una sola vez: tu punto de partida, tu reserva y tu ahorro." },
      { clave: "negocio", etiqueta: "Mi negocio", explica: "Equipo, facturación y qué secciones ves. Vale solo para este negocio." },
    ],
  },
  ayuda: {
    id: "ayuda",
    etiqueta: "Ayuda",
    detalle: "Escribinos si algo no anda",
    Icono: LifeBuoy,
    espacio: null,
    partes: [{ clave: "ayuda", etiqueta: "Ayuda", explica: "Contanos qué pasó y te respondemos a tu correo." }],
  },

  "sin-burocracia": {
    id: "sin-burocracia",
    etiqueta: "Sin Burocracia",
    detalle: "Tus papeles, y lo que te cobraron de más",
    Icono: FolderClosed,
    espacio: null,
    proximamente: true,
    partes: [{ clave: "sin-burocracia", etiqueta: "Sin Burocracia", explica: "" }],
  },
  "eos-pay": {
    id: "eos-pay",
    etiqueta: "EOS Pay",
    detalle: "Pagar lo que vence, desde EOS",
    Icono: CreditCard,
    espacio: null,
    proximamente: true,
    partes: [{ clave: "eos-pay", etiqueta: "EOS Pay", explica: "" }],
  },
};

const DE_PERSONAL: SeccionId[] = ["movimientos", "pagos", "cuentas", "metas", "informes"];
const DE_NEGOCIO: SeccionId[] = ["ventas", "compras", "catalogo", "clientes", "numeros"];
/** Las que sirven en los dos espacios. */
export const COMUNES: SeccionId[] = ["presupuestos", "cambio", "escudo", "agenda", "decisiones", "aprobaciones", "ajustes", "ayuda"];
export const PROXIMAMENTE: SeccionId[] = ["sin-burocracia", "eos-pay"];

/** Las secciones de un espacio, sin lo que el negocio apagó. */
export function seccionesDe(espacio: Espacio, ocultas: FuncionOcultable[] = []): SeccionEOS[] {
  const lista = espacio === "personal" ? DE_PERSONAL : DE_NEGOCIO;
  return lista.filter((id) => !ocultas.includes(id as FuncionOcultable)).map((id) => SECCIONES[id]);
}

const sinTildes = (t: string) =>
  t
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

/** Cómo le dice la gente a una parte cuando su texto no lo dice. Con "sección/parte". */
export const TAMBIEN: Record<string, string> = {
  "movimientos/movimientos": "gastos ingresos historial",
  "movimientos/extracto": "banco pdf csv ticket factura comprobante subir archivo",
  "pagos/fijos": "alquiler servicios cuotas suscripciones",
  "cuentas/deudas": "prestamos cuotas",
  "cuentas/me-deben": "deudores fiado preste prestado prestamos amigo cobrar recordar whatsapp",
  "cuentas/prestamos": "credito banco cooperativa interes tasa simular calculadora",
  "metas/objetivos": "ahorrar ahorros",
  "metas/comprar": "simular",
  "ventas/ventas": "vender factura facturar recibo ingresos",
  "ventas/cobrar": "deudores fiado cuentas",
  "ventas/recordar": "deudores fiado aviso mensaje whatsapp",
  "ventas/comprobante": "transferencia sipap foto pago recibido",
  "compras/pagar": "deudas proveedor",
  "compras/compras": "comprar gastos",
  "compras/fijos": "alquiler sueldos servicios",
  "compras/prestamos": "credito banco cooperativa interes tasa simular calculadora",
  "catalogo/productos": "servicios articulos",
  "catalogo/inventario": "stock deposito",
  "clientes/oportunidades": "presupuestos",
  "numeros/caja": "saldo efectivo arqueo",
  "numeros/resultado": "ganancia ganancias balance",
  "numeros/rentabilidad": "margen ganancia",
  "numeros/cierre": "contador iva impuestos libro excel factura",
  "presupuestos/general": "tope topes limite categoria gastar plan mensual",
  "cambio/oficial": "dolar dolares real reales euro peso cotizacion casa de cambio",
  "escudo/escudo": "banco debito duplicado repetido cargo reclamo",
  "agenda/agenda": "calendario vencimientos",
  "ajustes/cuenta": "perfil oscuro claro cerrar sesion configuracion",
  "ajustes/plan": "suscripcion precio",
  "ajustes/avisos": "notificaciones",
  "ajustes/negocio": "empleados usuarios ruc",
  "ayuda/ayuda": "soporte contacto",
};

/**
 * Las partes de un espacio que responden a todas las palabras buscadas, en
 * cualquier orden. Primero las que lo dicen en el nombre. Lo que todavía no se
 * puede usar aparece solo si se lo busca por su nombre.
 *
 * Se busca en los textos que devuelve `traducir`: los que la persona ve.
 */
export function buscarFunciones(
  texto: string,
  espacio: Espacio,
  ocultas: FuncionOcultable[] = [],
  traducir: (seccion: SeccionEOS) => SeccionEOS = (seccion) => seccion,
): { seccion: SeccionEOS; parte: Parte }[] {
  const buscadas = sinTildes(texto).split(/\s+/).filter(Boolean);
  if (buscadas.length === 0) return [];
  const estan = (donde: string) => {
    const palabras = sinTildes(donde).split(/[^\p{L}\p{N}]+/u);
    return buscadas.every((b) => palabras.some((p) => p.startsWith(b)));
  };

  const secciones = [...seccionesDe(espacio, ocultas), ...[...COMUNES, ...PROXIMAMENTE].map((id) => SECCIONES[id])].map(traducir);
  const todas = secciones.flatMap((seccion) => seccion.partes.map((parte) => ({ seccion, parte })));
  const porNombre = todas.filter(({ seccion, parte }) => estan(`${seccion.etiqueta} ${parte.etiqueta}`));
  const porTexto = todas.filter(
    ({ seccion, parte }) =>
      !seccion.proximamente &&
      estan(
        `${seccion.etiqueta} ${seccion.detalle} ${parte.etiqueta} ${parte.explica} ${parte.busca ?? TAMBIEN[`${seccion.id}/${parte.clave}`] ?? ""}`,
      ),
  );
  return [...new Set([...porNombre, ...porTexto])];
}

export function esLugar(destino: Destino): destino is Lugar {
  return destino === "inicio" || destino === "chat" || destino === "mas";
}

/** A qué espacio pertenece un destino. `null` = sirve en los dos. */
export function espacioDe(destino: Destino): Espacio | null {
  return esLugar(destino) ? null : SECCIONES[destino].espacio;
}

/** La parte pedida si existe en esa sección; si no, la primera. */
export function parteValida(id: SeccionId, parte?: string | null): string {
  const { partes } = SECCIONES[id];
  return partes.find((p) => p.clave === parte)?.clave ?? partes[0].clave;
}

/** En qué sección de un espacio vive una parte. Sirve para que una pantalla mande a otra. */
export function seccionDeParte(espacio: Espacio, parte: string): SeccionId {
  const propias = espacio === "personal" ? DE_PERSONAL : DE_NEGOCIO;
  return [...propias, ...COMUNES].find((id) => SECCIONES[id].partes.some((p) => p.clave === parte)) ?? propias[0];
}

export type Llegada = { destino: Destino; parte?: string; espacio?: Espacio };

/**
 * Los enlaces viejos (`?vista=...`) siguen funcionando.
 *
 * Los correos del briefing, del calendario y de los primeros días apuntan a
 * `/eos/chat?vista=...` con los nombres de antes. Un correo ya enviado no se
 * puede corregir, así que cada nombre viejo sigue llevando a la misma función,
 * esté donde esté ahora.
 */
const DESDE_VISTA_VIEJA: Record<string, Llegada> = {
  perfil: { destino: "ajustes", parte: "cuenta" },
  calendario: { destino: "agenda" },
  briefing: { destino: "numeros", parte: "briefing" },
  memoria: { destino: "decisiones" },
  decisions: { destino: "decisiones" },
  learnings: { destino: "decisiones", parte: "aprendizajes" },
  dashboard: { destino: "inicio", espacio: "negocio" },
  negocio: { destino: "inicio", espacio: "negocio" },
  crm: { destino: "clientes" },
  gastos: { destino: "inicio", espacio: "personal" },
  "p-inicio": { destino: "inicio", espacio: "personal" },
  "p-mes": { destino: "movimientos" },
  "p-fijos": { destino: "pagos", parte: "fijos" },
  "p-viene": { destino: "pagos", parte: "curva" },
  "p-tengo": { destino: "cuentas" },
  "p-metas": { destino: "metas" },
  "p-informes": { destino: "informes" },
  "p-ajustes": { destino: "ajustes", parte: "base", espacio: "personal" },
  "n-resumen": { destino: "inicio", espacio: "negocio" },
  "n-ventas": { destino: "ventas" },
  "n-compras": { destino: "compras", parte: "compras" },
  "n-fijos": { destino: "compras", parte: "fijos" },
  "n-catalogo": { destino: "catalogo" },
  "n-clientes": { destino: "clientes" },
  "n-numeros": { destino: "numeros" },
  "n-ajustes": { destino: "ajustes", parte: "negocio", espacio: "negocio" },
};

export function destinoDesdeUrl(vista: string | null, parte?: string | null): Llegada | null {
  if (!vista) return null;
  if (vista === "inicio" || vista === "chat" || vista === "mas") return { destino: vista };
  if (Object.hasOwn(SECCIONES, vista)) {
    const id = vista as SeccionId;
    return { destino: id, parte: parteValida(id, parte) };
  }
  return Object.hasOwn(DESDE_VISTA_VIEJA, vista) ? DESDE_VISTA_VIEJA[vista] : null;
}

/** El nombre del lugar, para el correo de soporte y los lectores de pantalla. */
export function nombreDeDestino(destino: Destino): string {
  if (destino === "inicio") return "Inicio";
  if (destino === "chat") return "Chat";
  if (destino === "mas") return "Más";
  return SECCIONES[destino].etiqueta;
}
