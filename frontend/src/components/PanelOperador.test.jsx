import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import {
  listActiveVehicles,
  registerEntryByImage,
  registerExit,
  registerExitByImage,
  registerSimulatedEntry,
} from "../api/accessService.js";
import { getSiteOccupancy } from "../api/capacityService.js";
import { ApiError } from "../api/client.js";
import { listCarriles } from "../api/carrilService.js";
import {
  confirmGatewayPayment,
  createGatewayIntent,
  validatePaymentCode,
} from "../api/paymentService.js";
import { listOperatorTariffs } from "../api/tariffService.js";
import { AuthContext } from "../auth/authContext.js";
import ToastProvider from "../context/ToastProvider.jsx";
import { PanelOperador } from "./PanelOperador.jsx";

vi.mock("../api/accessService.js", () => ({
  registerEntryByImage: vi.fn(),
  registerSimulatedEntry: vi.fn(),
  registerExit: vi.fn(),
  registerExitByImage: vi.fn(),
  listActiveVehicles: vi.fn().mockResolvedValue([]),
}));
vi.mock("../api/carrilService.js", () => ({
  listCarriles: vi.fn(),
}));
vi.mock("../api/paymentService.js", () => ({
  validatePaymentCode: vi.fn(),
  createGatewayIntent: vi.fn(),
  confirmGatewayPayment: vi.fn(),
}));
vi.mock("../api/tariffService.js", () => ({
  listOperatorTariffs: vi.fn().mockResolvedValue([]),
}));
vi.mock("../api/capacityService.js", () => ({
  getSiteOccupancy: vi.fn().mockResolvedValue({
    sede_id: "site-1",
    sede_nombre: "Sede central",
    carro: {
      tipo_vehiculo: "CARRO",
      capacidad: 20,
      ocupados: 12,
      libres: 8,
      estado: "DISPONIBLE",
    },
    moto: {
      tipo_vehiculo: "MOTO",
      capacidad: 10,
      ocupados: 4,
      libres: 6,
      estado: "DISPONIBLE",
    },
  }),
}));

function renderConSesion(props = {}) {
  return render(
    <ToastProvider>
      <AuthContext.Provider
        value={{ accessToken: "operator-token", isAuthenticated: true }}
      >
        <PanelOperador {...props} />
      </AuthContext.Provider>
    </ToastProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it("muestra barrera abierta cuando un carro tiene cobro pagado", () => {
  render(
    <PanelOperador
      estadoInicial={{
        estado: "BARRERA_ABIERTA",
        placa: "ABC123",
        confianza: 0.987,
        tipoVehiculo: "Automóvil (CARRO)",
        valorPagar: 8500,
        cobroId: null,
        barreraAbierta: true,
        motivoBarrera: "Pago confirmado. Salida autorizada para ABC123.",
      }}
    />,
  );

  expect(screen.getByTestId("placa-leida")).toHaveTextContent("ABC123");
  expect(screen.getByTestId("estado-badge")).toHaveTextContent("Barrera abierta");
  expect(screen.getByText(/✓ ABIERTA/i)).toBeInTheDocument();
  expect(screen.getByText(/Salida autorizada para ABC123/i)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Resumen" })).not.toBeInTheDocument();
  expect(screen.queryByText(/Alt\+1/i)).not.toBeInTheDocument();
});

it("muestra barrera cerrada con motivo cuando hay cobro pendiente", () => {
  render(
    <PanelOperador
      estadoInicial={{
        estado: "COBRO_PENDIENTE",
        placa: "XYZ789",
        confianza: 0.95,
        tipoVehiculo: "Automóvil (CARRO)",
        valorPagar: 5000,
        cobroId: "cobro-1",
        barreraAbierta: false,
        motivoBarrera: "F-05: Salida rechazada. El vehículo posee una deuda pendiente.",
      }}
    />,
  );

  expect(screen.getByTestId("estado-badge")).toHaveTextContent("Cobro pendiente");
  expect(screen.getByText(/✕ BARRERA CERRADA/i)).toBeInTheDocument();
  expect(screen.getByText(/deuda pendiente/i)).toBeInTheDocument();
});

it("muestra el formulario de lectura manual ante baja confianza", () => {
  render(
    <ToastProvider>
      <PanelOperador
        estadoInicial={{
          estado: "BAJA_CONFIANZA",
          placa: "ABC12B",
          confianza: 0.724,
          tipoVehiculo: "Automóvil (CARRO)",
          valorPagar: 0,
          cobroId: null,
          barreraAbierta: false,
          motivoBarrera: "Validación manual pendiente.",
          requiereManual: true,
        }}
      />
    </ToastProvider>,
  );

  expect(
    screen.getByRole("dialog", { name: "Lectura manual" }),
  ).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /Confirmar placa manual/i })).toBeInTheDocument();
});

it("carga los carriles desde la API y separa entrada de salida", async () => {
  listActiveVehicles.mockResolvedValue([]);
  listCarriles.mockResolvedValue([
    {
      id: "lane-in-a-12345678",
      sentido: "ENTRADA",
      sede_id: "site-a",
      sede_nombre: "Sede A",
    },
    {
      id: "lane-out-a-12345678",
      sentido: "SALIDA",
      sede_id: "site-a",
      sede_nombre: "Sede A",
    },
    {
      id: "lane-in-b-12345678",
      sentido: "ENTRADA",
      sede_id: "site-b",
      sede_nombre: "Sede B",
    },
    {
      id: "lane-out-b-12345678",
      sentido: "SALIDA",
      sede_id: "site-b",
      sede_nombre: "Sede B",
    },
  ]);
  renderConSesion();

  await waitFor(() => expect(listCarriles).toHaveBeenCalledTimes(2));
  expect(listCarriles).toHaveBeenCalledWith({ sentido: "ENTRADA" });
  expect(listCarriles).toHaveBeenCalledWith({ sentido: "SALIDA" });
  expect(screen.getByRole("combobox", { name: "Carril de entrada" })).toHaveValue(
    "lane-in-a-12345678",
  );
  expect(screen.getByRole("combobox", { name: "Carril de salida" })).toHaveValue(
    "lane-out-a-12345678",
  );
  expect(
    screen.getByRole("combobox", { name: "Carril de salida" }).options,
  ).toHaveLength(2);
  fireEvent.change(screen.getByRole("combobox", { name: "Carril de entrada" }), {
    target: { value: "lane-in-b-12345678" },
  });
  expect(screen.getByRole("combobox", { name: "Carril de salida" })).toHaveValue(
    "lane-out-b-12345678",
  );
});

it("envía la imagen automáticamente y actualiza vehículos activos", async () => {
  listActiveVehicles.mockResolvedValue([]);
  listCarriles.mockResolvedValue([
    {
      id: "lane-in-12345678",
      sentido: "ENTRADA",
      sede_id: "site-1",
      sede_nombre: "Sede central",
    },
    {
      id: "lane-out-12345678",
      sentido: "SALIDA",
      sede_id: "site-1",
      sede_nombre: "Sede central",
    },
  ]);
  listActiveVehicles
    .mockResolvedValueOnce([])
    .mockResolvedValue([
      {
        placa: "ABC123",
        sede_id: "site-1",
        sede_nombre: "Sede central",
        tipo_vehiculo: "CARRO",
        hora_entrada: "2026-03-10T10:00:00Z",
        cobro_id: "charge-1",
        codigo_referencia: "PAY-4411",
        valor: "12000.00",
        estado_cobro: "PENDIENTE",
        estado_operativo: "PENDIENTE_PAGO",
      },
    ]);
  registerEntryByImage.mockResolvedValue({
    placa: "ABC123",
    tipo_vehiculo: "CARRO",
    confianza_lpr: 0.92,
    cobro_creado: true,
    valor: "12000.00",
    cobro_id: "charge-1",
    codigo_referencia: "PAY-4411",
    franja: "DIURNA",
    tipo_movimiento: "ENTRADA",
  });
  renderConSesion();
  await waitFor(() =>
    expect(screen.getByRole("combobox", { name: "Carril de entrada" })).toHaveValue(
      "lane-in-12345678",
    ),
  );

  fireEvent.click(screen.getByTestId("btn-abrir-ingreso"));
  const image = new File(["jpeg"], "ABC123_0.92.jpg", { type: "image/jpeg" });
  fireEvent.change(screen.getByLabelText("Cargar imagen de placa"), {
    target: { files: [image] },
  });

  await waitFor(() => expect(registerEntryByImage).toHaveBeenCalledTimes(1));
  const formData = registerEntryByImage.mock.calls[0][0];
  expect(formData.get("imagen")).toBe(image);
  expect(formData.get("carril_id")).toBe("lane-in-12345678");
  expect(screen.queryByRole("button", { name: /Registrar por imagen/i })).toBeNull();
  expect(await screen.findByTestId("placa-leida")).toHaveTextContent("ABC123");
  expect(screen.getByTestId("tipo-vehiculo-leido")).toHaveTextContent(
    "Automóvil (CARRO)",
  );
  expect(screen.getByTestId("codigo-referencia-actual")).toHaveTextContent(
    "PAY-4411",
  );

  await waitFor(() =>
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
  );
  fireEvent.click(screen.getByRole("button", { name: /Vehículos activos/i }));
  expect(await screen.findByText("PAY-4411")).toBeInTheDocument();
});

