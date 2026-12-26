/**
 * Una postulación de "Trabaja con nosotros": qué se acepta y cómo se lee.
 *
 * Lo usan el formulario y la ruta. El navegador avisa antes de subir; la ruta
 * vuelve a revisar todo, porque es pública y cualquiera puede llamarla.
 */

/** Vercel corta el pedido entero en 4,5 MB: con 4 MB de CV entran también los datos. */
export const MAX_BYTES_CV = 4 * 1024 * 1024;
export const MAX_MOTIVO = 1500;

const TIPOS_CV = {
  pdf: { mime: "application/pdf", firma: [0x25, 0x50, 0x44, 0x46] },
  doc: { mime: "application/msword", firma: [0xd0, 0xcf, 0x11, 0xe0] },
  docx: {
    mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    firma: [0x50, 0x4b, 0x03, 0x04],
  },
} as const;

export type ExtensionCv = keyof typeof TIPOS_CV;

/** Para el `accept` del campo. */
export const ACEPTA_CV = Object.entries(TIPOS_CV)
  .flatMap(([extension, { mime }]) => [`.${extension}`, mime])
  .join(",");

export function extensionDeCv(nombre: string): ExtensionCv | null {
  const extension = /\.([a-z]+)$/i.exec(nombre.trim())?.[1].toLowerCase() ?? "";
  return Object.hasOwn(TIPOS_CV, extension) ? (extension as ExtensionCv) : null;
}

export function mimeDeCv(extension: ExtensionCv): string {
  return TIPOS_CV[extension].mime;
}

/** Lo que se puede saber sin abrir el archivo. `null` si está bien. */
export function problemaDelCv(archivo: { name: string; size: number }): string | null {
  if (!extensionDeCv(archivo.name)) return "El CV tiene que ser un PDF o un Word.";
  if (archivo.size === 0) return "Ese archivo está vacío. Elegí otro.";
  if (archivo.size > MAX_BYTES_CV) return "El CV pesa más de 4 MB. Subí uno más liviano.";
  return null;
}

/** Que el contenido sea lo que dice la extensión, y no otra cosa renombrada. */
export function contenidoCoincide(bytes: Uint8Array, extension: ExtensionCv): boolean {
  return TIPOS_CV[extension].firma.every((byte, i) => bytes[i] === byte);
}

export type Postulacion = {
  nombre: string;
  email: string;
  telefono: string;
  lugar: string;
  motivo: string;
};

export type Lectura = { ok: true; postulacion: Postulacion } | { ok: false; error: string };

const CORREO = /^[^\s@<>,;"']+@[^\s@<>,;"']+\.[^\s@<>,;"']+$/;

export function leerPostulacion(datos: FormData): Lectura {
  const enUnaLinea = (campo: string, largo: number) => texto(datos, campo).replace(/\s+/g, " ").slice(0, largo);

  const postulacion: Postulacion = {
    nombre: enUnaLinea("nombre", 120),
    email: enUnaLinea("email", 180).toLowerCase(),
    telefono: enUnaLinea("telefono", 50),
    lugar: enUnaLinea("lugar", 120),
    motivo: texto(datos, "motivo").slice(0, MAX_MOTIVO),
  };

  if (Object.values(postulacion).some((valor) => !valor)) {
    return { ok: false, error: "Falta completar algún dato." };
  }
  if (!CORREO.test(postulacion.email)) return { ok: false, error: "Revisá tu correo: no parece válido." };
  if (texto(datos, "mayor") !== "si") {
    return { ok: false, error: "Para postularte tenés que tener 18 años o más." };
  }
  if (texto(datos, "acepta") !== "si") {
    return { ok: false, error: "Necesitamos tu permiso para usar tus datos en la selección." };
  }
  return { ok: true, postulacion };
}

function texto(datos: FormData, campo: string): string {
  const valor = datos.get(campo);
  return typeof valor === "string" ? valor.trim() : "";
}

/** "CV - Ana Pérez.pdf": el nombre original lo elige quien sube y no se usa. */
export function nombreDelAdjunto(nombre: string, extension: ExtensionCv): string {
  const limpio = nombre.replace(/[^\p{L}\p{N} .'-]/gu, "").trim().slice(0, 80);
  return `CV - ${limpio || "Postulante"}.${extension}`;
}

export function textoDelCorreo(p: Postulacion): string {
  return [
    "Nueva postulación para vender EOS",
    "",
    `Nombre: ${p.nombre}`,
    `Correo: ${p.email}`,
    `WhatsApp: ${p.telefono}`,
    `Dónde vive: ${p.lugar}`,
    "Declaró tener 18 años o más y aceptó el uso de sus datos para la selección.",
    "",
    "Por qué quiere trabajar con nosotros:",
    p.motivo,
    "",
    "El CV va adjunto. Si respondés este correo, le llega a la persona.",
  ].join("\n");
}
