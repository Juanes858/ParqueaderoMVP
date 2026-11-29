import { formatearMonedaCOP } from "../../utils/formatters.js";
import Alert from "../Alert.jsx";
import DataTable from "../DataTable.jsx";

export default function OperatorTariffsView({
  tarifas,
  sinTarifasActivas,
  loading,
}) {
  const columns = [
    { key: "nombre", label: "Categoría" },
    { key: "sede_nombre", label: "Sede" },
    { key: "tipo_vehiculo", label: "Vehículo" },
    { key: "franja", label: "Franja" },
    {
      key: "valor",
      label: "Valor",
      render: (item) => (
        <strong className="tabular-nums">{formatearMonedaCOP(item.valor)}</strong>
      ),
    },
    {
      key: "tiempo_gracia_min",
      label: "Gracia",
      render: (item) => (
        <span className="tabular-nums">{item.tiempo_gracia_min} min</span>
      ),
    },
    {
      key: "activa",
      label: "Estado",
      render: (item) => (
        <span
          className={`status-badge ${item.activa ? "badge-success" : "badge-neutral"}`}
        >
          <span className="status-badge-dot" aria-hidden="true" />
          {item.activa ? "Activa" : "Inactiva"}
        </span>
      ),
    },
  ];

  return (
    <section className="card">
      <div className="section-heading">
        <div>
          <p className="eyebrow eyebrow-accent">Tarifario vigente</p>
          <h2>Tarifas activas por sede</h2>
          <p className="muted">
            Consulta los valores, tiempos de gracia y franjas disponibles para la
            operación en pista.
          </p>
        </div>
      </div>

      {sinTarifasActivas ? (
        <Alert variant="warning">
          No hay tarifas activas registradas actualmente. El Administrador debe
          configurar al menos una tarifa vigente para habilitar ingresos.
        </Alert>
      ) : (
        <Alert variant="info">
          La creación, edición o eliminación de tarifas se realiza únicamente desde
          el panel de Administrador.
        </Alert>
      )}

      <div style={{ marginTop: "1rem" }}>
        <DataTable
          columns={columns}
          emptyMessage={
            loading ? "Cargando tarifas vigentes..." : "No hay tarifas activas."
          }
          rows={tarifas}
        />
      </div>
    </section>
  );
}
