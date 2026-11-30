import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { getSiteOccupancy } from "../../api/capacityService.js";
import LaneControlView from "./LaneControlView.jsx";

vi.mock("../../api/capacityService.js", () => ({
  getSiteOccupancy: vi.fn(),
}));

const carrilesEntrada = [
  {
    id: "lane-in-1",
    sede_id: "site-1",
    sede_nombre: "Sede Principal",
  },
];

function renderView(overrides = {}) {
  return render(
    <LaneControlView
      carrilEntradaId="lane-in-1"
      carrilesEntrada={carrilesEntrada}
      carrilSalidaId=""
      carrilesSalida={[]}
      onCopyCode={vi.fn()}
      onOpenIngreso={vi.fn()}
      onOpenManual={vi.fn()}
      onOpenPago={vi.fn()}
      onOpenSalida={vi.fn()}
      onSelectCarrilEntrada={vi.fn()}
      onSelectCarrilSalida={vi.fn()}
      panel={{ estado: "ESPERANDO", motivoBarrera: "En espera." }}
      sinTarifasActivas={false}
      ultimoTicket={null}
      {...overrides}
    />,
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it("muestra cupos libres y capacidad para carro y moto en la sede del carril", async () => {
  getSiteOccupancy.mockResolvedValue({
    sede_id: "site-1",
    sede_nombre: "Sede Principal",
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
  });

  renderView();

  await waitFor(() => expect(getSiteOccupancy).toHaveBeenCalledWith("site-1"));
  expect(await screen.findByTestId("ocupacion-carro-libres")).toHaveTextContent(
    "8 / 20 libres",
  );
  expect(screen.getByTestId("ocupacion-moto-libres")).toHaveTextContent(
    "6 / 10 libres",
  );
});

it("muestra el estado LLENO y una alerta cuando no quedan cupos", async () => {
  getSiteOccupancy.mockResolvedValue({
    sede_id: "site-1",
    sede_nombre: "Sede Principal",
    carro: {
      tipo_vehiculo: "CARRO",
      capacidad: 1,
      ocupados: 1,
      libres: 0,
      estado: "LLENO",
    },
    moto: {
      tipo_vehiculo: "MOTO",
      capacidad: 10,
      ocupados: 0,
      libres: 10,
      estado: "DISPONIBLE",
    },
  });

  renderView();

  expect(await screen.findByTestId("ocupacion-carro-estado")).toHaveTextContent(
    "LLENO",
  );
  expect(screen.getByRole("status")).toHaveTextContent(
    "CARRO sin cupos disponibles en Sede Principal.",
  );
});

it("muestra el error de ocupación como estado y permite abrir el ingreso manual", async () => {
  const onOpenIngreso = vi.fn();
  getSiteOccupancy.mockRejectedValue(
    new Error("No fue posible conectarse con el servidor."),
  );

  renderView({ onOpenIngreso });

  expect(await screen.findByRole("status")).toHaveTextContent(
    "No fue posible conectarse con el servidor.",
  );
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Registrar ingreso" }));
  expect(onOpenIngreso).toHaveBeenCalledTimes(1);
});
