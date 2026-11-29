import { formatearCOP, formatearFechaHora } from "../../utils/formatters.js";
import DataTable from "../DataTable.jsx";
import { EstadoBadge } from "../EstadoBadge.jsx";

export default function ActiveVehiclesView({
  vehiculos,
  filtroTexto,
  onChangeFiltroTexto,
  filtroEstado,
  onChangeFiltroEstado,
  cargando,
  onRefresh,
  onValidarPagoVehiculo,
  onDarSalidaVehiculo,
  onCopyCode,
}) {
  const columns = [
    {
      key: "placa",
      label: "Placa",
      render: (item) => <strong className="tabular-nums">{item.placa}</strong>,
    },
    { key: "tipo_vehiculo", label: "Tipo" },
    { key: "sede_nombre", label: "Sede" },
    {
      key: "hora_entrada",
      label: "Hora entrada",
      render: (item) => (
        <span className="tabular-nums">{formatearFechaHora(item.hora_entrada)}</span>
      ),
    },
    {
      key: "codigo_referencia",
      label: "Referencia de pago",
      render: (item) =>
        item.codigo_referencia ? (
          <button
            className="button button-secondary button-small tabular-nums"
            onClick={() => onCopyCode(item.codigo_referencia)}
            title="Copiar código"
            type="button"
          >
            {item.codigo_referencia}
          </button>
        ) : (
          <span className="muted">Sin cobro</span>
        ),
    },
    {
      key: "valor",
      label: "Base",
      render: (item) => (
        <span className="tabular-nums">{formatearCOP(item.valor)}</span>
      ),
    },
    {
      key: "estado_operativo",
      label: "Estado",
      render: (item) => <EstadoBadge estado={item.estado_operativo} />,
    },
    {
      key: "acciones",
      label: "Acciones",
      render: (item) => (
        <div className="btn-group">
          {item.codigo_referencia && item.estado_operativo !== "LISTO_PARA_SALIR" && (
            <button
              className="button button-primary button-small"
              onClick={() => onValidarPagoVehiculo(item)}
              type="button"
            >
              Validar pago
            </button>
          )}
          <button
            className="button button-navy button-small"
            onClick={() => onDarSalidaVehiculo(item)}
            type="button"
          >
            Dar salida
          </button>
        </div>
      ),
    },
  ];

  return (
    <section className="card">
      <div className="section-heading">
        <div>
          <p className="eyebrow eyebrow-accent">Inventario en patio</p>
          <h2>Vehículos activos en el parqueadero</h2>
          <p className="muted">
            Visualiza las placas dentro del recinto, su código de referencia y estado
            de pago actual.
          </p>
        </div>
        <button
          className="button button-secondary"
          disabled={cargando}
          onClick={onRefresh}
          type="button"
        >
          {cargando ? "Actualizando..." : "Actualizar"}
        </button>
      </div>

      <div className="form-row" style={{ marginBottom: "1rem" }}>
        <label className="field">
          <span className="field-label">Buscar por placa o referencia</span>
          <input
            onChange={(event) => onChangeFiltroTexto(event.target.value.toUpperCase())}
            placeholder="Ej. ABC123 o REF-A7K9M2P4"
            value={filtroTexto}
          />
        </label>

        <label className="field">
          <span className="field-label">Filtrar por estado</span>
          <select
            onChange={(event) => onChangeFiltroEstado(event.target.value)}
            value={filtroEstado}
          >
            <option value="TODOS">Todos los estados</option>
            <option value="PENDIENTE_PAGO">Pendiente de Pago</option>
            <option value="LISTO_PARA_SALIR">Pagado / Listo para Salir</option>
            <option value="EN_PARQUEADERO">En Parqueadero</option>
            <option value="SIN_COBRO">Sin cobro</option>
          </select>
        </label>
      </div>

      <DataTable
        columns={columns}
        emptyMessage="No hay vehículos activos que coincidan con el filtro."
        rows={vehiculos}
      />
    </section>
  );
}
