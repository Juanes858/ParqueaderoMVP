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
            "LLENO",
            f"No hay cupos disponibles para {tipo_vehiculo} (estado LLENO).",
        )
        self.tipo_vehiculo = tipo_vehiculo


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


class VehiculoYaActivoError(IngresoRechazadoError):
    def __init__(
        self,
        placa: str,
        hora_entrada: str | None = None,
        codigo_referencia: str | None = None,
    ) -> None:
        detalles = [f"El vehículo {placa} ya se encuentra dentro del parqueadero"]
        extra: list[str] = []
        if hora_entrada:
            extra.append(f"entrada: {hora_entrada}")
        if codigo_referencia:
            extra.append(f"referencia: {codigo_referencia}")
        if extra:
            detalles.append(f"({', '.join(extra)})")
        mensaje = (
            " ".join(detalles)
            + ". Valide el código de referencia y registre la salida "
            "antes de reingresar."
        )
        super().__init__("VEHICULO_YA_ACTIVO", mensaje)
        self.placa = placa
        self.hora_entrada = hora_entrada
        self.codigo_referencia = codigo_referencia