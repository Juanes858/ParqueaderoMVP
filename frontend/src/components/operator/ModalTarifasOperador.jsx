import { useEffect, useState } from "react";

import { listOperatorTariffs } from "../../api/tariffService.js";
import { formatearMonedaCOP } from "../../utils/formatters.js";
import Alert from "../Alert.jsx";
import DataTable from "../DataTable.jsx";
import Modal from "../ui/Modal.jsx";

export default function ModalTarifasOperador({ isOpen, onClose }) {
  const [tarifas, setTarifas] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!isOpen) return undefined;
    let active = true;
    setLoading(true);
    setError("");
    listOperatorTariffs()
      .then((items) => {
        if (active) setTarifas(items);
      })
      .catch((requestError) => {
        if (active) setError(requestError.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isOpen]);

  const columns = [
    { key: "nombre", label: "Categoría" },
    { key: "sede_nombre", label: "Sede" },
    { key: "tipo_vehiculo", label: "Vehículo" },
    { key: "franja", label: "Franja" },
    {
      key: "valor",
      label: "Valor",
      render: (t) => (
        <strong className="tabular-nums">{formatearMonedaCOP(t.valor)}</strong>
      ),
    },
    {
      key: "tiempo_gracia_min",
      label: "Gracia",
      render: (t) => <span className="tabular-nums">{t.tiempo_gracia_min} min</span>,
    },
    {
      key: "activa",
      label: "Estado",
      render: (t) => (
        <span className={`status-badge ${t.activa ? "badge-success" : "badge-neutral"}`}>
          <span className="status-badge-dot" aria-hidden="true" />
          {t.activa ? "Activa" : "Inactiva"}
        </span>
      ),
    },
  ];

  return (
    <Modal
      eyebrow="Tarifario vigente"
      isOpen={isOpen}
      onClose={onClose}
      subtitle="Consulta las tarifas activas, tiempos de gracia y franjas horarias por sede."
      title="Tarifas del parqueadero"
      variant="drawer"
    >
      <div className="modal-stack">
        <Alert variant="info">
          La creación, edición o eliminación de tarifas se administra desde el
          panel de Administrador. Aquí puedes consultar los valores vigentes.
        </Alert>
        {error && <Alert variant="error">{error}</Alert>}
        <DataTable
          columns={columns}
          emptyMessage={loading ? "Cargando tarifas..." : "No hay tarifas activas."}
          rows={tarifas}
        />
      </div>
    </Modal>
  );
}
