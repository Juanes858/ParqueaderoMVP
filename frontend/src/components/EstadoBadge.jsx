const CONFIG_ESTADOS = {
  ESPERANDO: { label: "Esperando vehículo", clase: "badge-neutral" },
  EN_PARQUEADERO: { label: "En Parqueadero", clase: "badge-info" },
  SIN_COBRO: { label: "Sin cobro", clase: "badge-neutral" },
  PENDIENTE_PAGO: { label: "Pendiente de Pago", clase: "badge-warning" },
  LISTO_PARA_SALIR: { label: "Pagado / Listo para Salir", clase: "badge-success" },
  COBRO_PENDIENTE: { label: "Cobro pendiente", clase: "badge-danger" },
  PAGADO: { label: "PAGADO", clase: "badge-success" },
  BARRERA_ABIERTA: { label: "Barrera abierta", clase: "badge-success" },
  LLENO: { label: "LLENO", clase: "badge-danger-solid" },
  BAJA_CONFIANZA: { label: "Lectura con baja confianza", clase: "badge-warning" },
  PENDIENTE: { label: "PENDIENTE", clase: "badge-warning" },
  VIGENTE: { label: "VIGENTE", clase: "badge-success" },
  PROGRAMADA: { label: "PROGRAMADA", clase: "badge-info" },
  ANULADO: { label: "ANULADO", clase: "badge-neutral" },
  VENCIDO: { label: "VENCIDO", clase: "badge-danger" },
  ACTIVA: { label: "Activa", clase: "badge-success" },
  INACTIVA: { label: "Inactiva", clase: "badge-neutral" },
};

export function EstadoBadge({ estado, status, testId = "estado-badge" }) {
  const clave = estado || status || "ESPERANDO";
  const config = CONFIG_ESTADOS[clave] || {
    label: clave,
    clase: "badge-neutral",
  };
  return (
    <span className={`estado-badge ${config.clase}`} data-testid={testId || undefined}>
      <span className="status-badge-dot" aria-hidden="true" />
      {config.label}
    </span>
  );
}

export default EstadoBadge;
