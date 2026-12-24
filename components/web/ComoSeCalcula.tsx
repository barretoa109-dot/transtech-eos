/* Da el mismo Saldo Libre Real que el teléfono de la portada. */
const CUENTA = [
  { que: "Lo que tenés", detalle: "En el banco, en la billetera y en efectivo", monto: "3.105.000" },
  { que: "Lo que vence antes de cobrar", detalle: "Cuentas, cuotas y tarjetas", monto: "− 1.160.000" },
  { que: "Lo que apartás", detalle: "Tu reserva y tu ahorro", monto: "− 500.000" },
];

const HECHOS = [
  { dato: "4 formas", texto: "de anotar: escribís, dictás, sacás una foto o subís un archivo." },
  { dato: "3 avisos", texto: "por vencimiento: a 7 días, a 72 horas y el mismo día." },
  { dato: "0 claves", texto: "de tu banco. No te las pedimos." },
];

/** Por qué EOS no es otro banco, con la cuenta a la vista. */
export default function ComoSeCalcula() {
  return (
    <section className="ew-tesis" id="como-se-calcula">
      <div className="ew-ancho">
        <h2 data-revelar>
          <span>Tu banco te dice cuánto hay.</span> <span>EOS te dice cuánto podés usar.</span>
        </h2>
        <div className="ew-cuenta">
          <p data-revelar>
            No es un banco más. Mira por arriba de todas tus cuentas y hace la resta que hoy hacés en Excel o de memoria.
          </p>
          <dl data-revelar>
            {CUENTA.map((f) => (
              <div key={f.que}>
                <dt>
                  {f.que}
                  <small>{f.detalle}</small>
                </dt>
                <dd>{f.monto}</dd>
              </div>
            ))}
            <div className="ew-total">
              <dt>Saldo Libre Real</dt>
              <dd>₲ 1.445.000</dd>
            </div>
          </dl>
        </div>
        <ul className="ew-hechos">
          {HECHOS.map((h) => (
            <li key={h.dato} data-revelar>
              <b>{h.dato}</b> {h.texto}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