it("abre lectura manual cuando la imagen tiene confianza baja", async () => {
  listActiveVehicles.mockResolvedValue([]);
  listCarriles.mockResolvedValue([
    {
      id: "lane-in-12345678",
      sentido: "ENTRADA",
      sede_nombre: "Sede central",
    },
    {
      id: "lane-out-12345678",
      sentido: "SALIDA",
      sede_nombre: "Sede central",
    },
  ]);
  registerEntryByImage.mockRejectedValueOnce(
    new ApiError("La confianza de la lectura es baja.", {
      status: 422,
      code: "HTTP_422",
      codigo: "CONFIANZA_LPR_INSUFICIENTE",
      mensaje: "La confianza de la lectura es baja.",
    }),
  );
  renderConSesion();
  await waitFor(() =>
    expect(screen.getByRole("combobox", { name: "Carril de entrada" })).toHaveValue(
      "lane-in-12345678",
    ),
  );

  fireEvent.click(screen.getByTestId("btn-abrir-ingreso"));
  fireEvent.change(screen.getByLabelText("Cargar imagen de placa"), {
    target: {
      files: [new File(["jpeg"], "ABC123_0.40.jpg", { type: "image/jpeg" })],
    },
  });

  expect(
    await screen.findByRole("button", { name: /Confirmar placa manual/i }),
  ).toBeInTheDocument();
  expect(screen.getByLabelText("Placa corregida")).toHaveValue("ABC123");
});

it("muestra error de la API sin dejar la pantalla en blanco", async () => {
  registerSimulatedEntry.mockRejectedValueOnce(
    new ApiError("Error interno del servidor", {
      status: 500,
      code: "HTTP_500",
    }),
  );

  listActiveVehicles.mockResolvedValue([]);
  listCarriles.mockResolvedValue([
    {
      id: "lane-in-12345678",
      sentido: "ENTRADA",
      sede_nombre: "Sede central",
    },
    {
      id: "lane-out-12345678",
      sentido: "SALIDA",
      sede_nombre: "Sede central",
    },
  ]);
  renderConSesion();
  await waitFor(() =>
    expect(screen.getByRole("combobox", { name: "Carril de entrada" })).toHaveValue(
      "lane-in-12345678",
    ),
  );
  fireEvent.change(screen.getByRole("combobox", { name: "Carril de entrada" }), {
    target: { value: "lane-in-12345678" },
  });
  fireEvent.click(screen.getByTestId("btn-abrir-ingreso"));
  fireEvent.change(screen.getByLabelText("Placa"), {
    target: { value: "ERR999" },
  });
  fireEvent.click(screen.getByRole("button", { name: /Confirmar ingreso/i }));

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Error interno del servidor",
  );
  expect(screen.getByText(/Panel del carril/i)).toBeInTheDocument();
});

it("muestra la instrucción del carril de salida si la imagen detecta un vehículo ya dentro", async () => {
  listActiveVehicles.mockResolvedValue([]);
  listCarriles.mockResolvedValue([
    {
      id: "lane-in-12345678",
      sentido: "ENTRADA",
      sede_id: "site-1",
      sede_nombre: "Sede central",
    },
    {
      id: "lane-out-12345678",
      sentido: "SALIDA",
      sede_id: "site-1",
      sede_nombre: "Sede central",
    },
  ]);
  registerEntryByImage
    .mockResolvedValueOnce({
      placa: "ABC123",
      confianza_lpr: 0.92,
      cobro_creado: true,
      valor: "12000.00",
      cobro_id: "charge-1",
      codigo_referencia: "PAY-7001",
      franja: "DIURNA",
      tipo_movimiento: "ENTRADA",
      barrera_abre: true,
    })
    .mockRejectedValueOnce(
      new ApiError("La placa ABC123 ya se encuentra dentro de la sede.", {
        status: 409,
        code: "HTTP_409",
        codigo: "PLACA_YA_DENTRO",
        mensaje: "La placa ABC123 ya se encuentra dentro de la sede.",
      }),
    );

  renderConSesion();
  await waitFor(() =>
    expect(screen.getByRole("combobox", { name: "Carril de entrada" })).toHaveValue(
      "lane-in-12345678",
    ),
  );

  fireEvent.click(screen.getByTestId("btn-abrir-ingreso"));
  const image = new File(["jpeg"], "ABC123_0.92.jpg", { type: "image/jpeg" });
  fireEvent.change(screen.getByLabelText("Cargar imagen de placa"), {
    target: { files: [image] },
  });
  expect(
    await screen.findByTestId("codigo-referencia-actual"),
  ).toHaveTextContent("PAY-7001");
  await waitFor(() =>
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
  );

  fireEvent.click(screen.getByTestId("btn-abrir-ingreso"));
  fireEvent.change(screen.getByLabelText("Cargar imagen de placa"), {
    target: { files: [image] },
  });

  expect(await screen.findByTestId("toast-error")).toHaveTextContent(
    "El vehículo ya está dentro; regístralo en el carril de salida",
  );
});

it("elimina botones redundantes y pago en efectivo, y permite atajos Alt+1/2/3 ocultos", async () => {
  registerExit.mockResolvedValueOnce({
    placa: "ABC123",
    carril_id: "lane-out-12345678",
    barrera_abre: false,
    motivo: "F-05: Salida rechazada. El vehículo posee una deuda pendiente.",
    registrado_en: "2026-03-10T14:00:00Z",
    cobro_id: "charge-99",
    valor: "12000.00",
    codigo_referencia: "PAY-9901",
  });

  listActiveVehicles.mockResolvedValue([]);
  listCarriles.mockResolvedValue([
    {
      id: "lane-in-12345678",
      sentido: "ENTRADA",
      sede_id: "site-1",
      sede_nombre: "Sede central",
    },
    {
      id: "lane-out-12345678",
      sentido: "SALIDA",
      sede_id: "site-1",
      sede_nombre: "Sede central",
    },
  ]);

  renderConSesion();
  await waitFor(() =>
    expect(screen.getByRole("combobox", { name: "Carril de entrada" })).toHaveValue(
      "lane-in-12345678",
    ),
  );

  expect(
    screen.queryByRole("button", { name: /Validar placa manualmente/i }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: /Confirmar pago en efectivo/i }),
  ).not.toBeInTheDocument();

  fireEvent.click(screen.getByTestId("btn-abrir-salida"));
  fireEvent.change(screen.getByLabelText("Placa de salida"), {
    target: { value: "  abc-123  " },
  });
  expect(screen.getByLabelText("Placa de salida")).toHaveValue("ABC123");
  fireEvent.click(screen.getByRole("button", { name: /Confirmar salida/i }));

  await waitFor(() => expect(registerExit).toHaveBeenCalledTimes(1));
  expect(registerExit).toHaveBeenCalledWith({
    placa: "ABC123",
    carril_id: "lane-out-12345678",
  });
  expect(await screen.findByTestId("placa-leida")).toHaveTextContent("ABC123");
  expect(screen.getByTestId("estado-badge")).toHaveTextContent("Cobro pendiente");

  // Cambia a otra ventana y verifica que Alt+2 abre el modal de pago sin mostrar pistas visuales
  fireEvent.click(screen.getByRole("button", { name: /Tarifas vigentes/i }));
  fireEvent.keyDown(window, { key: "2", altKey: true });
  expect(await screen.findByRole("dialog")).toHaveAccessibleName(
    "Pago / Validar código",
  );
});

it("genera código de referencia en el modal de ingreso y valida el pago por referencia", async () => {
  listActiveVehicles.mockResolvedValue([]);
  listOperatorTariffs.mockResolvedValue([]);
  listActiveVehicles.mockResolvedValue([]);
  listCarriles.mockResolvedValue([
    {
      id: "lane-in-12345678",
      sentido: "ENTRADA",
      sede_id: "site-1",
      sede_nombre: "Sede central",
    },
    {
      id: "lane-out-12345678",
      sentido: "SALIDA",
      sede_id: "site-1",
      sede_nombre: "Sede central",
    },
  ]);

  registerSimulatedEntry.mockResolvedValueOnce({
    evento_id: "ev-1",
    placa: "XYZ987",
    carril_id: "lane-in-12345678",
    ocurrido_en: "2026-03-10T10:00:00Z",
    dia_operativo: "2026-03-10",
    franja: "DIURNA",
    cobro_creado: true,
    cobro_id: "cobro-xyz",
    tarifa_id: "tarifa-1",
    valor: "12000.00",
    pase_vigente: false,
    lectura_manual: false,
    confianza_lpr: 0.98,
    codigo_referencia: "REF-A7K9M2P4",
  });

  validatePaymentCode.mockResolvedValueOnce({
    codigo_referencia: "REF-A7K9M2P4",
    cobro_id: "cobro-xyz",
    pago_id: "pago-1",
    pase_id: "pase-1",
    placa: "XYZ987",
    valor_pagado: "12000.00",
    estado_cobro: "PAGADO",
    dia_operativo: "2026-03-10",
    pagado_en: "2026-03-10T11:15:00Z",
    vence_pase_en: "2026-03-11T11:00:00Z",
    salida_habilitada: true,
  });

  renderConSesion();
  await waitFor(() => expect(listCarriles).toHaveBeenCalled());

  expect(
    screen.queryByRole("button", { name: /^Registrar Entrada$/i }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: /Validar Pago \/ Dar Salida/i }),
  ).not.toBeInTheDocument();

  fireEvent.keyDown(window, { key: "1", altKey: true });
  fireEvent.change(screen.getByLabelText("Placa del vehículo"), {
    target: { value: "XYZ987" },
  });
  fireEvent.click(screen.getByRole("button", { name: /Confirmar ingreso/i }));

  expect(await screen.findByTestId("codigo-referencia-actual")).toHaveTextContent(
    "REF-A7K9M2P4",
  );
  expect(screen.getByRole("button", { name: /Copiar/i })).toBeInTheDocument();
  await waitFor(() =>
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
  );

  fireEvent.keyDown(window, { key: "2", altKey: true });
  fireEvent.change(screen.getByTestId("input-codigo-referencia"), {
    target: { value: "ref-a7k9m2p4" },
  });
  fireEvent.click(screen.getByRole("button", { name: /^Validar pago$/i }));

  await waitFor(() =>
    expect(validatePaymentCode).toHaveBeenCalledWith("REF-A7K9M2P4"),
  );
  expect(await screen.findByTestId("detalle-referencia")).toBeInTheDocument();
  expect(screen.getByTestId("monto-calculado")).toHaveTextContent("12.000");
  expect(screen.getByText(/Salida habilitada para XYZ987/i)).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: /Registrar salida ahora/i }),
  ).toBeInTheDocument();
});

