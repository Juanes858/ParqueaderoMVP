import { PANEL_INICIAL, useOperatorController } from "../hooks/useOperatorController.js";
import Alert from "./Alert.jsx";
import ActiveVehiclesView from "./operator/ActiveVehiclesView.jsx";
import CashValidationView from "./operator/CashValidationView.jsx";
import LaneControlView from "./operator/LaneControlView.jsx";
import ModalIngresoVehiculo from "./operator/ModalIngresoVehiculo.jsx";
import ModalLecturaManual from "./operator/ModalLecturaManual.jsx";
import ModalTarifasOperador from "./operator/ModalTarifasOperador.jsx";
import ModalValidacionPagoSalida from "./operator/ModalValidacionPagoSalida.jsx";
import ModalValidarSalida from "./operator/ModalValidarSalida.jsx";
import OperatorTariffsView from "./operator/OperatorTariffsView.jsx";

const VENTANAS = [
  { id: "control", label: "Control de carril" },
  { id: "activos", label: "Vehículos activos" },
  { id: "caja", label: "Caja y Pagos" },
  { id: "tarifas", label: "Tarifas vigentes" },
];

export function PanelOperador({
  estadoInicial = PANEL_INICIAL,
} = {}) {
  const {
    showToast,
    carrilesEntrada,
    carrilesSalida,
    carrilEntradaId,
    setCarrilEntradaId,
    carrilSalidaId,
    setCarrilSalidaId,
    vehiculosActivos,
    vehiculosFiltrados,
    tarifasVigentes,
    sinTarifasActivas,
    resumenOperativo,
    placaManual,
    setPlacaManual,
    filtroActivos,
    setFiltroActivos,
    filtroEstadoActivos,
    setFiltroEstadoActivos,
    panel,
    ultimaOperacionEntrada,
    ultimaOperacionSalida,
    ultimoTicket,
    cargando,
    cargandoDatos,
    mensajeError,
    mensajeExito,
    ventanaActiva,
    setVentanaActiva,
    activeModal,
    prefillPago,
    abrirModalEntrada,
    abrirModalSalida,
    abrirModalPago,
    abrirModalManual,
    cerrarModal,
    irACajaConVehiculo,
    cargarDatosOperativos,
    refrescarVehiculosActivos,
    actualizacionOcupacion,
    refrescarOcupacion,
    buscarVehiculoActivo,
    registrarEntradaManual,
    confirmarPlacaManual,
    manejarSubidaImagen,
    validarSalida,
    registrarSalidaPorImagen,
    copiarCodigo,
  } = useOperatorController({ estadoInicial });

  return (
    <section className="operador-layout">
      <div className="operator-header-bar">
        <div>
          <p className="eyebrow eyebrow-accent">Operación en pista</p>
          <h2>Panel del carril</h2>
        </div>
      </div>

      <nav aria-label="Ventanas de operación" className="operator-window-nav">
        {VENTANAS.map((ventana) => (
          <button
            className={`operator-window-btn${
              ventanaActiva === ventana.id ? " is-active" : ""
            }`}
            data-testid={`tab-${ventana.id}`}
            key={ventana.id}
            onClick={() => setVentanaActiva(ventana.id)}
            type="button"
          >
            {ventana.label}
            {ventana.id === "activos" && (
              <span className="status-badge badge-neutral tabular-nums">
                {resumenOperativo.totalActivos}
              </span>
            )}
          </button>
        ))}
      </nav>

      {!activeModal && (mensajeError || mensajeExito) && (
        <div className="operator-notice-bar">
          {mensajeError && <Alert variant="error">{mensajeError}</Alert>}
          {mensajeExito && <Alert variant="success">{mensajeExito}</Alert>}
        </div>
      )}

      {ventanaActiva === "control" && (
        <LaneControlView
          actualizacionOcupacion={actualizacionOcupacion}
          carrilEntradaId={carrilEntradaId}
          carrilSalidaId={carrilSalidaId}
          carrilesEntrada={carrilesEntrada}
          carrilesSalida={carrilesSalida}
          onCopyCode={copiarCodigo}
          onOpenIngreso={abrirModalEntrada}
          onOpenManual={abrirModalManual}
          onOpenPago={(codigoRef, placaRef) => abrirModalPago(codigoRef, placaRef)}
          onOpenSalida={abrirModalSalida}
          onRefreshOcupacion={refrescarOcupacion}
          onSelectCarrilEntrada={setCarrilEntradaId}
          onSelectCarrilSalida={setCarrilSalidaId}
          panel={panel}
          sinTarifasActivas={sinTarifasActivas}
          ultimaOperacionEntrada={ultimaOperacionEntrada}
          ultimaOperacionSalida={ultimaOperacionSalida}
          ultimoTicket={ultimoTicket}
        />
      )}

      {ventanaActiva === "activos" && (
        <ActiveVehiclesView
          cargando={cargandoDatos}
          filtroEstado={filtroEstadoActivos}
          filtroTexto={filtroActivos}
          onChangeFiltroEstado={setFiltroEstadoActivos}
          onChangeFiltroTexto={setFiltroActivos}
          onCopyCode={copiarCodigo}
          onDarSalidaVehiculo={(item) => void validarSalida(item.placa)}
          onRefresh={() => void cargarDatosOperativos()}
          onValidarPagoVehiculo={(item) => irACajaConVehiculo(item)}
          vehiculos={vehiculosFiltrados}
        />
      )}

      {ventanaActiva === "caja" && (
        <CashValidationView
          carrilSalidaId={carrilSalidaId}
          carrilesSalida={carrilesSalida}
          initialCobroId={prefillPago.cobroId}
          initialCode={prefillPago.codigo}
          initialPlate={prefillPago.placa}
          onExitVehicle={validarSalida}
          onPaymentConfirmed={() => void refrescarVehiculosActivos()}
          onSelectCarrilSalida={setCarrilSalidaId}
          onToast={showToast}
          vehiculosActivos={vehiculosActivos}
        />
      )}

      {ventanaActiva === "tarifas" && (
        <OperatorTariffsView
          loading={cargandoDatos}
          sinTarifasActivas={sinTarifasActivas}
          tarifas={tarifasVigentes}
        />
      )}

      <ModalIngresoVehiculo
        buscarVehiculoActivo={buscarVehiculoActivo}
        cargando={cargando}
        carrilEntradaId={carrilEntradaId}
        carrilesEntrada={carrilesEntrada}
        errorMessage={mensajeError}
        isOpen={activeModal === "entrada"}
        onClose={cerrarModal}
        onCopyCode={copiarCodigo}
        onSelectCarrilEntrada={setCarrilEntradaId}
        onSelectImagen={manejarSubidaImagen}
        onSubmitEntrada={registrarEntradaManual}
        sinTarifasActivas={sinTarifasActivas}
        ultimoTicket={ultimoTicket}
      />

      <ModalValidarSalida
        cargando={cargando}
        carrilSalidaId={carrilSalidaId}
        carrilesSalida={carrilesSalida}
        errorMessage={mensajeError}
        isOpen={activeModal === "salida"}
        onClose={cerrarModal}
        onSelectCarrilSalida={setCarrilSalidaId}
        onSelectImagenSalida={registrarSalidaPorImagen}
        onSubmitSalida={validarSalida}
      />

      <ModalValidacionPagoSalida
        carrilSalidaId={carrilSalidaId}
        initialCode={prefillPago.codigo}
        initialPlate={prefillPago.placa}
        isOpen={activeModal === "pago"}
        onClose={cerrarModal}
        onExitVehicle={validarSalida}
        onPaymentConfirmed={() => void refrescarVehiculosActivos()}
        onToast={showToast}
      />

      <ModalLecturaManual
        cargando={cargando}
        carrilEntradaId={carrilEntradaId}
        carrilesEntrada={carrilesEntrada}
        errorMessage={mensajeError}
        isOpen={activeModal === "manual"}
        onChangePlacaManual={setPlacaManual}
        onClose={cerrarModal}
        onConfirmarPlacaManual={confirmarPlacaManual}
        onSelectCarrilEntrada={setCarrilEntradaId}
        placaManual={placaManual}
      />

      <ModalTarifasOperador
        isOpen={activeModal === "tarifas"}
        onClose={cerrarModal}
      />
    </section>
  );
}

export default PanelOperador;
