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
} from "../api/accessService.js";
import { listCarriles } from "../api/carrilService.js";
import {
  confirmPaymentReference,
  validatePaymentReference,
} from "../api/paymentService.js";
import { listOperatorTariffs } from "../api/tariffService.js";
import { PanelOperador } from "./PanelOperador.jsx";

vi.mock("../api/accessService.js", () => ({
  registerEntryByImage: vi.fn(),
  listActiveVehicles: vi.fn().mockResolvedValue([]),
}));
vi.mock("../api/carrilService.js", () => ({
  listCarriles: vi.fn(),
}));
vi.mock("../api/paymentService.js", () => ({
  validatePaymentReference: vi.fn(),
  confirmPaymentReference: vi.fn(),
}));
vi.mock("../api/tariffService.js", () => ({
  listOperatorTariffs: vi.fn().mockResolvedValue([]),
}));

const carriles = [
  {
    id: "carril-entrada",
    sede_id: "sede-1",
    sede_nombre: "Sede Principal",
    sentido: "ENTRADA",
  },
  {
    id: "carril-salida",
    sede_id: "sede-1",
    sede_nombre: "Sede Principal",
    sentido: "SALIDA",
  },
];

function jsonResponse(data, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => data,
  };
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
    />,
  );

  expect(screen.getByLabelText(/Validación manual/i)).toBeInTheDocument();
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
  render(<PanelOperador accessToken="operator-token" />);

  await waitFor(() => expect(listCarriles).toHaveBeenCalledWith("operator-token"));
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
    confianza_lpr: 0.92,
    cobro_creado: true,
    valor: "12000.00",
    cobro_id: "charge-1",
    codigo_referencia: "PAY-4411",
    franja: "DIURNA",
    tipo_movimiento: "ENTRADA",
  });
  render(<PanelOperador accessToken="operator-token" />);
  await waitFor(() =>
    expect(screen.getByRole("combobox", { name: "Carril de entrada" })).toHaveValue(
      "lane-in-12345678",
    ),
  );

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
  expect(screen.getByTestId("codigo-referencia-actual")).toHaveTextContent(
    "PAY-4411",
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
  registerEntryByImage.mockRejectedValue({
    status: 422,
    detail: "CONFIANZA_LPR_INSUFICIENTE: validar manualmente",
    message: "La confianza de la lectura es baja.",
  });
  render(<PanelOperador accessToken="operator-token" />);
  await waitFor(() =>
    expect(screen.getByRole("combobox", { name: "Carril de entrada" })).toHaveValue(
      "lane-in-12345678",
    ),
  );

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
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url) => {
      if (url === "/carriles/") return jsonResponse(carriles);
      if (url === "/pagos/pendientes") return jsonResponse([]);
      return jsonResponse({ detail: "Error interno del servidor" }, 500);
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
  render(<PanelOperador accessToken="operator-token" />);
  await waitFor(() =>
    expect(screen.getByRole("combobox", { name: "Carril de entrada" })).toHaveValue(
      "lane-in-12345678",
    ),
  );
  fireEvent.change(screen.getByRole("combobox", { name: "Carril de entrada" }), {
    target: { value: "lane-in-12345678" },
  });
  fireEvent.change(screen.getByLabelText("Placa"), {
    target: { value: "ERR999" },
  });
  fireEvent.click(screen.getByRole("button", { name: /Registrar ingreso/i }));

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Error interno del servidor",
  );
  expect(screen.getByText(/Panel del carril/i)).toBeInTheDocument();
});