it("bloquea ingreso manual de placa ya activa y advierte si faltan tarifas activas", async () => {
  listActiveVehicles.mockResolvedValue([]);
  listCarriles.mockResolvedValue([
    {
      id: "lane-in-12345678",
      sentido: "ENTRADA",
      sede_id: "site-1",
      sede_nombre: "Sede central",
    },
    {
      id: "lane-out-12345678",
      sentido: "SALIDA",
      sede_id: "site-1",
      sede_nombre: "Sede central",
    },
  ]);
  listActiveVehicles.mockResolvedValue([
    {
      placa: "ABC123",
      sede_id: "site-1",
      sede_nombre: "Sede central",
      tipo_vehiculo: "CARRO",
      hora_entrada: "2026-03-10T13:30:00Z",
      cobro_id: "charge-1",
      codigo_referencia: "PAY-7001",
      valor: "12000.00",
      estado_cobro: "PENDIENTE",
      estado_operativo: "PENDIENTE_PAGO",
    },
  ]);
  listOperatorTariffs.mockResolvedValue([]);

  renderConSesion();

  expect(
    await screen.findByText(/No hay tarifas activas configuradas/i),
  ).toBeInTheDocument();

  fireEvent.click(screen.getByTestId("btn-abrir-ingreso"));
  fireEvent.change(screen.getByLabelText("Placa"), {
    target: { value: " abc-123 " },
  });

  expect(
    await screen.findByText(/El vehículo ABC123 ya está dentro del parqueadero/i),
  ).toBeInTheDocument();
  expect(screen.getByText(/PAY-7001/i)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /Confirmar ingreso/i })).toBeDisabled();
});

it("muestra errores claros por código ante referencia usada o inexistente en caja", async () => {
  listActiveVehicles.mockResolvedValue([]);
  listCarriles.mockResolvedValue([
    {
      id: "lane-in-12345678",
      sentido: "ENTRADA",
      sede_id: "site-1",
      sede_nombre: "Sede central",
    },
    {
      id: "lane-out-12345678",
      sentido: "SALIDA",
      sede_id: "site-1",
      sede_nombre: "Sede central",
    },
  ]);
  validatePaymentCode
    .mockRejectedValueOnce(
      new ApiError(
        "El código de referencia REF-3344AAAA ya fue pagado y validado.",
        {
          status: 409,
          code: "HTTP_409",
          codigo: "REFERENCIA_YA_USADA",
          mensaje:
            "El código de referencia REF-3344AAAA ya fue pagado y validado.",
        },
      ),
    )
    .mockRejectedValueOnce(
      new ApiError("No existe ningún cobro asociado al código REF-9999XXXX.", {
        status: 404,
        code: "HTTP_404",
        codigo: "REFERENCIA_NO_ENCONTRADA",
        mensaje: "No existe ningún cobro asociado al código REF-9999XXXX.",
      }),
    );

  renderConSesion();
  await waitFor(() => expect(listCarriles).toHaveBeenCalled());

  fireEvent.click(screen.getByRole("button", { name: /Caja y Pagos/i }));
  fireEvent.change(screen.getByTestId("caja-input-codigo-referencia"), {
    target: { value: "ref-3344aaaa" },
  });
  fireEvent.click(screen.getByRole("button", { name: /^Validar pago$/i }));

  expect(await screen.findByRole("alert")).toHaveTextContent(
    /REF-3344AAAA ya fue pagado y validado/i,
  );

  fireEvent.change(screen.getByTestId("caja-input-codigo-referencia"), {
    target: { value: "REF-9999XXXX" },
  });
  fireEvent.click(screen.getByRole("button", { name: /^Validar pago$/i }));

  expect(await screen.findByRole("alert")).toHaveTextContent(
    /No existe ningún cobro asociado al código REF-9999XXXX/i,
  );
});

it("bloquea el ingreso manual si no se ingresa una placa", async () => {
  listActiveVehicles.mockResolvedValue([]);
  listCarriles.mockResolvedValue([
    {
      id: "lane-in-12345678",
      sentido: "ENTRADA",
      sede_id: "site-1",
      sede_nombre: "Sede central",
    },
    {
      id: "lane-out-12345678",
      sentido: "SALIDA",
      sede_id: "site-1",
      sede_nombre: "Sede central",
    },
  ]);

  renderConSesion();
  await waitFor(() =>
    expect(screen.getByRole("combobox", { name: "Carril de entrada" })).toHaveValue(
      "lane-in-12345678",
    ),
  );

  fireEvent.click(screen.getByTestId("btn-abrir-ingreso"));
  fireEvent.click(screen.getByRole("button", { name: /Confirmar ingreso/i }));

  expect(await screen.findByRole("alert")).toHaveTextContent(
    /Ingresa la placa del vehículo antes de registrar el ingreso/i,
  );
  expect(registerSimulatedEntry).not.toHaveBeenCalled();
});

it("aplica el pase vigente del día también cuando se registra la placa manualmente", async () => {
  listActiveVehicles.mockResolvedValue([]);
  listCarriles.mockResolvedValue([
    {
      id: "lane-in-12345678",
      sentido: "ENTRADA",
      sede_id: "site-1",
      sede_nombre: "Sede central",
    },
    {
      id: "lane-out-12345678",
      sentido: "SALIDA",
      sede_id: "site-1",
      sede_nombre: "Sede central",
    },
  ]);

  registerSimulatedEntry.mockResolvedValueOnce({
    evento_id: "ev-pass-1",
    placa: "PAS123",
    carril_id: "lane-in-12345678",
    ocurrido_en: "2026-03-10T15:00:00Z",
    dia_operativo: "2026-03-10",
    franja: "DIURNA",
    cobro_creado: false,
    cobro_id: "cobro-pas",
    tarifa_id: "tarifa-1",
    valor: "12000.00",
    pase_vigente: true,
    lectura_manual: false,
    confianza_lpr: 0.98,
    codigo_referencia: "PAY-5500",
  });

  renderConSesion();
  await waitFor(() =>
    expect(screen.getByRole("combobox", { name: "Carril de entrada" })).toHaveValue(
      "lane-in-12345678",
    ),
  );

  fireEvent.click(screen.getByTestId("btn-abrir-ingreso"));
  fireEvent.change(screen.getByLabelText("Placa"), {
    target: { value: "pas123" },
  });
  fireEvent.click(screen.getByRole("button", { name: /Confirmar ingreso/i }));

  expect(await screen.findByTestId("estado-badge")).toHaveTextContent(
    "Pagado / Listo para Salir",
  );
  expect(
    screen.getByTestId("toast-success"),
  ).toHaveTextContent(/pas123/i);
});

it("asigna estado LLENO en rojo y cierra barrera ante CUPO_LLENO", async () => {
  listActiveVehicles.mockResolvedValue([]);
  listCarriles.mockResolvedValue([
    {
      id: "lane-in-12345678",
      sentido: "ENTRADA",
      sede_id: "site-1",
      sede_nombre: "Sede central",
    },
    {
      id: "lane-out-12345678",
      sentido: "SALIDA",
      sede_id: "site-1",
      sede_nombre: "Sede central",
    },
  ]);
  registerSimulatedEntry.mockRejectedValueOnce(
    new ApiError("No hay cupos disponibles para CARRO (estado CUPO_LLENO).", {
      status: 409,
      code: "HTTP_409",
      codigo: "CUPO_LLENO",
      mensaje: "No hay cupos disponibles para CARRO (estado CUPO_LLENO).",
    }),
  );

  renderConSesion();
  await waitFor(() =>
    expect(screen.getByRole("combobox", { name: "Carril de entrada" })).toHaveValue(
      "lane-in-12345678",
    ),
  );

  fireEvent.click(screen.getByTestId("btn-abrir-ingreso"));
  fireEvent.change(screen.getByLabelText("Placa"), {
    target: { value: "FUL123" },
  });
  fireEvent.click(screen.getByRole("button", { name: /Confirmar ingreso/i }));

  await waitFor(() =>
    expect(screen.getByTestId("estado-badge")).toHaveTextContent("LLENO"),
  );
  const badge = screen.getByTestId("estado-badge");
  expect(badge).toHaveClass("badge-danger-solid");
  expect(screen.getByText(/✕ BARRERA CERRADA/i)).toBeInTheDocument();
  expect(screen.getByRole("alert")).toHaveTextContent(/No hay cupos disponibles/i);
});

