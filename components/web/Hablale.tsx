import { RUBROS } from "@/lib/eos/rubros";

import Conversacion from "./Conversacion";

/** Cómo se usa: una frase. Los ejemplos por rubro son los mismos que da la app el primer día. */
export default function Hablale() {
  return (
    <section className="ew-ancho ew-hablale" id="como-se-usa">
      <div className="ew-dos">
        <header data-revelar>
          <h2>Se lo decís como se lo dirías a alguien</h2>
          <p>Escribís o mandás un audio, y EOS lo anota donde va. Si algo quedó mal, lo corregís con otra frase.</p>
          <p>También podés pedirle un informe, preguntarle por tus números o que busque algo en internet y te muestre de dónde lo sacó.</p>
        </header>
        <Conversacion />
      </div>
      <h3 data-revelar>Con las palabras de tu rubro</h3>
      <dl className="ew-rubros">
        {RUBROS.filter((r) => r.clave !== "otro").map((r) => (
          <div key={r.clave} data-revelar>
            <dt>{r.etiqueta}</dt>
            <dd>«{r.venta}»</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