it("detecta salida cuando se vuelve a subir la imagen de una placa ya registrada", async () => {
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
    .mockResolvedValueOnce({
      placa: "ABC123",
      confianza_lpr: 0.92,
      cobro_creado: false,
      valor: "12000.00",
      cobro_id: "charge-1",
      codigo_referencia: "PAY-7001",
      tipo_movimiento: "SALIDA",
      barrera_abre: false,
      motivo: "F-05: Salida rechazada. El vehículo posee una deuda pendiente.",
    });

  render(<PanelOperador accessToken="operator-token" />);
  await waitFor(() =>
    expect(screen.getByRole("combobox", { name: "Carril de entrada" })).toHaveValue(
      "lane-in-12345678",
    ),
  );

  const image = new File(["jpeg"], "ABC123_0.92.jpg", { type: "image/jpeg" });
  fireEvent.change(screen.getByLabelText("Cargar imagen de placa"), {
    target: { files: [image] },
  });
  expect(await screen.findByText(/Entrada registrada/i)).toBeInTheDocument();

  fireEvent.change(screen.getByLabelText("Cargar imagen de placa"), {
    target: { files: [image] },
  });

  expect(await screen.findByText(/Salida detectada/i)).toBeInTheDocument();
  expect(screen.getByText(/✕ BARRERA CERRADA/i)).toBeInTheDocument();
  expect(screen.getByTestId("estado-badge")).toHaveTextContent("Cobro pendiente");
  expect(screen.getByRole("button", { name: /Validar código/i })).toBeInTheDocument();
});

it("elimina botones redundantes y pago en efectivo, y permite atajos Alt+1/2/3 ocultos", async () => {
  const fetchMock = vi.fn().mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => ({
      placa: "ABC123",
      carril_id: "lane-out-12345678",
      barrera_abre: false,
      motivo: "F-05: Salida rechazada. El vehículo posee una deuda pendiente.",
      registrado_en: "2026-03-10T14:00:00Z",
      cobro_id: "charge-99",
      valor: "12000.00",
      codigo_referencia: "PAY-9901",
    }),
  });
  vi.stubGlobal("fetch", fetchMock);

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

  render(<PanelOperador accessToken="operator-token" />);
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

  fireEvent.change(screen.getByLabelText("Placa"), {
    target: { value: "  abc-123  " },
  });
  fireEvent.click(screen.getByRole("button", { name: /Validar salida/i }));

  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  expect(fetchMock.mock.calls[0][0]).toBe("/accesos/salida");
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
    placa: "ABC123",
    carril_id: "lane-out-12345678",
  });
  expect(await screen.findByTestId("placa-leida")).toHaveTextContent("ABC123");
  expect(screen.getByTestId("estado-badge")).toHaveTextContent("Cobro pendiente");

  // Cambia a otra ventana y verifica que Alt+2 abre el modal de pago sin mostrar pistas visuales
  fireEvent.click(screen.getByRole("button", { name: /Tarifas vigentes/i }));
  fireEvent.keyDown(window, { key: "2", altKey: true });
  expect(await screen.findByRole("dialog")).toHaveAccessibleName(
    "Validación de pago y salida",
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

  const fetchMock = vi.fn().mockResolvedValue({
    ok: true,
    status: 201,
    json: async () => ({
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
      codigo_referencia: "PAY-8492",
    }),
  });
  vi.stubGlobal("fetch", fetchMock);

  validatePaymentReference.mockResolvedValue({
    codigo_referencia: "PAY-8492",
    cobro_id: "cobro-xyz",
    placa: "XYZ987",
    sede_id: "site-1",
    sede_nombre: "Sede central",
    tipo_vehiculo: "CARRO",
    tarifa_nombre: "Carro Diurna",
    tarifa_valor: "12000.00",
    tiempo_gracia_min: 10,
    hora_entrada: "2026-03-10T10:00:00Z",
    tiempo_transcurrido_min: 75,
    tiempo_formateado: "1h 15m",
    monto_a_cobrar: "24000.00",
    estado_referencia: "PENDIENTE",
    vehiculo_en_parqueadero: true,
    puede_confirmar: true,
    puede_salir: false,
  });

  confirmPaymentReference.mockResolvedValue({
    codigo_referencia: "PAY-8492",
    cobro_id: "cobro-xyz",
    placa: "XYZ987",
    estado_referencia: "PAGADA",
    monto_pagado: "24000.00",
    pase_id: "pase-1",
    pagado_en: "2026-03-10T11:15:00Z",
    vence_pase_en: "2026-03-11T06:00:00Z",
    salida_habilitada: true,
  });

  render(<PanelOperador accessToken="operator-token" />);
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

  expect(await screen.findByTestId("codigo-referencia-generado")).toHaveTextContent(
    "PAY-8492",
  );
  fireEvent.click(screen.getByRole("button", { name: /Cerrar ventana/i }));

  fireEvent.keyDown(window, { key: "2", altKey: true });
  fireEvent.change(screen.getByTestId("input-codigo-referencia"), {
    target: { value: "PAY-8492" },
  });
  fireEvent.click(screen.getByRole("button", { name: /^Validar Pago$/i }));

  expect(await screen.findByTestId("detalle-referencia")).toBeInTheDocument();
  expect(screen.getByTestId("monto-calculado")).toHaveTextContent("24.000");

  const modal = screen.getByRole("dialog");
  fireEvent.click(within(modal).getByRole("button", { name: /Confirmar Pago/i }));
  await waitFor(() =>
    expect(confirmPaymentReference).toHaveBeenCalledWith("PAY-8492"),
  );
  expect(await screen.findByText(/Salida habilitada para XYZ987/i)).toBeInTheDocument();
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

  render(<PanelOperador accessToken="operator-token" />);

  expect(
    await screen.findByText(/No hay tarifas activas configuradas/i),
  ).toBeInTheDocument();

  fireEvent.change(screen.getByLabelText("Placa"), {
    target: { value: " abc-123 " },
  });

  expect(
    await screen.findByText(/El vehículo ABC123 ya está dentro del parqueadero/i),
  ).toBeInTheDocument();
  expect(screen.getByText(/PAY-7001/i)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /Registrar ingreso/i })).toBeDisabled();
});

