/*
 * Todo lo de esta lista se puede usar entrando a EOS ahora mismo. Lo que no
 * existe todavía va en `Automatizacion` o en `EosPay`, dicho como futuro.
 */
const HOY = [
  {
    para: "Para vos",
    puntos: [
      { titulo: "Saldo Libre Real", texto: "Lo que tenés menos lo que vence antes de cobrar." },
      { titulo: "Anotar en un toque", texto: "«Súper 187 mil» y queda anotado, con su categoría." },
      { titulo: "Vencimientos en orden", texto: "Cada pago con su fecha y su monto, y un aviso antes de que venza." },
      { titulo: "¿Puedo comprarlo?", texto: "Ponés un precio y ves cómo quedás si lo comprás." },
    ],
  },
  {
    para: "Para tu negocio",
    puntos: [
      { titulo: "Ventas y cobros", texto: "Lo que vendiste y quién te debe, del atraso más viejo al más nuevo." },
      { titulo: "Caja", texto: "Cuánto hay hoy en cada caja y qué queda libre en los próximos 30 días." },
      { titulo: "Compras y stock", texto: "Anotás una compra y se actualizan el stock y los costos." },
      { titulo: "Clientes", texto: "La ficha de cada uno y a quién te conviene escribirle hoy." },
    ],
  },
];

export default function DisponibleHoy() {
  return (
    <section className="ew-ancho ew-bloque" id="hoy">
      <header data-revelar>
        <h2>Disponible hoy</h2>
        <p>Creás tu cuenta y ya lo usás. Pasás de tu plata a la del negocio con un toque.</p>
      </header>
      <div className="ew-carriles">
        {HOY.map(({ para, puntos }) => (
          <div key={para}>
            <h3>{para}</h3>
            <dl>
              {puntos.map((p) => (
                <div key={p.titulo} data-revelar>
                  <dt>{p.titulo}</dt>
                  <dd>{p.texto}</dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>
    </section>
  );
}
