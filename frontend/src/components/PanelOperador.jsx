import { PANEL_INICIAL, useOperatorController } from "../hooks/useOperatorController.js";
import Alert from "./Alert.jsx";
import ActiveVehiclesView from "./operator/ActiveVehiclesView.jsx";
import CashValidationView from "./operator/CashValidationView.jsx";
import LaneControlView from "./operator/LaneControlView.jsx";
import ModalIngresoVehiculo from "./operator/ModalIngresoVehiculo.jsx";
import ModalTarifasOperador from "./operator/ModalTarifasOperador.jsx";
import ModalValidacionPagoSalida from "./operator/ModalValidacionPagoSalida.jsx";
import OperatorTariffsView from "./operator/OperatorTariffsView.jsx";
import ToastContainer from "./ui/ToastContainer.jsx";

const VENTANAS = [
  { id: "control", label: "Control de carril" },
  { id: "activos", label: "Vehículos activos" },
  { id: "caja", label: "Caja y Pagos" },
  { id: "tarifas", label: "Tarifas vigentes" },
];

export function PanelOperador({
  accessToken,
  estadoInicial = PANEL_INICIAL,
} = {}) {
  const {
    toasts,
    showToast,
    dismissToast,
    carrilesEntrada,
    carrilesSalida,
    carrilEntradaId,
    setCarrilEntradaId,
    carrilSalidaId,
    setCarrilSalidaId,
    vehiculosFiltrados,
    tarifasVigentes,
    sinTarifasActivas,
    resumenOperativo,
    placa,
    setPlaca,
    placaManual,
    setPlacaManual,
    validacionPlaca,
    vehiculoActivoEnCampo,
    confianza,
    setConfianza,
    filtroActivos,
    setFiltroActivos,
    filtroEstadoActivos,
    setFiltroEstadoActivos,
    panel,
    ultimoTicket,
    cargando,
    cargandoDatos,
    mensajeError,
    mensajeExito,
    ventanaActiva,
    setVentanaActiva,
    activeModal,
    prefillPago,
    abrirModalPago,
    cerrarModal,
    irACajaConVehiculo,
    cargarDatosOperativos,
    refrescarVehiculosActivos,
    buscarVehiculoActivo,
    registrarEntradaManual,
    confirmarPlacaManual,
    manejarSubidaImagen,
    validarSalida,
    copiarCodigo,
  } = useOperatorController({ accessToken, estadoInicial });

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

      {(mensajeError || mensajeExito) && (
        <div className="operator-notice-bar">
          {mensajeError && <Alert variant="error">{mensajeError}</Alert>}
          {mensajeExito && <Alert variant="success">{mensajeExito}</Alert>}
        </div>
      )}

      {ventanaActiva === "control" && (
        <LaneControlView
          cargando={cargando}
          carrilEntradaId={carrilEntradaId}
          carrilSalidaId={carrilSalidaId}
          carrilesEntrada={carrilesEntrada}
          carrilesSalida={carrilesSalida}
          confianza={confianza}
          onAbrirCajaConCodigo={(codigoRef, placaRef) =>
            abrirModalPago(codigoRef, placaRef)
          }
          onChangeConfianza={setConfianza}
          onChangePlaca={setPlaca}
          onChangePlacaManual={setPlacaManual}
          onConfirmarPlacaManual={confirmarPlacaManual}
          onCopyCode={copiarCodigo}
          onSelectCarrilEntrada={setCarrilEntradaId}
          onSelectCarrilSalida={setCarrilSalidaId}
          onSelectImagen={manejarSubidaImagen}
          onSubmitEntradaManual={() => registrarEntradaManual()}
          onValidarSalida={validarSalida}
          panel={panel}
          placa={placa}
          placaManual={placaManual}
          sinTarifasActivas={sinTarifasActivas}
          ultimoTicket={ultimoTicket}
          validacionPlaca={validacionPlaca}
          vehiculoActivoEnCampo={vehiculoActivoEnCampo}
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
          initialCode={prefillPago.codigo}
          initialPlate={prefillPago.placa}
          onExitVehicle={validarSalida}
          onPaymentConfirmed={() => void refrescarVehiculosActivos()}
          onSelectCarrilSalida={setCarrilSalidaId}
          onToast={showToast}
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

      <ModalValidacionPagoSalida
        carrilSalidaId={carrilSalidaId}
        carrilesSalida={carrilesSalida}
        initialCode={prefillPago.codigo}
        initialPlate={prefillPago.placa}
        isOpen={activeModal === "pago"}
        onClose={cerrarModal}
        onExitVehicle={validarSalida}
        onPaymentConfirmed={() => void refrescarVehiculosActivos()}
        onSelectCarrilSalida={setCarrilSalidaId}
        onToast={showToast}
      />

      <ModalTarifasOperador
        isOpen={activeModal === "tarifas"}
        onClose={cerrarModal}
      />

      <ToastContainer onDismiss={dismissToast} toasts={toasts} />
    </section>
  );
}

export default PanelOperador;