it("abre lectura manual por codigo CONFIANZA_LPR_INSUFICIENTE sin depender del texto ni umbral local", async () => {
  listActiveVehicles.mockResolvedValue([]);
  listCarriles.mockResolvedValue([
    {
      id: "lane-in-12345678",
      sentido: "ENTRADA",
      sede_id: "site-1",
      sede_nombre: "Sede central",
    },
  ]);
  registerEntryByImage.mockRejectedValueOnce(
    new ApiError("Lectura rechazada por el servidor.", {
      status: 422,
      code: "HTTP_422",
      codigo: "CONFIANZA_LPR_INSUFICIENTE",
      mensaje: "Lectura rechazada por el servidor.",
    }),
  );

  renderConSesion();
  await waitFor(() =>
    expect(screen.getByRole("combobox", { name: "Carril de entrada" })).toHaveValue(
      "lane-in-12345678",
    ),
  );

  fireEvent.click(screen.getByTestId("btn-abrir-ingreso"));
  fireEvent.change(screen.getByLabelText("Cargar imagen de placa"), {
    target: {
      files: [new File(["jpeg"], "LOW123_0.82.jpg", { type: "image/jpeg" })],
    },
  });

  expect(
    await screen.findByRole("dialog", { name: "Lectura manual" }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: /Confirmar placa manual/i }),
  ).toBeInTheDocument();
  expect(screen.getByLabelText("Placa corregida")).toHaveValue("LOW123");
  expect(screen.getByTestId("estado-badge")).toHaveTextContent(
    "Lectura con baja confianza",
  );
});

