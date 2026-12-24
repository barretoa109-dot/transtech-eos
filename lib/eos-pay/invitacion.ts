/**
 * El código de quien invitó a la lista de espera de EOS Pay.
 *
 * Viaja en una cookie porque entre abrir el enlace y anotarse hay un registro:
 * la dirección se pierde en el camino, la cookie no. Si la cuenta se confirma en
 * otro teléfono sí se pierde; por eso también se puede mandar el código a mano.
 */

export const COOKIE_INVITACION = "eos_pay_invita";
export const DIAS_INVITACION = 30;

export function codigoValido(valor: unknown): string | null {
  const codigo = typeof valor === "string" ? valor.trim().toUpperCase() : "";
  return /^[0-9A-F]{8}$/.test(codigo) ? codigo : null;
}
