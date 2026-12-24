import Link from "next/link";

/** De anotar a que se anote solo: qué hace hoy, qué sigue y qué queda para más adelante. */
export default function Automatizacion() {
  return (
    <section className="ew-ancho ew-bloque" id="automatizacion">
      <header data-revelar>
        <h2>Cada vez menos para cargar</h2>
        <p>Lo primero ya funciona. Lo demás va en este orden.</p>
      </header>

      <ol className="ew-niveles">
        <li className="ew-nivel-hoy">
          <div data-revelar>
            <span className="ew-cuando">Hoy</span>
            <h3>Vos mandás, EOS lee</h3>
            <p>
              Sacás una foto o subís el extracto. EOS encuentra los montos y vos confirmás antes de que cuenten. Los
              avisos del banco que le reenviás se anotan solos.
            </p>
            <p>También te avisa lo que vence y te marca un cargo del banco que apareció o subió.</p>
          </div>
          <Lectura />
        </li>
        <li data-revelar>
          <span className="ew-cuando">Lo que sigue</span>
          <h3>EOS compara y cierra</h3>
          <p>
            Tu extracto contra lo anotado, línea por línea, y el cierre del mes armado. Hoy ponés tu saldo real y EOS
            ajusta la cuenta.
          </p>
        </li>
        <li data-revelar>
          <span className="ew-cuando">Más adelante</span>
          <h3>Reglas que trabajan solas</h3>
          <p>Vos ponés la regla y EOS la sigue. La parte de pagar depende de EOS Pay, que todavía no existe.</p>
        </li>
      </ol>

      <p className="ew-privacidad" data-revelar>
        Las fotos y los archivos los lee OpenAI, que según sus condiciones no los usa para entrenar sus modelos y los
        retiene hasta 30 días. Lo que mandás por el chat queda en tu historial y se borra si eliminás tu cuenta.{" "}
        <Link href="/privacidad">Cómo cuidamos tus datos</Link>
      </p>
    </section>
  );
}

/** Un ticket de ejemplo: pasa la línea de lectura y la categoría se acomoda en su lugar. */
function Lectura() {
  return (
    <div className="ew-lectura" aria-hidden="true" data-revelar>
      <div className="ew-ticket">
        <b>Supermercado</b>
        <span>
          Almacén <i>96.500</i>
        </span>
        <span>
          Limpieza <i>38.000</i>
        </span>
        <span>
          Verdulería <i>53.000</i>
        </span>
        <span>
          Total <i>187.500</i>
        </span>
        <em />
      </div>
      <div className="ew-leido">
        <span>
          Supermercado
          <small>Mercado</small>
        </span>
        <b>₲ 187.500</b>
      </div>
    </div>
  );
}