it("muestra mensajes claros ante PLACA_YA_DENTRO y PLACA_NO_ESTA_DENTRO", async () => {
  listActiveVehicles.mockResolvedValue([]);
  listCarriles.mockResolvedValue([
    {
      id: "lane-in-12345678",
      sentido: "ENTRADA",
      sede_id: "site-1",
      sede_nombre: "Sede central",
    },
    {
      id: "lane-out-12345678",
      sentido: "SALIDA",
      sede_id: "site-1",
      sede_nombre: "Sede central",
    },
  ]);
  registerSimulatedEntry.mockRejectedValueOnce(
    new ApiError("La placa DUP123 ya se encuentra dentro de la sede.", {
      status: 409,
      code: "HTTP_409",
      codigo: "PLACA_YA_DENTRO",
      mensaje: "La placa DUP123 ya se encuentra dentro de la sede.",
    }),
  );
  registerExit.mockRejectedValueOnce(
    new ApiError("La placa OUT123 no registra ingreso activo dentro de la sede.", {
      status: 409,
      code: "HTTP_409",
      codigo: "PLACA_NO_ESTA_DENTRO",
      mensaje: "La placa OUT123 no registra ingreso activo dentro de la sede.",
    }),
  );

  renderConSesion();
  await waitFor(() =>
    expect(screen.getByRole("combobox", { name: "Carril de entrada" })).toHaveValue(
      "lane-in-12345678",
    ),
  );

  fireEvent.click(screen.getByTestId("btn-abrir-ingreso"));
  fireEvent.change(screen.getByLabelText("Placa"), {
    target: { value: "DUP123" },
  });
  fireEvent.click(screen.getByRole("button", { name: /Confirmar ingreso/i }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "La placa DUP123 ya se encuentra dentro de la sede.",
  );
  fireEvent.click(screen.getByRole("button", { name: /Cerrar ventana/i }));

  fireEvent.click(screen.getByTestId("btn-abrir-salida"));
  fireEvent.change(screen.getByLabelText("Placa de salida"), {
    target: { value: "OUT123" },
  });
  fireEvent.click(screen.getByRole("button", { name: /Confirmar salida/i }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "La placa OUT123 no registra ingreso activo dentro de la sede.",
  );
});

it("cierra el modal de ingreso tras ingreso exitoso manual o por imagen ENTRADA y lo mantiene abierto si es SALIDA", async () => {
  listActiveVehicles.mockResolvedValue([]);
  listCarriles.mockResolvedValue([
    {
      id: "lane-in-12345678",
      sentido: "ENTRADA",
      sede_id: "site-1",
      sede_nombre: "Sede central",
    },
    {
      id: "lane-out-12345678",
      sentido: "SALIDA",
      sede_id: "site-1",
      sede_nombre: "Sede central",
    },
  ]);
  registerSimulatedEntry.mockResolvedValueOnce({
    evento_id: "ev-close-1",
    placa: "MAN123",
    carril_id: "lane-in-12345678",
    ocurrido_en: "2026-03-10T10:00:00Z",
    dia_operativo: "2026-03-10",
    franja: "DIURNA",
    cobro_creado: true,
    cobro_id: "cobro-man",
    tarifa_id: "tarifa-1",
    valor: "12000.00",
    pase_vigente: false,
    lectura_manual: false,
    confianza_lpr: 0.98,
    codigo_referencia: "REF-MAN123",
  });
  registerEntryByImage.mockResolvedValueOnce({
    placa: "SAL123",
    tipo_vehiculo: "CARRO",
    confianza_lpr: 0.95,
    valor: "12000.00",
    cobro_id: "cobro-sal",
    codigo_referencia: "REF-SAL123",
    tipo_movimiento: "SALIDA",
    barrera_abre: false,
    motivo: "F-05: Salida rechazada.",
    ocurrido_en: "2026-03-10T11:00:00Z",
  });

  renderConSesion();
  await waitFor(() =>
    expect(screen.getByRole("combobox", { name: "Carril de entrada" })).toHaveValue(
      "lane-in-12345678",
    ),
  );

  fireEvent.click(screen.getByTestId("btn-abrir-ingreso"));
  fireEvent.change(screen.getByLabelText("Placa"), {
    target: { value: "MAN123" },
  });
  fireEvent.click(screen.getByRole("button", { name: /Confirmar ingreso/i }));

  await waitFor(() =>
    expect(screen.queryByRole("dialog", { name: "Registrar ingreso" })).not.toBeInTheDocument(),
  );

  fireEvent.click(screen.getByTestId("btn-abrir-ingreso"));
  fireEvent.change(screen.getByLabelText("Cargar imagen de placa"), {
    target: {
      files: [new File(["jpeg"], "SAL123_0.95.jpg", { type: "image/jpeg" })],
    },
  });

  await waitFor(() => expect(registerEntryByImage).toHaveBeenCalledTimes(1));
  expect(
    screen.getByRole("dialog", { name: "Registrar ingreso" }),
  ).toBeInTheDocument();
});

it("cierra el modal de salida por imagen cuando la barrera abre", async () => {
  listActiveVehicles.mockResolvedValue([]);
  listCarriles.mockResolvedValue([
    {
      id: "lane-in-12345678",
      sentido: "ENTRADA",
      sede_id: "site-1",
      sede_nombre: "Sede central",
    },
    {
      id: "lane-out-12345678",
      sentido: "SALIDA",
      sede_id: "site-1",
      sede_nombre: "Sede central",
    },
  ]);
  registerExitByImage.mockResolvedValueOnce({
    placa: "PAG123",
    carril_id: "lane-out-12345678",
    tipo_vehiculo: "CARRO",
    barrera_abre: true,
    motivo: "Salida autorizada mediante un pase vigente.",
    registrado_en: "2026-03-10T14:00:00Z",
    cobro_id: "charge-pag",
    valor: "12000.00",
    codigo_referencia: "PAY-1111",
    confianza_lpr: 0.96,
    foto_url: "uploads/pag123.jpg",
    tipo_movimiento: "SALIDA",
  });

  renderConSesion();
  await waitFor(() =>
    expect(screen.getByRole("combobox", { name: "Carril de salida" })).toHaveValue(
      "lane-out-12345678",
    ),
  );

  fireEvent.click(screen.getByTestId("btn-abrir-salida"));
  const image = new File(["jpeg"], "PAG123_0.96.jpg", { type: "image/jpeg" });
  fireEvent.change(screen.getByLabelText("Cargar imagen de salida"), {
    target: { files: [image] },
  });

  await waitFor(() => expect(registerExitByImage).toHaveBeenCalledTimes(1));
  const formData = registerExitByImage.mock.calls[0][0];
  expect(formData.get("imagen")).toBe(image);
  expect(formData.get("carril_id")).toBe("lane-out-12345678");
  await waitFor(() =>
    expect(screen.queryByRole("dialog", { name: "Validar salida" })).not.toBeInTheDocument(),
  );
  expect(screen.getByTestId("placa-leida")).toHaveTextContent("PAG123");
  expect(screen.getByTestId("estado-badge")).toHaveTextContent("Barrera abierta");
});

it("mantiene abierto el modal de salida mostrando el valor a pagar cuando la barrera no abre", async () => {
  listActiveVehicles.mockResolvedValue([]);
  listCarriles.mockResolvedValue([
    {
      id: "lane-in-12345678",
      sentido: "ENTRADA",
      sede_id: "site-1",
      sede_nombre: "Sede central",
    },
    {
      id: "lane-out-12345678",
      sentido: "SALIDA",
      sede_id: "site-1",
      sede_nombre: "Sede central",
    },
  ]);
  registerExitByImage.mockResolvedValueOnce({
    placa: "PEN123",
    carril_id: "lane-out-12345678",
    tipo_vehiculo: "CARRO",
    barrera_abre: false,
    motivo: "F-05: Salida rechazada. El vehículo posee una deuda pendiente.",
    registrado_en: "2026-03-10T14:00:00Z",
    cobro_id: "charge-pen",
    valor: "12000.00",
    codigo_referencia: "PAY-2222",
    confianza_lpr: 0.94,
    foto_url: null,
    tipo_movimiento: "SALIDA",
  });

  renderConSesion();
  await waitFor(() =>
    expect(screen.getByRole("combobox", { name: "Carril de salida" })).toHaveValue(
      "lane-out-12345678",
    ),
  );

  fireEvent.click(screen.getByTestId("btn-abrir-salida"));
  const image = new File(["jpeg"], "PEN123_0.94.jpg", { type: "image/jpeg" });
  fireEvent.change(screen.getByLabelText("Cargar imagen de salida"), {
    target: { files: [image] },
  });

  expect(await screen.findByTestId("salida-valor-pagar")).toHaveTextContent(
    /Valor a pagar:.*12\.000/i,
  );
  expect(
    screen.getByRole("dialog", { name: "Validar salida" }),
  ).toBeInTheDocument();
});

function buildOccupancyResponse({ carroOcupados = 12, carroLibres = 8 } = {}) {
  return {
    sede_id: "site-1",
    sede_nombre: "Sede central",
    carro: {
      tipo_vehiculo: "CARRO",
      capacidad: 20,
      ocupados: carroOcupados,
      libres: carroLibres,
      estado: "DISPONIBLE",
    },
    moto: {
      tipo_vehiculo: "MOTO",
      capacidad: 10,
      ocupados: 4,
      libres: 6,
      estado: "DISPONIBLE",
    },
  };
}

it("actualiza la ocupación de la sede tras un ingreso manual exitoso", async () => {
  getSiteOccupancy
    .mockResolvedValueOnce(buildOccupancyResponse({ carroOcupados: 12, carroLibres: 8 }))
    .mockResolvedValueOnce(buildOccupancyResponse({ carroOcupados: 13, carroLibres: 7 }));
  listActiveVehicles.mockResolvedValue([]);
  listCarriles.mockResolvedValue([
    {
      id: "lane-in-12345678",
      sentido: "ENTRADA",
      sede_id: "site-1",
      sede_nombre: "Sede central",
    },
    {
      id: "lane-out-12345678",
      sentido: "SALIDA",
      sede_id: "site-1",
      sede_nombre: "Sede central",
    },
  ]);
  registerSimulatedEntry.mockResolvedValueOnce({
    evento_id: "ev-ocp-1",
    placa: "CAR001",
    carril_id: "lane-in-12345678",
    ocurrido_en: "2026-03-10T10:00:00Z",
    dia_operativo: "2026-03-10",
    franja: "DIURNA",
    cobro_creado: true,
    cobro_id: "cobro-ocp-1",
    tarifa_id: "tarifa-1",
    valor: "12000.00",
    pase_vigente: false,
    lectura_manual: false,
    confianza_lpr: 0.98,
    codigo_referencia: "REF-OCP001",
    tipo_vehiculo: "CARRO",
  });

  renderConSesion();
  await waitFor(() => expect(getSiteOccupancy).toHaveBeenCalledTimes(1));
  expect(await screen.findByTestId("ocupacion-carro-libres")).toHaveTextContent(
    "8 / 20 libres",
  );

  fireEvent.click(screen.getByTestId("btn-abrir-ingreso"));
  fireEvent.change(screen.getByLabelText("Placa"), {
    target: { value: "CAR001" },
  });
  fireEvent.click(screen.getByRole("button", { name: /Confirmar ingreso/i }));

  await waitFor(() => expect(registerSimulatedEntry).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(getSiteOccupancy).toHaveBeenCalledTimes(2));
  await waitFor(() =>
    expect(screen.getByTestId("ocupacion-carro-libres")).toHaveTextContent(
      "7 / 20 libres",
    ),
  );
  expect(screen.getByText("13 ocupados · 7 disponibles")).toBeInTheDocument();
});

it("actualiza la ocupación de la sede tras un ingreso por imagen exitoso", async () => {
  getSiteOccupancy
    .mockResolvedValueOnce(buildOccupancyResponse({ carroOcupados: 12, carroLibres: 8 }))
    .mockResolvedValueOnce(buildOccupancyResponse({ carroOcupados: 13, carroLibres: 7 }));
  listActiveVehicles.mockResolvedValue([]);
  listCarriles.mockResolvedValue([
    {
      id: "lane-in-12345678",
      sentido: "ENTRADA",
      sede_id: "site-1",
      sede_nombre: "Sede central",
    },
    {
      id: "lane-out-12345678",
      sentido: "SALIDA",
      sede_id: "site-1",
      sede_nombre: "Sede central",
    },
  ]);
  registerEntryByImage.mockResolvedValueOnce({
    placa: "CAR002",
    tipo_vehiculo: "CARRO",
    confianza_lpr: 0.95,
    cobro_creado: true,
    valor: "12000.00",
    cobro_id: "cobro-ocp-2",
    codigo_referencia: "REF-OCP002",
    franja: "DIURNA",
    tipo_movimiento: "ENTRADA",
    barrera_abre: true,
    ocurrido_en: "2026-03-10T10:05:00Z",
  });

  renderConSesion();
  await waitFor(() => expect(getSiteOccupancy).toHaveBeenCalledTimes(1));
  expect(await screen.findByTestId("ocupacion-carro-libres")).toHaveTextContent(
    "8 / 20 libres",
  );

  fireEvent.click(screen.getByTestId("btn-abrir-ingreso"));
  fireEvent.change(screen.getByLabelText("Cargar imagen de placa"), {
    target: {
      files: [new File(["png"], "CAR002_0.95.png", { type: "image/png" })],
    },
  });

  await waitFor(() => expect(registerEntryByImage).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(getSiteOccupancy).toHaveBeenCalledTimes(2));
  await waitFor(() =>
    expect(screen.getByTestId("ocupacion-carro-libres")).toHaveTextContent(
      "7 / 20 libres",
    ),
  );
  expect(screen.getByText("13 ocupados · 7 disponibles")).toBeInTheDocument();
});

it("actualiza la ocupación de la sede tras una salida manual exitosa", async () => {
  getSiteOccupancy
    .mockResolvedValueOnce(buildOccupancyResponse({ carroOcupados: 12, carroLibres: 8 }))
    .mockResolvedValueOnce(buildOccupancyResponse({ carroOcupados: 11, carroLibres: 9 }));
  listActiveVehicles.mockResolvedValue([]);
  listCarriles.mockResolvedValue([
    {
      id: "lane-in-12345678",
      sentido: "ENTRADA",
      sede_id: "site-1",
      sede_nombre: "Sede central",
    },
    {
      id: "lane-out-12345678",
      sentido: "SALIDA",
      sede_id: "site-1",
      sede_nombre: "Sede central",
    },
  ]);
  registerExit.mockResolvedValueOnce({
    placa: "CAR001",
    carril_id: "lane-out-12345678",
    tipo_vehiculo: "CARRO",
    barrera_abre: true,
    motivo: "Salida autorizada mediante un pase vigente.",
    registrado_en: "2026-03-10T12:00:00Z",
    cobro_id: "cobro-ocp-1",
    valor: "12000.00",
    codigo_referencia: "REF-OCP001",
  });

  renderConSesion();
  await waitFor(() => expect(getSiteOccupancy).toHaveBeenCalledTimes(1));
  expect(await screen.findByTestId("ocupacion-carro-libres")).toHaveTextContent(
    "8 / 20 libres",
  );

  fireEvent.click(screen.getByTestId("btn-abrir-salida"));
  fireEvent.change(screen.getByLabelText("Placa de salida"), {
    target: { value: "CAR001" },
  });
  fireEvent.click(screen.getByRole("button", { name: /Confirmar salida/i }));

  await waitFor(() => expect(registerExit).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(getSiteOccupancy).toHaveBeenCalledTimes(2));
  await waitFor(() =>
    expect(screen.getByTestId("ocupacion-carro-libres")).toHaveTextContent(
      "9 / 20 libres",
    ),
  );
  expect(screen.getByText("11 ocupados · 9 disponibles")).toBeInTheDocument();
});

it("muestra ABIERTO en el carril de entrada con cupo libre sin depender del carril de salida", async () => {
  getSiteOccupancy.mockResolvedValueOnce(
    buildOccupancyResponse({ carroOcupados: 12, carroLibres: 8 }),
  );
  listActiveVehicles.mockResolvedValue([]);
  listCarriles.mockResolvedValue([
    {
      id: "lane-in-12345678",
      sentido: "ENTRADA",
      sede_id: "site-1",
      sede_nombre: "Sede central",
    },
  ]);

  renderConSesion();

  const tarjetaEntrada = await screen.findByTestId("tarjeta-carril-entrada");
  const tarjetaSalida = screen.getByTestId("tarjeta-carril-salida");

  await waitFor(() =>
    expect(within(tarjetaEntrada).getByTestId("carril-entrada-estado")).toHaveTextContent(
      "ABIERTO",
    ),
  );
  expect(within(tarjetaSalida).getByTestId("carril-salida-estado")).toHaveTextContent(
    "Sin carril",
  );
  expect(tarjetaSalida).toHaveTextContent("Sin carril seleccionado");
});

it("muestra LLENO en el carril de entrada cuando CARRO y MOTO están llenos mientras salida sigue ABIERTO", async () => {
  getSiteOccupancy.mockResolvedValueOnce({
    sede_id: "site-1",
    sede_nombre: "Sede central",
    carro: {
      tipo_vehiculo: "CARRO",
      capacidad: 20,
      ocupados: 20,
      libres: 0,
      estado: "LLENO",
    },
    moto: {
      tipo_vehiculo: "MOTO",
      capacidad: 10,
      ocupados: 10,
      libres: 0,
      estado: "LLENO",
    },
  });
  listActiveVehicles.mockResolvedValue([]);
  listCarriles.mockResolvedValue([
    {
      id: "lane-in-12345678",
      sentido: "ENTRADA",
      sede_id: "site-1",
      sede_nombre: "Sede central",
    },
    {
      id: "lane-out-12345678",
      sentido: "SALIDA",
      sede_id: "site-1",
      sede_nombre: "Sede central",
    },
  ]);

  renderConSesion();

  const tarjetaEntrada = await screen.findByTestId("tarjeta-carril-entrada");
  const tarjetaSalida = screen.getByTestId("tarjeta-carril-salida");

  await waitFor(() =>
    expect(within(tarjetaEntrada).getByTestId("carril-entrada-estado")).toHaveTextContent(
      "LLENO",
    ),
  );
  expect(within(tarjetaSalida).getByTestId("carril-salida-estado")).toHaveTextContent(
    "ABIERTO",
  );
});

it("muestra en cada carril solo su propia última operación de forma independiente", async () => {
  listActiveVehicles.mockResolvedValue([]);
  listCarriles.mockResolvedValue([
    {
      id: "lane-in-12345678",
      sentido: "ENTRADA",
      sede_id: "site-1",
      sede_nombre: "Sede central",
    },
    {
      id: "lane-out-12345678",
      sentido: "SALIDA",
      sede_id: "site-1",
      sede_nombre: "Sede central",
    },
  ]);
  registerSimulatedEntry
    .mockResolvedValueOnce({
      evento_id: "ev-in-1",
      placa: "ENT111",
      carril_id: "lane-in-12345678",
      ocurrido_en: "2026-03-10T10:00:00Z",
      dia_operativo: "2026-03-10",
      franja: "DIURNA",
      cobro_creado: true,
      cobro_id: "cobro-1",
      tarifa_id: "tarifa-1",
      valor: "12000.00",
      pase_vigente: false,
      lectura_manual: false,
      confianza_lpr: 0.98,
      codigo_referencia: "REF-ENT111",
      tipo_vehiculo: "CARRO",
    })
    .mockResolvedValueOnce({
      evento_id: "ev-in-2",
      placa: "ENT333",
      carril_id: "lane-in-12345678",
      ocurrido_en: "2026-03-10T10:15:00Z",
      dia_operativo: "2026-03-10",
      franja: "DIURNA",
      cobro_creado: true,
      cobro_id: "cobro-3",
      tarifa_id: "tarifa-1",
      valor: "12000.00",
      pase_vigente: false,
      lectura_manual: false,
      confianza_lpr: 0.98,
      codigo_referencia: "REF-ENT333",
      tipo_vehiculo: "CARRO",
    });
  registerExit.mockResolvedValueOnce({
    placa: "SAL222",
    carril_id: "lane-out-12345678",
    tipo_vehiculo: "CARRO",
    barrera_abre: true,
    motivo: "Salida autorizada mediante un pase vigente.",
    registrado_en: "2026-03-10T10:10:00Z",
    cobro_id: "cobro-2",
    valor: "12000.00",
    codigo_referencia: "REF-SAL222",
  });

  renderConSesion();

  const tarjetaEntrada = await screen.findByTestId("tarjeta-carril-entrada");
  const tarjetaSalida = screen.getByTestId("tarjeta-carril-salida");
  await waitFor(() =>
    expect(within(tarjetaEntrada).getByRole("combobox")).toHaveValue("lane-in-12345678"),
  );

  // 1. Entrada ENT111 -> solo actualiza carril de entrada
  fireEvent.click(within(tarjetaEntrada).getByTestId("btn-abrir-ingreso"));
  fireEvent.change(screen.getByLabelText("Placa"), {
    target: { value: "ENT111" },
  });
  fireEvent.click(screen.getByRole("button", { name: /Confirmar ingreso/i }));

  const ultimaEntrada = within(tarjetaEntrada).getByTestId("carril-entrada-ultima-operacion");
  const ultimaSalida = within(tarjetaSalida).getByTestId("carril-salida-ultima-operacion");

  await waitFor(() => expect(ultimaEntrada).toHaveTextContent("ENT111"));
  expect(ultimaSalida).not.toHaveTextContent("ENT111");

  // 2. Salida SAL222 -> actualiza solo salida; entrada mantiene ENT111
  fireEvent.click(within(tarjetaSalida).getByTestId("btn-abrir-salida"));
  fireEvent.change(screen.getByLabelText("Placa de salida"), {
    target: { value: "SAL222" },
  });
  fireEvent.click(screen.getByRole("button", { name: /Confirmar salida/i }));

  await waitFor(() => expect(ultimaSalida).toHaveTextContent("SAL222"));
  expect(ultimaEntrada).toHaveTextContent("ENT111");
  expect(ultimaEntrada).not.toHaveTextContent("SAL222");

  // 3. Nueva entrada ENT333 -> actualiza entrada; salida mantiene SAL222
  fireEvent.click(within(tarjetaEntrada).getByTestId("btn-abrir-ingreso"));
  fireEvent.change(screen.getByLabelText("Placa"), {
    target: { value: "ENT333" },
  });
  fireEvent.click(screen.getByRole("button", { name: /Confirmar ingreso/i }));

  await waitFor(() => expect(ultimaEntrada).toHaveTextContent("ENT333"));
  expect(ultimaSalida).toHaveTextContent("SAL222");
  expect(ultimaSalida).not.toHaveTextContent("ENT333");
});

it("muestra Sin carril seleccionado en cada tarjeta cuando no hay carril elegido", async () => {
  listActiveVehicles.mockResolvedValue([]);
  listCarriles.mockResolvedValue([]);

  renderConSesion();

  const tarjetaEntrada = await screen.findByTestId("tarjeta-carril-entrada");
  const tarjetaSalida = screen.getByTestId("tarjeta-carril-salida");

  await waitFor(() => expect(listCarriles).toHaveBeenCalledTimes(2));
  expect(tarjetaEntrada).toHaveTextContent("Sin carril seleccionado");
  expect(tarjetaSalida).toHaveTextContent("Sin carril seleccionado");
});

it("abre Validar salida con el campo de placa vacío aunque el último ingreso tuviera placa", async () => {
  listActiveVehicles.mockResolvedValue([]);
  listCarriles.mockResolvedValue([
    {
      id: "lane-in-12345678",
      sentido: "ENTRADA",
      sede_id: "site-1",
      sede_nombre: "Sede central",
    },
    {
      id: "lane-out-12345678",
      sentido: "SALIDA",
      sede_id: "site-1",
      sede_nombre: "Sede central",
    },
  ]);
  registerSimulatedEntry.mockResolvedValueOnce({
    evento_id: "ev-sal-1",
    placa: "CAR001",
    carril_id: "lane-in-12345678",
    ocurrido_en: "2026-03-10T10:00:00Z",
    dia_operativo: "2026-03-10",
    franja: "DIURNA",
    cobro_creado: true,
    cobro_id: "cobro-1",
    tarifa_id: "tarifa-1",
    valor: "12000.00",
    pase_vigente: false,
    lectura_manual: false,
    confianza_lpr: 0.98,
    codigo_referencia: "REF-CAR001",
    tipo_vehiculo: "CARRO",
  });

  renderConSesion();
  await waitFor(() =>
    expect(screen.getByRole("combobox", { name: "Carril de entrada" })).toHaveValue(
      "lane-in-12345678",
    ),
  );

  fireEvent.click(screen.getByTestId("btn-abrir-ingreso"));
  fireEvent.change(screen.getByLabelText("Placa"), {
    target: { value: "CAR001" },
  });
  fireEvent.click(screen.getByRole("button", { name: /Confirmar ingreso/i }));
  await waitFor(() =>
    expect(screen.queryByRole("dialog", { name: "Registrar ingreso" })).not.toBeInTheDocument(),
  );

  fireEvent.click(screen.getByTestId("btn-abrir-salida"));
  expect(screen.getByLabelText("Placa de salida")).toHaveValue("");
});

it("envía imagen de salida sin placa_simulada cuando no se escribió placa tras un ingreso previo", async () => {
  listActiveVehicles.mockResolvedValue([]);
  listCarriles.mockResolvedValue([
    {
      id: "lane-in-12345678",
      sentido: "ENTRADA",
      sede_id: "site-1",
      sede_nombre: "Sede central",
    },
    {
      id: "lane-out-12345678",
      sentido: "SALIDA",
      sede_id: "site-1",
      sede_nombre: "Sede central",
    },
  ]);
  registerSimulatedEntry.mockResolvedValueOnce({
    evento_id: "ev-sal-2",
    placa: "CAR001",
    carril_id: "lane-in-12345678",
    ocurrido_en: "2026-03-10T10:00:00Z",
    dia_operativo: "2026-03-10",
    franja: "DIURNA",
    cobro_creado: true,
    cobro_id: "cobro-1",
    tarifa_id: "tarifa-1",
    valor: "12000.00",
    pase_vigente: false,
    lectura_manual: false,
    confianza_lpr: 0.98,
    codigo_referencia: "REF-CAR001",
    tipo_vehiculo: "CARRO",
  });
  registerExitByImage.mockResolvedValueOnce({
    placa: "CAR002",
    carril_id: "lane-out-12345678",
    tipo_vehiculo: "CARRO",
    barrera_abre: true,
    motivo: "Salida autorizada mediante un pase vigente.",
    registrado_en: "2026-03-10T11:00:00Z",
    cobro_id: "cobro-2",
    valor: "12000.00",
    codigo_referencia: "REF-CAR002",
    confianza_lpr: 0.95,
    foto_url: "uploads/car002.jpg",
    tipo_movimiento: "SALIDA",
  });

  renderConSesion();
  await waitFor(() =>
    expect(screen.getByRole("combobox", { name: "Carril de entrada" })).toHaveValue(
      "lane-in-12345678",
    ),
  );

  fireEvent.click(screen.getByTestId("btn-abrir-ingreso"));
  fireEvent.change(screen.getByLabelText("Placa"), {
    target: { value: "CAR001" },
  });
  fireEvent.click(screen.getByRole("button", { name: /Confirmar ingreso/i }));
  await waitFor(() =>
    expect(screen.queryByRole("dialog", { name: "Registrar ingreso" })).not.toBeInTheDocument(),
  );

  fireEvent.click(screen.getByTestId("btn-abrir-salida"));
  const image = new File(["png"], "CAR002_0.95.png", { type: "image/png" });
  fireEvent.change(screen.getByLabelText("Cargar imagen de salida"), {
    target: { files: [image] },
  });

  await waitFor(() => expect(registerExitByImage).toHaveBeenCalledTimes(1));
  const formData = registerExitByImage.mock.calls[0][0];
  expect(formData.get("imagen")).toBe(image);
  expect(formData.has("placa_simulada")).toBe(false);
  expect(formData.has("confianza_simulada")).toBe(false);
});

it("envía placa_simulada al subir imagen de salida si el operador escribió una placa", async () => {
  listActiveVehicles.mockResolvedValue([]);
  listCarriles.mockResolvedValue([
    {
      id: "lane-in-12345678",
      sentido: "ENTRADA",
      sede_id: "site-1",
      sede_nombre: "Sede central",
    },
    {
      id: "lane-out-12345678",
      sentido: "SALIDA",
      sede_id: "site-1",
      sede_nombre: "Sede central",
    },
  ]);
  registerExitByImage.mockResolvedValueOnce({
    placa: "XYZ789",
    carril_id: "lane-out-12345678",
    tipo_vehiculo: "CARRO",
    barrera_abre: true,
    motivo: "Salida autorizada mediante un pase vigente.",
    registrado_en: "2026-03-10T11:00:00Z",
    cobro_id: "cobro-3",
    valor: "12000.00",
    codigo_referencia: "REF-XYZ789",
    confianza_lpr: 0.98,
    foto_url: "uploads/xyz789.jpg",
    tipo_movimiento: "SALIDA",
  });

  renderConSesion();
  await waitFor(() =>
    expect(screen.getByRole("combobox", { name: "Carril de salida" })).toHaveValue(
      "lane-out-12345678",
    ),
  );

  fireEvent.click(screen.getByTestId("btn-abrir-salida"));
  fireEvent.change(screen.getByLabelText("Placa de salida"), {
    target: { value: "xyz-789" },
  });
  const image = new File(["png"], "CAR002_0.95.png", { type: "image/png" });
  fireEvent.change(screen.getByLabelText("Cargar imagen de salida"), {
    target: { files: [image] },
  });

  await waitFor(() => expect(registerExitByImage).toHaveBeenCalledTimes(1));
  const formData = registerExitByImage.mock.calls[0][0];
  expect(formData.get("placa_simulada")).toBe("XYZ789");
});

it("exige ingresar placa en salida manual sin usar la placa del último ingreso", async () => {
  listActiveVehicles.mockResolvedValue([]);
  listCarriles.mockResolvedValue([
    {
      id: "lane-in-12345678",
      sentido: "ENTRADA",
      sede_id: "site-1",
      sede_nombre: "Sede central",
    },
    {
      id: "lane-out-12345678",
      sentido: "SALIDA",
      sede_id: "site-1",
      sede_nombre: "Sede central",
    },
  ]);
  registerSimulatedEntry.mockResolvedValueOnce({
    evento_id: "ev-sal-4",
    placa: "CAR001",
    carril_id: "lane-in-12345678",
    ocurrido_en: "2026-03-10T10:00:00Z",
    dia_operativo: "2026-03-10",
    franja: "DIURNA",
    cobro_creado: true,
    cobro_id: "cobro-1",
    tarifa_id: "tarifa-1",
    valor: "12000.00",
    pase_vigente: false,
    lectura_manual: false,
    confianza_lpr: 0.98,
    codigo_referencia: "REF-CAR001",
    tipo_vehiculo: "CARRO",
  });

  renderConSesion();
  await waitFor(() =>
    expect(screen.getByRole("combobox", { name: "Carril de entrada" })).toHaveValue(
      "lane-in-12345678",
    ),
  );

  fireEvent.click(screen.getByTestId("btn-abrir-ingreso"));
  fireEvent.change(screen.getByLabelText("Placa"), {
    target: { value: "CAR001" },
  });
  fireEvent.click(screen.getByRole("button", { name: /Confirmar ingreso/i }));
  await waitFor(() =>
    expect(screen.queryByRole("dialog", { name: "Registrar ingreso" })).not.toBeInTheDocument(),
  );

  fireEvent.click(screen.getByTestId("btn-abrir-salida"));
  fireEvent.click(screen.getByRole("button", { name: /Confirmar salida/i }));

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Ingresa la placa del vehículo para validar la salida.",
  );
  expect(registerExit).not.toHaveBeenCalled();
});

async function renderCarrilesConOcupacion({
  carroLibres,
  carroCapacidad = 20,
  motoLibres,
  motoCapacidad = 10,
}) {
  getSiteOccupancy.mockResolvedValueOnce({
    sede_id: "site-1",
    sede_nombre: "Sede central",
    carro: {
      tipo_vehiculo: "CARRO",
      capacidad: carroCapacidad,
      ocupados: carroCapacidad - carroLibres,
      libres: carroLibres,
      estado: carroLibres === 0 ? "LLENO" : "DISPONIBLE",
    },
    moto: {
      tipo_vehiculo: "MOTO",
      capacidad: motoCapacidad,
      ocupados: motoCapacidad - motoLibres,
      libres: motoLibres,
      estado: motoLibres === 0 ? "LLENO" : "DISPONIBLE",
    },
  });
  listActiveVehicles.mockResolvedValue([]);
  listCarriles.mockResolvedValue([
    {
      id: "lane-in-12345678",
      sentido: "ENTRADA",
      sede_id: "site-1",
      sede_nombre: "Sede central",
    },
    {
      id: "lane-out-12345678",
      sentido: "SALIDA",
      sede_id: "site-1",
      sede_nombre: "Sede central",
    },
  ]);

  renderConSesion();
  await waitFor(() => expect(getSiteOccupancy).toHaveBeenCalledTimes(1));

  return {
    tarjetaEntrada: await screen.findByTestId("tarjeta-carril-entrada"),
    tarjetaSalida: screen.getByTestId("tarjeta-carril-salida"),
  };
}

it("mantiene entrada ABIERTO si carros está LLENO pero motos tiene cupo libre y salida sigue ABIERTO", async () => {
  const { tarjetaEntrada, tarjetaSalida } = await renderCarrilesConOcupacion({
    carroLibres: 0,
    motoLibres: 6,
  });

  await waitFor(() =>
    expect(within(tarjetaEntrada).getByTestId("carril-entrada-cupo-carro")).toHaveTextContent(
      /Carros.*LLENO.*0 libres/i,
    ),
  );
  expect(within(tarjetaEntrada).getByTestId("carril-entrada-estado")).toHaveTextContent(
    "ABIERTO",
  );
  expect(within(tarjetaEntrada).getByTestId("carril-entrada-cupo-moto")).toHaveTextContent(
    /Motos.*DISPONIBLE.*6 libres/i,
  );
  expect(within(tarjetaSalida).getByTestId("carril-salida-estado")).toHaveTextContent(
    "ABIERTO",
  );
});

it("mantiene entrada ABIERTO si motos está LLENO pero carros tiene cupo libre y salida sigue ABIERTO", async () => {
  const { tarjetaEntrada, tarjetaSalida } = await renderCarrilesConOcupacion({
    carroLibres: 5,
    motoLibres: 0,
  });

  await waitFor(() =>
    expect(within(tarjetaEntrada).getByTestId("carril-entrada-cupo-moto")).toHaveTextContent(
      /Motos.*LLENO.*0 libres/i,
    ),
  );
  expect(within(tarjetaEntrada).getByTestId("carril-entrada-estado")).toHaveTextContent(
    "ABIERTO",
  );
  expect(within(tarjetaEntrada).getByTestId("carril-entrada-cupo-carro")).toHaveTextContent(
    /Carros.*DISPONIBLE.*5 libres/i,
  );
  expect(within(tarjetaSalida).getByTestId("carril-salida-estado")).toHaveTextContent(
    "ABIERTO",
  );
});

it("muestra entrada LLENO solo cuando carros y motos están LLENO y salida sigue ABIERTO", async () => {
  const { tarjetaEntrada, tarjetaSalida } = await renderCarrilesConOcupacion({
    carroLibres: 0,
    motoLibres: 0,
  });

  await waitFor(() =>
    expect(within(tarjetaEntrada).getByTestId("carril-entrada-estado")).toHaveTextContent(
      "LLENO",
    ),
  );
  expect(within(tarjetaEntrada).getByTestId("carril-entrada-cupo-carro")).toHaveTextContent(
    /Carros.*LLENO.*0 libres/i,
  );
  expect(within(tarjetaEntrada).getByTestId("carril-entrada-cupo-moto")).toHaveTextContent(
    /Motos.*LLENO.*0 libres/i,
  );
  expect(within(tarjetaSalida).getByTestId("carril-salida-estado")).toHaveTextContent(
    "ABIERTO",
  );
});

it("muestra entrada ABIERTO con cifras por tipo cuando ambos tienen cupo libre y salida sigue ABIERTO", async () => {
  const { tarjetaEntrada, tarjetaSalida } = await renderCarrilesConOcupacion({
    carroLibres: 8,
    motoLibres: 6,
  });

  await waitFor(() =>
    expect(within(tarjetaEntrada).getByTestId("carril-entrada-cupo-carro")).toHaveTextContent(
      /Carros.*DISPONIBLE.*8 libres/i,
    ),
  );
  expect(within(tarjetaEntrada).getByTestId("carril-entrada-estado")).toHaveTextContent(
    "ABIERTO",
  );
  expect(within(tarjetaEntrada).getByTestId("carril-entrada-cupo-moto")).toHaveTextContent(
    /Motos.*DISPONIBLE.*6 libres/i,
  );
  expect(within(tarjetaSalida).getByTestId("carril-salida-estado")).toHaveTextContent(
    "ABIERTO",
  );
});

it("al elegir Pagar con pasarela crea intención y luego confirma para el cobro seleccionado", async () => {
  listActiveVehicles.mockResolvedValue([
    {
      placa: "PAS123",
      sede_id: "site-1",
      sede_nombre: "Sede central",
      tipo_vehiculo: "CARRO",
      hora_entrada: "2026-03-10T10:00:00Z",
      cobro_id: "cobro-pas-1",
      codigo_referencia: "REF-PAS001",
      valor: "12000.00",
      estado_cobro: "PENDIENTE",
      estado_operativo: "PENDIENTE_PAGO",
    },
  ]);
  listCarriles.mockResolvedValue([
    {
      id: "lane-in-12345678",
      sentido: "ENTRADA",
      sede_id: "site-1",
      sede_nombre: "Sede central",
    },
    {
      id: "lane-out-12345678",
      sentido: "SALIDA",
      sede_id: "site-1",
      sede_nombre: "Sede central",
    },
  ]);
  createGatewayIntent.mockResolvedValueOnce({
    intento_id: "int-1",
    cobro_id: "cobro-pas-1",
    referencia_pasarela: "PAS-AABB112233",
    medio: "PSE",
    valor: "12000.00",
    estado: "PENDIENTE",
    creado_en: "2026-03-10T11:00:00Z",
  });
  confirmGatewayPayment.mockResolvedValueOnce({
    intento_id: "int-1",
    referencia_pasarela: "PAS-AABB112233",
    estado_intento: "CONFIRMADO",
    aprobado: true,
    cobro_id: "cobro-pas-1",
    estado_cobro: "PAGADO",
    pago_id: "pago-pas-1",
    pase_id: "pase-pas-1",
    medio: "PSE",
    valor_pagado: "12000.00",
    codigo_referencia: "REF-PAS001",
    placa: "PAS123",
    dia_operativo: "2026-03-10",
    pagado_en: "2026-03-10T11:00:05Z",
    vence_pase_en: "2026-03-11T11:00:00Z",
    salida_habilitada: true,
    repetido: false,
    motivo: "Pago aprobado por la pasarela simulada.",
  });

  renderConSesion();
  await waitFor(() => expect(listCarriles).toHaveBeenCalled());

  fireEvent.click(screen.getByRole("button", { name: /Vehículos activos/i }));
  fireEvent.click(await screen.findByRole("button", { name: /Validar pago/i }));

  fireEvent.change(screen.getByLabelText("Medio de pago pasarela"), {
    target: { value: "PSE" },
  });
  fireEvent.click(screen.getByRole("button", { name: /Pagar con pasarela/i }));

  await waitFor(() => expect(createGatewayIntent).toHaveBeenCalledTimes(1));
  expect(createGatewayIntent).toHaveBeenCalledWith({
    cobro_id: "cobro-pas-1",
    medio: "PSE",
  });
  await waitFor(() => expect(confirmGatewayPayment).toHaveBeenCalledTimes(1));
  expect(confirmGatewayPayment).toHaveBeenCalledWith({
    referencia_pasarela: "PAS-AABB112233",
  });
});

it("muestra Pagado / Listo para Salir y la referencia tras confirmar pago con pasarela", async () => {
  listActiveVehicles.mockResolvedValue([
    {
      placa: "PAS456",
      sede_id: "site-1",
      sede_nombre: "Sede central",
      tipo_vehiculo: "CARRO",
      hora_entrada: "2026-03-10T10:00:00Z",
      cobro_id: "cobro-pas-2",
      codigo_referencia: "REF-PAS002",
      valor: "12000.00",
      estado_cobro: "PENDIENTE",
      estado_operativo: "PENDIENTE_PAGO",
    },
  ]);
  listCarriles.mockResolvedValue([
    {
      id: "lane-in-12345678",
      sentido: "ENTRADA",
      sede_id: "site-1",
      sede_nombre: "Sede central",
    },
    {
      id: "lane-out-12345678",
      sentido: "SALIDA",
      sede_id: "site-1",
      sede_nombre: "Sede central",
    },
  ]);
  createGatewayIntent.mockResolvedValueOnce({
    intento_id: "int-2",
    cobro_id: "cobro-pas-2",
    referencia_pasarela: "PAS-CCDD445566",
    medio: "NEQUI",
    valor: "12000.00",
    estado: "PENDIENTE",
    creado_en: "2026-03-10T11:00:00Z",
  });
  confirmGatewayPayment.mockResolvedValueOnce({
    intento_id: "int-2",
    referencia_pasarela: "PAS-CCDD445566",
    estado_intento: "CONFIRMADO",
    aprobado: true,
    cobro_id: "cobro-pas-2",
    estado_cobro: "PAGADO",
    pago_id: "pago-pas-2",
    pase_id: "pase-pas-2",
    medio: "NEQUI",
    valor_pagado: "12000.00",
    codigo_referencia: "REF-PAS002",
    placa: "PAS456",
    dia_operativo: "2026-03-10",
    pagado_en: "2026-03-10T11:00:05Z",
    vence_pase_en: "2026-03-11T11:00:00Z",
    salida_habilitada: true,
    repetido: false,
    motivo: "Pago aprobado por la pasarela simulada.",
  });

  renderConSesion();
  await waitFor(() => expect(listCarriles).toHaveBeenCalled());

  fireEvent.click(screen.getByRole("button", { name: /Vehículos activos/i }));
  fireEvent.click(await screen.findByRole("button", { name: /Validar pago/i }));

  fireEvent.change(screen.getByLabelText("Medio de pago pasarela"), {
    target: { value: "NEQUI" },
  });
  fireEvent.click(screen.getByRole("button", { name: /Pagar con pasarela/i }));

  expect(await screen.findByTestId("estado-badge")).toHaveTextContent(
    "Pagado / Listo para Salir",
  );
  expect(screen.getByTestId("caja-referencia-pasarela")).toHaveTextContent(
    "PAS-CCDD445566",
  );
  expect(screen.getByText(/REF-PAS002/)).toBeInTheDocument();
});
