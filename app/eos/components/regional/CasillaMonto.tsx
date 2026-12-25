"use client";

import { useEffect, useRef, useState, type ComponentProps } from "react";

import { useFormato } from "./ProveedorRegional";
import { ILEGIBLE, valorDeCasilla } from "@/lib/regional/casilla";

/**
 * Una casilla de plata.
 *
 * Las de precio y costo sacaban todo lo que no fuera dígito, así que "12.50" se
 * guardaba como 1250; y las `type="number"` leían "800.000" como 800. Acá la
 * persona ve lo que escribió y afuera sale el número: `onValor` recibe
 * "800000", "" si está vacía, o `ILEGIBLE` si no se entiende.
 */
export default function CasillaMonto({
  valor,
  moneda,
  onValor,
  ...resto
}: Omit<ComponentProps<"input">, "value" | "onChange" | "type" | "inputMode"> & {
  valor: string;
  moneda: string;
  onValor: (valor: string) => void;
}) {
  const formato = useFormato();
  const [texto, setTexto] = useState(() => formato.paraEditar(valor, moneda));
  const [avisado, setAvisado] = useState(valor);

  // Cambió desde afuera: se vació el formulario o se eligió otro producto.
  // "0" y vacío cuentan como lo mismo, o al empezar a escribir "0,50" se borraba.
  if (valor !== avisado && Number(valor) !== Number(avisado)) {
    setAvisado(valor);
    setTexto(formato.paraEditar(valor, moneda));
  }

  const escribir = (nuevo: string) => {
    const leido = valorDeCasilla(formato, nuevo, moneda);
    setTexto(nuevo);
    setAvisado(leido);
    onValor(leido);
  };

  // "12,50" no se entiende en guaraníes y sí en dólares: al cambiar la moneda
  // se vuelve a leer lo mismo que ya estaba escrito.
  const releer = useRef(() => {});
  useEffect(() => {
    releer.current = () => escribir(texto);
  });
  const monedaAnterior = useRef(moneda);
  useEffect(() => {
    if (monedaAnterior.current === moneda) return;
    monedaAnterior.current = moneda;
    releer.current();
  }, [moneda]);

  return (
    <input
      {...resto}
      inputMode="decimal"
      value={texto}
      aria-invalid={valor === ILEGIBLE || undefined}
      onChange={(e) => escribir(e.target.value)}
    />
  );
}
