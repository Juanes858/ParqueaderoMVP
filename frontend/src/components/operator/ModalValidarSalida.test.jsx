import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import ModalValidarSalida from "./ModalValidarSalida.jsx";

afterEach(() => {
  cleanup();
});

const carrilesSalida = [
  { id: "lane-out-12345678", sede_nombre: "Sede central", sentido: "SALIDA" },
];

it("no envía placaSimulada al subir imagen si el operador no editó el campo aunque exista initialPlate", async () => {
  const onSelectImagenSalida = vi.fn().mockResolvedValue({ barrera_abre: true });
  const onClose = vi.fn();

  render(
    <ModalValidarSalida
      cargando={false}
      carrilesSalida={carrilesSalida}
      carrilSalidaId="lane-out-12345678"
      initialPlate="CAR001"
      isOpen
      onClose={onClose}
      onSelectCarrilSalida={vi.fn()}
      onSelectImagenSalida={onSelectImagenSalida}
      onSubmitSalida={vi.fn()}
    />,
  );

  const image = new File(["png"], "CAR002_0.95.png", { type: "image/png" });
  fireEvent.change(screen.getByLabelText("Cargar imagen de salida"), {
    target: { files: [image] },
  });

  await waitFor(() => expect(onSelectImagenSalida).toHaveBeenCalledTimes(1));
  expect(onSelectImagenSalida.mock.calls[0][1]).toEqual({});
  expect(onClose).toHaveBeenCalledTimes(1);
});

it("envía placaSimulada cuando el operador escribe una placa y luego sube una imagen", async () => {
  const onSelectImagenSalida = vi.fn().mockResolvedValue({ barrera_abre: true });

  render(
    <ModalValidarSalida
      cargando={false}
      carrilesSalida={carrilesSalida}
      carrilSalidaId="lane-out-12345678"
      initialPlate=""
      isOpen
      onClose={vi.fn()}
      onSelectCarrilSalida={vi.fn()}
      onSelectImagenSalida={onSelectImagenSalida}
      onSubmitSalida={vi.fn()}
    />,
  );

  fireEvent.change(screen.getByLabelText("Placa de salida"), {
    target: { value: "abc-999" },
  });
  const image = new File(["png"], "CAR002_0.95.png", { type: "image/png" });
  fireEvent.change(screen.getByLabelText("Cargar imagen de salida"), {
    target: { files: [image] },
  });

  await waitFor(() => expect(onSelectImagenSalida).toHaveBeenCalledTimes(1));
  expect(onSelectImagenSalida.mock.calls[0][1]).toEqual({
    placaSimulada: "ABC999",
  });
});
