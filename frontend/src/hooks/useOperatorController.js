import { useCallback, useEffect, useMemo, useState } from "react";

import {
  listActiveVehicles,
  registerEntryByImage,
} from "../api/accessService.js";
import { listCarriles } from "../api/carrilService.js";
import { listOperatorTariffs } from "../api/tariffService.js";
import { getAccessToken } from "../auth/tokenStore.js";
import {
  clasificarTipoVehiculo,
  construirMensajeVehiculoActivo,
  normalizarPlaca,
  validarFormatoPlaca,
} from "../utils/plate.js";
import { useKeyboardShortcuts } from "./useKeyboardShortcuts.js";
import { useToast } from "./useToast.js";

export const PANEL_INICIAL = {
  estado: "ESPERANDO",
  placa: "",
  confianza: null,
  tipoVehiculo: "",
  valorPagar: 0,
  cobroId: null,
  codigoReferencia: null,
  barreraAbierta: false,
  motivoBarrera: "En espera de lectura de vehículo.",
  requiereManual: false,
  ultimaActualizacion: null,
  fotoUrl: null,
  ultimoMovimiento: null,
  error: null,
};

function extraerPlacaDesdeNombreArchivo(nombreArchivo) {
  if (!nombreArchivo) return "";
  const base = String(nombreArchivo).replace(/\.[^.]+$/, "");
  const primeraParte = base.split("_")[0] || "";
  return normalizarPlaca(primeraParte);
}

function describirTipoVehiculo(placa) {
  const tipo = clasificarTipoVehiculo(placa);
  if (tipo === "CARRO") return "Automóvil (CARRO)";
  if (tipo === "MOTO") return "Motocicleta (MOTO)";
  return "VEHICULO";
}

function formatearMensajeErrorApi(body, statusCode) {
  if (typeof body?.detail === "string" && body.detail.trim()) {
    return body.detail;
  }
  if (Array.isArray(body?.detail)) {
    const joined = body.detail
      .map((item) => item?.msg)
      .filter(Boolean)
      .join("; ");
    if (joined) return joined;
  }
  return `Error ${statusCode} al comunicarse con la API.`;
}

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/+$/, "");

async function postOperacionApi(endpoint, body, accessToken) {
  const token = accessToken || getAccessToken();
  const headers = { "Content-Type": "application/json" };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const url = `${API_BASE_URL}${endpoint.startsWith("/") ? endpoint : `/${endpoint}`}`;
  const response = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  let parsed = null;
  try {
    parsed = await response.json();
  } catch {
    parsed = null;
  }
  if (!response.ok) {
    const error = new Error(formatearMensajeErrorApi(parsed, response.status));
    error.status = response.status;
    error.detail = parsed?.detail;
    throw error;
  }
  return parsed;
}

