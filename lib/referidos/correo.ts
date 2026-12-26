import { Resend } from "resend";

const SITIO = "https://www.transtech.com.py";

export type VendedorAceptado = { nombre: string; correo: string; codigo: string };

/** El correo que recibe el vendedor cuando lo dan de alta: es la primera vez que ve su código. Pura. */
export function redactarBienvenidaVendedor(v: VendedorAceptado): { asunto: string; texto: string } {
  return {
    asunto: "Ya sos vendedor de EOS: este es tu código",
    texto: [
      `Hola, ${v.nombre.trim().split(/\s+/)[0]}:`,
      "",
      "Te aceptamos como vendedor de EOS. Este es tu código de referido:",
      "",
      `  EOS ${v.codigo}`,
      "",
      "Tu cliente lo escribe en la pantalla de pago de la web, o abre tu enlace antes de pagar:",
      "",
      `  ${SITIO}/codigo/${v.codigo}`,
      "",
      "Si va a pagar en la app de iPhone, tiene que abrir tu enlace antes de comprar: la app no pide el código.",
      "",
      "El código vale para clientes que todavía no pagaron EOS.",
      "",
      `Tu código y tus clientes están siempre en ${SITIO}/vendedor. Entrá con una cuenta de EOS que use este mismo correo.`,
      "",
      "— El equipo de TRANSTECH E.A.S.",
    ].join("\n"),
  };
}

/** Lo manda. Nunca lanza; devuelve si salió, para que el panel lo diga. */
export async function enviarBienvenidaVendedor(v: VendedorAceptado): Promise<boolean> {
  const clave = (process.env.RESEND_API_KEY ?? "").trim();
  if (!clave) return false;
  try {
    const { asunto, texto } = redactarBienvenidaVendedor(v);
    const { error } = await new Resend(clave).emails.send({
      from: process.env.EOS_BRIEFING_FROM || "EOS <no-reply@transtech.com.py>",
      to: v.correo,
      subject: asunto,
      text: texto,
    });
    if (error) throw error;
    return true;
  } catch (error) {
    console.error("Vendedores: no salió el correo con el código:", error);
    return false;
  }
}