it("muestra fecha de validación cuando un código de referencia ya fue pagado", async () => {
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
  validatePaymentReference.mockResolvedValue({
    codigo_referencia: "PAY-3344",
    cobro_id: "cobro-3344",
    placa: "LMN456",
    sede_id: "site-1",
    sede_nombre: "Sede central",
    tipo_vehiculo: "CARRO",
    tarifa_nombre: "Carro Diurna",
    tarifa_valor: "10000.00",
    tiempo_gracia_min: 10,
    hora_entrada: "2026-03-10T09:00:00Z",
    tiempo_transcurrido_min: 60,
    tiempo_formateado: "1h 00m",
    monto_a_cobrar: "10000.00",
    estado_referencia: "PAGADA",
    vehiculo_en_parqueadero: true,
    puede_confirmar: false,
    puede_salir: true,
    pagado_en: "2026-03-10T10:15:00Z",
  });

  render(<PanelOperador accessToken="operator-token" />);
  await waitFor(() => expect(listCarriles).toHaveBeenCalled());

  fireEvent.keyDown(window, { key: "2", altKey: true });
  fireEvent.change(screen.getByTestId("input-codigo-referencia"), {
    target: { value: "pay-3344" },
  });
  fireEvent.click(screen.getByRole("button", { name: /^Validar Pago$/i }));

  expect(await screen.findByTestId("detalle-referencia")).toBeInTheDocument();
  expect(screen.getByText(/validada el/i)).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: /Confirmar Pago/i }),
  ).not.toBeInTheDocument();
});

it("bloquea el ingreso manual si no se ingresa una placa", async () => {
  const fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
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

  render(<PanelOperador accessToken="operator-token" />);
  await waitFor(() =>
    expect(screen.getByRole("combobox", { name: "Carril de entrada" })).toHaveValue(
      "lane-in-12345678",
    ),
  );

  fireEvent.click(screen.getByRole("button", { name: /Registrar ingreso/i }));

  expect(await screen.findByRole("alert")).toHaveTextContent(
    /Ingresa la placa del vehículo antes de registrar el ingreso/i,
  );
  expect(fetchMock).not.toHaveBeenCalled();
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

  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({
      ok: true,
      status: 201,
      json: async () => ({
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
      }),
    }),
  );

  render(<PanelOperador accessToken="operator-token" />);
  await waitFor(() =>
    expect(screen.getByRole("combobox", { name: "Carril de entrada" })).toHaveValue(
      "lane-in-12345678",
    ),
  );

  fireEvent.change(screen.getByLabelText("Placa"), {
    target: { value: "pas123" },
  });
  fireEvent.click(screen.getByRole("button", { name: /Registrar ingreso/i }));

  expect(await screen.findByTestId("estado-badge")).toHaveTextContent(
    "Pagado / Listo para Salir",
  );
  expect(
    screen.getByText(/pase vigente del día \(ya pagado previamente\)/i),
  ).toBeInTheDocument();
});