export function useOperatorController({
  accessToken,
  estadoInicial = PANEL_INICIAL,
} = {}) {
  const { toasts, showToast, dismissToast } = useToast();

  const [carrilesEntrada, setCarrilesEntrada] = useState([]);
  const [carrilesSalida, setCarrilesSalida] = useState([]);
  const [carrilEntradaId, setCarrilEntradaId] = useState("");
  const [carrilSalidaId, setCarrilSalidaId] = useState("");
  const [vehiculosActivos, setVehiculosActivos] = useState([]);
  const [tarifasVigentes, setTarifasVigentes] = useState([]);
  const [tarifasLoaded, setTarifasLoaded] = useState(false);

  const [placa, setPlaca] = useState("");
  const [placaManual, setPlacaManual] = useState(
    estadoInicial?.placa ? String(estadoInicial.placa) : "",
  );
  const [confianza, setConfianza] = useState("0.98");
  const [filtroActivos, setFiltroActivos] = useState("");
  const [filtroEstadoActivos, setFiltroEstadoActivos] = useState("TODOS");

  const [panel, setPanel] = useState(() => ({
    ...PANEL_INICIAL,
    ...estadoInicial,
  }));
  const [ultimoTicket, setUltimoTicket] = useState(null);
  const [cargando, setCargando] = useState(false);
  const [cargandoDatos, setCargandoDatos] = useState(false);
  const [mensajeError, setMensajeError] = useState("");
  const [mensajeExito, setMensajeExito] = useState("");

  const [ventanaActiva, setVentanaActiva] = useState("control");
  const [activeModal, setActiveModal] = useState(null);
  const [prefillPago, setPrefillPago] = useState({ codigo: "", placa: "" });

  const limpiarMensajes = useCallback(() => {
    setMensajeError("");
    setMensajeExito("");
  }, []);

  const cargarDatosOperativos = useCallback(async () => {
    setCargandoDatos(true);
    try {
      const [carriles, activos, tarifas] = await Promise.all([
        listCarriles(accessToken),
        listActiveVehicles(),
        listOperatorTariffs(),
      ]);

      const listaCarriles = Array.isArray(carriles) ? carriles : [];
      const entradas = listaCarriles.filter((item) => item.sentido === "ENTRADA");
      const salidas = listaCarriles.filter((item) => item.sentido === "SALIDA");

      setCarrilesEntrada(entradas);
      setCarrilesSalida(salidas);

      setCarrilEntradaId((actual) => {
        const elegido =
          actual && entradas.some((c) => c.id === actual)
            ? actual
            : entradas[0]?.id || "";
        const entradaObj = entradas.find((c) => c.id === elegido);
        const salidaMatch = entradaObj?.sede_id
          ? salidas.find((c) => c.sede_id === entradaObj.sede_id)
          : salidas[0];
        setCarrilSalidaId((actualSalida) => {
          if (
            actualSalida &&
            salidas.some(
              (c) =>
                c.id === actualSalida &&
                (!entradaObj?.sede_id || c.sede_id === entradaObj.sede_id),
            )
          ) {
            return actualSalida;
          }
          return salidaMatch?.id || salidas[0]?.id || "";
        });
        return elegido;
      });

      setVehiculosActivos(Array.isArray(activos) ? activos : []);
      setTarifasVigentes(Array.isArray(tarifas) ? tarifas : []);
      setTarifasLoaded(true);
    } catch (requestError) {
      setMensajeError(
        requestError?.message ||
          "No fue posible cargar la información operativa del parqueadero.",
      );
    } finally {
      setCargandoDatos(false);
    }
  }, [accessToken]);

  useEffect(() => {
    if (!accessToken) {
      return;
    }
    void cargarDatosOperativos();
  }, [accessToken, cargarDatosOperativos]);

  const refrescarVehiculosActivos = useCallback(async () => {
    try {
      const activos = await listActiveVehicles();
      setVehiculosActivos(Array.isArray(activos) ? activos : []);
    } catch {
      // No bloquear la operación principal si el refresco secundario falla.
    }
  }, []);

  const seleccionarCarrilEntrada = useCallback(
    (nuevoCarrilId) => {
      setCarrilEntradaId(nuevoCarrilId);
      const entradaObj = carrilesEntrada.find((c) => c.id === nuevoCarrilId);
      if (entradaObj?.sede_id) {
        const salidaSede = carrilesSalida.find(
          (c) => c.sede_id === entradaObj.sede_id,
        );
        setCarrilSalidaId(salidaSede?.id || "");
      }
    },
    [carrilesEntrada, carrilesSalida],
  );

  const carrilesSalidaFiltrados = useMemo(() => {
    const entradaObj = carrilesEntrada.find((c) => c.id === carrilEntradaId);
    if (!entradaObj?.sede_id) return carrilesSalida;
    const porSede = carrilesSalida.filter(
      (c) => c.sede_id === entradaObj.sede_id,
    );
    return porSede.length > 0 ? porSede : carrilesSalida;
  }, [carrilEntradaId, carrilesEntrada, carrilesSalida]);

  const sinTarifasActivas = tarifasLoaded && tarifasVigentes.length === 0;

  const buscarVehiculoActivo = useCallback(
    (rawPlaca) => {
      const limpia = normalizarPlaca(rawPlaca);
      if (!limpia) return null;
      return (
        vehiculosActivos.find((v) => normalizarPlaca(v.placa) === limpia) || null
      );
    },
    [vehiculosActivos],
  );

  const validacionPlaca = useMemo(() => validarFormatoPlaca(placa), [placa]);
  const vehiculoActivoEnCampo = useMemo(
    () => buscarVehiculoActivo(placa),
    [buscarVehiculoActivo, placa],
  );

  const aplicarResultadoEntrada = useCallback(
    (data, { confianzaFallback = null, tituloToast = "Ingreso registrado" } = {}) => {
      const ticket = {
        placa: data.placa,
        horaEntrada: data.ocurrido_en,
        codigoReferencia: data.codigo_referencia ?? null,
        valor: data.valor,
        valorPagar: Number(data.valor || 0),
        franja: data.franja,
        paseVigente: Boolean(data.pase_vigente),
        cobroId: data.cobro_id ?? null,
        tipoVehiculo: describirTipoVehiculo(data.placa),
      };
      setUltimoTicket(ticket);

      const estadoEntrada = data.pase_vigente
        ? "LISTO_PARA_SALIR"
        : data.cobro_id
          ? "EN_PARQUEADERO"
          : "SIN_COBRO";

      const motivoEntrada = data.pase_vigente
        ? `Ingreso autorizado para ${data.placa} con pase vigente del día.`
        : data.motivo || `Vehículo ${data.placa} dentro del parqueadero.`;

      setPanel({
        estado: estadoEntrada,
        placa: data.placa,
        confianza: data.confianza_lpr ?? confianzaFallback,
        tipoVehiculo: ticket.tipoVehiculo,
        valorPagar: Number(data.valor || 0),
        cobroId: data.cobro_id ?? null,
        codigoReferencia: data.codigo_referencia ?? null,
        barreraAbierta: true,
        motivoBarrera: motivoEntrada,
        requiereManual: false,
        ultimaActualizacion: data.ocurrido_en,
        fotoUrl: data.foto_url ?? null,
        ultimoMovimiento: "ENTRADA",
        error: null,
      });

      const detalleCobro = data.pase_vigente
        ? `Entrada registrada para ${data.placa} con pase vigente del día (ya pagado previamente).`
        : data.cobro_id
          ? `Entrada registrada para ${data.placa}. Referencia: ${data.codigo_referencia || "N/A"}.`
          : `Entrada registrada para ${data.placa} sin cobro generado (tarifa en $0).`;

      setMensajeExito(detalleCobro);
      showToast({
        variant: data.cobro_id || data.pase_vigente ? "success" : "warning",
        title: tituloToast,
        message: data.codigo_referencia
          ? `${data.placa} · Ref: ${data.codigo_referencia}`
          : detalleCobro,
      });
    },
    [showToast],
  );

  const registrarEntradaManual = useCallback(
    async ({ placa: placaEntrada, confianza: confianzaEntrada } = {}) => {
      limpiarMensajes();

      if (!carrilEntradaId) {
        setMensajeError("Selecciona un carril de entrada válido.");
        return false;
      }

      const placaObjetivo = normalizarPlaca(placaEntrada ?? placa);
      if (!placaObjetivo) {
        const msg =
          "Ingresa la placa del vehículo antes de registrar el ingreso (ej. ABC123 o ABC12D).";
        setMensajeError(msg);
        showToast({
          variant: "warning",
          title: "Placa requerida",
          message: msg,
        });
        return false;
      }

      const formato = validarFormatoPlaca(placaObjetivo);
      if (!formato.valid) {
        setMensajeError(
          "Formato de placa inválido. Usa ABC123 (carro) o ABC12D (moto).",
        );
        return false;
      }

      const activo = buscarVehiculoActivo(placaObjetivo);
      if (activo) {
        const msg = construirMensajeVehiculoActivo(activo);
        setMensajeError(msg);
        showToast({
          variant: "warning",
          title: "Vehículo ya activo",
          message: msg,
        });
        return false;
      }

      setCargando(true);
      try {
        const payload = {
          carril_id: carrilEntradaId,
          placa: placaObjetivo,
          confianza_lpr: Number(confianzaEntrada ?? confianza),
        };

        const data = await postOperacionApi(
          "/accesos/entrada/simulada",
          payload,
          accessToken,
        );
        aplicarResultadoEntrada(data, {
          confianzaFallback: Number(confianzaEntrada ?? confianza),
          tituloToast: "Ingreso registrado",
        });
        setPlaca("");
        await refrescarVehiculosActivos();
        return true;
      } catch (requestError) {
        const msg =
          requestError?.message ||
          "No fue posible registrar el ingreso del vehículo.";
        setMensajeError(msg);
        setPanel((actual) => ({ ...actual, error: msg }));
        showToast({ variant: "error", title: "Error en ingreso", message: msg });
        return false;
      } finally {
        setCargando(false);
      }
    },
    [
      accessToken,
      aplicarResultadoEntrada,
      buscarVehiculoActivo,
      carrilEntradaId,
      confianza,
      limpiarMensajes,
      placa,
      refrescarVehiculosActivos,
      showToast,
    ],
  );

  const manejarSubidaImagen = useCallback(
    async (event, overrides = {}) => {
      const archivo = event?.target?.files?.[0];
      if (!archivo) return;

      limpiarMensajes();
      if (!carrilEntradaId) {
        setMensajeError(
          "Selecciona un carril de entrada antes de subir la imagen.",
        );
        if (event.target) event.target.value = "";
        return;
      }

      setCargando(true);
      try {
        const formData = new FormData();
        formData.append("imagen", archivo);
        formData.append("carril_id", carrilEntradaId);
        if (carrilSalidaId) {
          formData.append("carril_salida_id", carrilSalidaId);
        }

        const placaManualOverride = normalizarPlaca(
          overrides.placaSimulada ?? placa,
        );
        if (placaManualOverride) {
          formData.append("placa_simulada", placaManualOverride);
          formData.append(
            "confianza_simulada",
            String(overrides.confianzaSimulada ?? confianza ?? 0.98),
          );
        }

        const data = await registerEntryByImage(formData);
        if (data.tipo_movimiento === "SALIDA") {
          const abre = Boolean(data.barrera_abre);
          setPanel({
            estado: abre ? "BARRERA_ABIERTA" : "COBRO_PENDIENTE",
            placa: data.placa,
            confianza: data.confianza_lpr ?? null,
            tipoVehiculo: describirTipoVehiculo(data.placa),
            valorPagar: Number(data.valor || 0),
            cobroId: data.cobro_id ?? null,
            codigoReferencia: data.codigo_referencia ?? null,
            barreraAbierta: abre,
            motivoBarrera:
              data.motivo ||
              (abre
                ? `Salida autorizada para ${data.placa}.`
                : "F-05: Salida rechazada."),
            requiereManual: false,
            ultimaActualizacion: data.ocurrido_en,
            fotoUrl: data.foto_url ?? null,
            ultimoMovimiento: "SALIDA",
            error: abre ? null : data.motivo,
          });
          if (abre) {
            const msg = `Salida detectada y autorizada para ${data.placa}.`;
            setMensajeExito(msg);
            showToast({
              variant: "success",
              title: "Salida automática por imagen",
              message: data.motivo || msg,
            });
          } else {
            const msg = `Salida detectada para ${data.placa}. ${data.motivo || "Pago pendiente."}`;
            setMensajeError(msg);
            showToast({
              variant: "warning",
              title: "Pago requerido antes de salir",
              message: data.motivo || msg,
            });
          }
        } else {
          aplicarResultadoEntrada(data, {
            tituloToast: "Ingreso automático por imagen",
          });
        }
        await refrescarVehiculosActivos();
      } catch (requestError) {
        const detail = String(requestError?.detail || "");
        const esBajaConfianza =
          detail.toUpperCase().includes("CONFIANZA_LPR_INSUFICIENTE") ||
          String(requestError?.message || "")
            .toLowerCase()
            .includes("confianza");

        if (esBajaConfianza) {
          const placaDetectada =
            normalizarPlaca(overrides.placaSimulada ?? placa) ||
            extraerPlacaDesdeNombreArchivo(archivo.name);
          setPlacaManual(placaDetectada);
          setPanel((actual) => ({
            ...actual,
            estado: "BAJA_CONFIANZA",
            placa: placaDetectada || actual.placa,
            requiereManual: true,
            barreraAbierta: false,
            motivoBarrera: "Lectura LPR con baja confianza. Valida manualmente.",
          }));
        }

        const msg =
          requestError?.message ||
          "No fue posible procesar la imagen del vehículo.";
        setMensajeError(msg);
        showToast({
          variant: esBajaConfianza ? "warning" : "error",
          title: esBajaConfianza ? "Validación manual requerida" : "Error al leer imagen",
          message: msg,
        });
      } finally {
        setCargando(false);
        if (event?.target) {
          event.target.value = "";
        }
      }
    },
    [
      aplicarResultadoEntrada,
      carrilEntradaId,
      carrilSalidaId,
      confianza,
      limpiarMensajes,
      placa,
      refrescarVehiculosActivos,
      showToast,
    ],
  );

  const confirmarPlacaManual = useCallback(
    async (event) => {
      if (event) event.preventDefault();
      const ok = await registrarEntradaManual({
        placa: placaManual,
        confianza: 1.0,
      });
      if (ok) {
        setPlacaManual("");
      }
      return ok;
    },
    [placaManual, registrarEntradaManual],
  );

  const validarSalida = useCallback(
    async (placaObjetivo) => {
      limpiarMensajes();
      if (!carrilSalidaId) {
        setMensajeError("Selecciona un carril de salida válido.");
        return null;
      }

      const limpia = normalizarPlaca(placaObjetivo ?? (placa || panel.placa));
      if (!limpia) {
        setMensajeError("Ingresa o selecciona una placa para validar la salida.");
        return null;
      }

      setCargando(true);
      try {
        const data = await postOperacionApi(
          "/accesos/salida",
          {
            placa: limpia,
            carril_id: carrilSalidaId,
          },
          accessToken,
        );
        const abre = Boolean(data.barrera_abre);
        setPanel((actual) => ({
          ...actual,
          placa: data.placa || limpia,
          estado: abre ? "BARRERA_ABIERTA" : "COBRO_PENDIENTE",
          barreraAbierta: abre,
          motivoBarrera:
            data.motivo ||
            (abre
              ? `Salida autorizada para ${limpia}.`
              : "La barrera no abrió por saldo pendiente."),
          ultimaActualizacion: data.registrado_en,
          cobroId: data.cobro_id ?? actual.cobroId,
          valorPagar:
            data.valor !== undefined && data.valor !== null
              ? Number(data.valor)
              : actual.valorPagar,
          codigoReferencia: data.codigo_referencia ?? actual.codigoReferencia,
          requiereManual: false,
          ultimoMovimiento: "SALIDA",
          error: abre ? null : data.motivo,
        }));
        if (abre) {
          setMensajeExito(data.motivo || `Salida autorizada para ${limpia}.`);
          showToast({
            variant: "success",
            title: "Salida autorizada",
            message: data.motivo || `Barrera abierta para ${limpia}.`,
          });
        } else {
          setMensajeError(
            data.motivo || "La barrera no abrió por saldo pendiente.",
          );
          showToast({
            variant: "warning",
            title: "Salida retenida",
            message: data.motivo || "Valida primero el código de referencia.",
          });
        }
        await refrescarVehiculosActivos();
        return data;
      } catch (requestError) {
        const msg =
          requestError?.message ||
          "No fue posible validar la salida del vehículo.";
        setMensajeError(msg);
        showToast({ variant: "error", title: "Error de salida", message: msg });
        return null;
      } finally {
        setCargando(false);
      }
    },
    [
      accessToken,
      carrilSalidaId,
      limpiarMensajes,
      panel.placa,
      placa,
      refrescarVehiculosActivos,
      showToast,
    ],
  );

  const copiarCodigo = useCallback(
    async (codigo) => {
      if (!codigo) return;
      try {
        if (navigator?.clipboard?.writeText) {
          await navigator.clipboard.writeText(codigo);
        }
        showToast({
          variant: "success",
          title: "Código copiado",
          message: `${codigo} copiado al portapapeles.`,
        });
      } catch {
        showToast({
          variant: "info",
          title: "Código disponible",
          message: `Referencia: ${codigo}`,
        });
      }
    },
    [showToast],
  );

  const abrirModalEntrada = useCallback(() => {
    setActiveModal("entrada");
  }, []);

  const abrirModalPago = useCallback((codigo = "", placaRef = "") => {
    setPrefillPago({ codigo: codigo || "", placa: placaRef || "" });
    setActiveModal("pago");
  }, []);

  const abrirModalTarifas = useCallback(() => {
    setActiveModal("tarifas");
  }, []);

  const cerrarModal = useCallback(() => {
    setActiveModal(null);
  }, []);

  const irACajaConVehiculo = useCallback((vehiculo) => {
    setPrefillPago({
      codigo: vehiculo?.codigo_referencia || "",
      placa: vehiculo?.placa || "",
    });
    setVentanaActiva("caja");
  }, []);

  const keyboardShortcuts = useMemo(
    () => ({
      1: abrirModalEntrada,
      2: () => abrirModalPago(),
      3: abrirModalTarifas,
    }),
    [abrirModalEntrada, abrirModalPago, abrirModalTarifas],
  );

  useKeyboardShortcuts(keyboardShortcuts);

  const vehiculosFiltrados = useMemo(() => {
    const query = normalizarPlaca(filtroActivos);
    return vehiculosActivos.filter((item) => {
      const coincideTexto =
        !query ||
        normalizarPlaca(item.placa).includes(query) ||
        String(item.codigo_referencia || "")
          .toUpperCase()
          .includes(query);
      const coincideEstado =
        filtroEstadoActivos === "TODOS" ||
        item.estado_operativo === filtroEstadoActivos;
      return coincideTexto && coincideEstado;
    });
  }, [filtroActivos, filtroEstadoActivos, vehiculosActivos]);

  const resumenOperativo = useMemo(() => {
    const pendientes = vehiculosActivos.filter(
      (item) => item.estado_operativo === "PENDIENTE_PAGO",
    ).length;
    const listos = vehiculosActivos.filter(
      (item) => item.estado_operativo === "LISTO_PARA_SALIR",
    ).length;
    return {
      totalActivos: vehiculosActivos.length,
      pendientesPago: pendientes,
      listosParaSalir: listos,
    };
  }, [vehiculosActivos]);

  return {
    toasts,
    showToast,
    dismissToast,
    carrilesEntrada,
    carrilesSalida: carrilesSalidaFiltrados,
    carrilEntradaId,
    setCarrilEntradaId: seleccionarCarrilEntrada,
    carrilSalidaId,
    setCarrilSalidaId,
    vehiculosActivos,
    vehiculosFiltrados,
    tarifasVigentes,
    tarifasLoaded,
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
    abrirModalEntrada,
    abrirModalPago,
    abrirModalTarifas,
    cerrarModal,
    irACajaConVehiculo,
    limpiarMensajes,
    cargarDatosOperativos,
    refrescarVehiculosActivos,
    buscarVehiculoActivo,
    registrarEntradaManual,
    confirmarPlacaManual,
    manejarSubidaImagen,
    validarSalida,
    copiarCodigo,
  };
}
