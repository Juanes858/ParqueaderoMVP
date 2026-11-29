class IngresoRechazadoError(Exception):
    def __init__(self, codigo: str, mensaje: str) -> None:
        self.codigo = codigo
        self.mensaje = mensaje
        super().__init__(f"{codigo}: {mensaje}")


class ConfianzaLPRInsuficienteError(IngresoRechazadoError):
    def __init__(self) -> None:
        super().__init__(
            "CONFIANZA_LPR_INSUFICIENTE",
            "La confianza de la lectura LPR no alcanza el umbral requerido.",
        )


class CarrilNoEncontradoError(IngresoRechazadoError):
    def __init__(self) -> None:
        super().__init__(
            "CARRIL_NO_ENCONTRADO",
            "El carril especificado no existe.",
        )


class CarrilNoEsEntradaError(IngresoRechazadoError):
    def __init__(self) -> None:
        super().__init__(
            "CARRIL_NO_ES_ENTRADA",
            "El carril seleccionado no corresponde a un punto de entrada.",
        )


class SedeNoEncontradaError(IngresoRechazadoError):
    def __init__(self) -> None:
        super().__init__(
            "SEDE_NO_ENCONTRADA",
            "La sede asociada al carril no existe.",
        )


class EventoAccesoDuplicadoError(IngresoRechazadoError):
    def __init__(self) -> None:
        super().__init__(
            "EVENTO_DUPLICADO",
            "El evento de acceso ya fue registrado.",
        )

class CupoLlenoError(IngresoRechazadoError):
    def __init__(self, tipo_vehiculo: str) -> None:
        super().__init__(
            "CUPO_LLENO",
            f"No hay cupos disponibles para {tipo_vehiculo} (estado CUPO_LLENO).",
        )
        self.tipo_vehiculo = tipo_vehiculo


class SinCuposConfiguradosError(IngresoRechazadoError):
    def __init__(self, tipo_vehiculo: str) -> None:
        super().__init__(
            "SIN_CUPOS_CONFIGURADOS",
            f"No hay cupos configurados para {tipo_vehiculo} en la sede.",
        )
        self.tipo_vehiculo = tipo_vehiculo


class PlacaYaDentroError(IngresoRechazadoError):
    def __init__(self, placa: str) -> None:
        super().__init__(
            "PLACA_YA_DENTRO",
            f"La placa {placa} ya se encuentra dentro de la sede.",
        )
        self.placa = placa


class PlacaNoEstaDentroError(IngresoRechazadoError):
    def __init__(self, placa: str) -> None:
        super().__init__(
            "PLACA_NO_ESTA_DENTRO",
            f"La placa {placa} no registra ingreso activo dentro de la sede.",
        )
        self.placa = placa


class NombreImagenInvalidoError(IngresoRechazadoError):
    def __init__(self) -> None:
        super().__init__(
            "NOMBRE_IMAGEN_INVALIDO",
            "El nombre debe tener el formato PLACA_CONFIANZA.ext.",
        )


class ArchivoImagenInvalidoError(IngresoRechazadoError):
    def __init__(self) -> None:
        super().__init__(
            "ARCHIVO_NO_ES_IMAGEN",
            "El archivo no contiene una imagen compatible.",
        )


class ImagenDemasiadoGrandeError(IngresoRechazadoError):
    def __init__(self, maximo: int) -> None:
        super().__init__(
            "IMAGEN_DEMASIADO_GRANDE",
            f"La imagen supera el tamaño máximo permitido de {maximo} bytes.",
        )