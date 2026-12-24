const COLUMNAS = ["EOS", "Tu banco", "Excel"];

const FILAS = [
  { que: "Para qué está", celdas: ["Decirte cuánto podés usar", "Guardar y mover tu plata", "Lo que vos armes"] },
  { que: "Qué ves", celdas: ["Todas tus cuentas, menos lo que vence", "El saldo de esa cuenta", "Lo último que cargaste"] },
  { que: "Cómo se carga", celdas: ["Una frase, una foto o el extracto", "Solo, con lo que pasa por el banco", "A mano, celda por celda"] },
  { que: "Tu negocio", celdas: ["Aparte, a un toque", "Otra cuenta", "Otra planilla"] },
];

/** `role` en cada parte: en el celular la tabla se acomoda con grid y el navegador perdería que es una tabla. */
export default function Comparativa() {
  return (
    <section className="ew-ancho ew-comparativa" id="comparativa">
      <h2 data-revelar>EOS, tu banco y tu Excel</h2>
      <table role="table" data-revelar>
        <thead role="rowgroup">
          <tr role="row">
            <td role="cell" />
            {COLUMNAS.map((c) => (
              <th key={c} scope="col" role="columnheader">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody role="rowgroup">
          {FILAS.map((f) => (
            <tr key={f.que} role="row">
              <th scope="row" role="rowheader">
                {f.que}
              </th>
              {f.celdas.map((c, i) => (
                <td key={COLUMNAS[i]} role="cell">
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p data-revelar>EOS no reemplaza a tu banco: tu plata sigue donde está.</p>
    </section>
  );
}
