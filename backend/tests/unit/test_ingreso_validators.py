import pytest

from app.modules.accesos.domain.exceptions import (
    ConfianzaLPRInsuficienteError,
    CupoLlenoError,
    PlacaYaDentroError,
    SinCuposConfiguradosError,
)
from app.modules.accesos.domain.validaciones_ingreso import (
    CadenaValidacionIngreso,
    ContextoValidacionIngreso,
    ValidadorAntiPassback,
    ValidadorConfianza,
    ValidadorCupo,
    ValidadorPaseVigente,
)


def _contexto(
    confianza_lpr: float = 0.9,
    umbral_confianza: float = 0.8,
    lectura_manual: bool = False,
    pase_vigente: bool = False,
    tipo_vehiculo: str = "CARRO",
    ocupacion_actual: int = 0,
    cupo_maximo: int = 1,
    placa_ya_dentro: bool = False,
    placa: str = "ABC123",
) -> ContextoValidacionIngreso:
    return ContextoValidacionIngreso(
        confianza_lpr=confianza_lpr,
        umbral_confianza=umbral_confianza,
        lectura_manual=lectura_manual,
        pase_vigente=pase_vigente,
        tipo_vehiculo=tipo_vehiculo,
        ocupacion_actual=ocupacion_actual,
        cupo_maximo=cupo_maximo,
        placa_ya_dentro=placa_ya_dentro,
        placa=placa,
    )


class _ValidadorDePrueba:
    def __init__(
        self,
        nombre: str,
        ejecuciones: list[str],
        error: Exception | None = None,
    ) -> None:
        self._nombre = nombre
        self._ejecuciones = ejecuciones
        self._error = error

    def validar(self, contexto: ContextoValidacionIngreso) -> None:
        self._ejecuciones.append(self._nombre)
        if self._error is not None:
            raise self._error


def test_chain_runs_validators_in_order() -> None:
    ejecuciones: list[str] = []
    cadena = CadenaValidacionIngreso(
        (
            _ValidadorDePrueba("confianza", ejecuciones),
            _ValidadorDePrueba("cupo", ejecuciones),
            _ValidadorDePrueba("pase", ejecuciones),
        )
    )

    cadena.validar(_contexto())

    assert ejecuciones == ["confianza", "cupo", "pase"]


def test_chain_stops_at_first_rejection() -> None:
    ejecuciones: list[str] = []
    rechazo = ConfianzaLPRInsuficienteError()
    cadena = CadenaValidacionIngreso(
        (
            _ValidadorDePrueba("confianza", ejecuciones, rechazo),
            _ValidadorDePrueba("cupo", ejecuciones),
        )
    )

    with pytest.raises(ConfianzaLPRInsuficienteError):
        cadena.validar(_contexto())

    assert ejecuciones == ["confianza"]


def test_removing_a_validator_keeps_remaining_validators_independent() -> None:
    ejecuciones: list[str] = []
    cadena = CadenaValidacionIngreso(
        (
            _ValidadorDePrueba("confianza", ejecuciones),
            _ValidadorDePrueba("pase", ejecuciones),
        )
    )

    cadena.validar(_contexto())

    assert ejecuciones == ["confianza", "pase"]


def test_minimal_capacity_and_pass_validators_do_not_reject() -> None:
    contexto = _contexto(pase_vigente=True)

    ValidadorCupo().validar(contexto)
    ValidadorPaseVigente().validar(contexto)


def test_confidence_validator_rejects_low_confidence_unless_manual() -> None:
    validador = ValidadorConfianza()

    with pytest.raises(ConfianzaLPRInsuficienteError):
        validador.validar(_contexto(confianza_lpr=0.79))

    validador.validar(_contexto(confianza_lpr=0.0, lectura_manual=True))

def test_cupo_validator_rejects_when_full() -> None:
    validador = ValidadorCupo()
    with pytest.raises(CupoLlenoError) as full_err:
        validador.validar(
            _contexto(
                tipo_vehiculo="CARRO",
                ocupacion_actual=2,
                cupo_maximo=2,
            )
        )
    assert full_err.value.codigo == "CUPO_LLENO"

    with pytest.raises(SinCuposConfiguradosError) as zero_err:
        validador.validar(
            _contexto(
                tipo_vehiculo="CARRO",
                ocupacion_actual=0,
                cupo_maximo=0,
            )
        )
    assert zero_err.value.codigo == "SIN_CUPOS_CONFIGURADOS"


def test_anti_passback_validator_rejects_plate_already_inside() -> None:
    validador = ValidadorAntiPassback()
    validador.validar(_contexto(placa_ya_dentro=False, placa="ABC123"))

    with pytest.raises(PlacaYaDentroError) as err:
        validador.validar(_contexto(placa_ya_dentro=True, placa="ABC123"))
    assert err.value.codigo == "PLACA_YA_DENTRO"


def test_default_chain_order_checks_confidence_then_anti_passback_then_cupo() -> None:
    cadena = CadenaValidacionIngreso(
        (
            ValidadorConfianza(),
            ValidadorAntiPassback(),
            ValidadorCupo(),
            ValidadorPaseVigente(),
        )
    )

    with pytest.raises(ConfianzaLPRInsuficienteError):
        cadena.validar(
            _contexto(
                confianza_lpr=0.5,
                placa_ya_dentro=True,
                ocupacion_actual=1,
                cupo_maximo=1,
            )
        )

    with pytest.raises(PlacaYaDentroError):
        cadena.validar(
            _contexto(
                confianza_lpr=0.95,
                placa_ya_dentro=True,
                ocupacion_actual=1,
                cupo_maximo=1,
            )
        )

    with pytest.raises(CupoLlenoError):
        cadena.validar(
            _contexto(
                confianza_lpr=0.95,
                placa_ya_dentro=False,
                ocupacion_actual=1,
                cupo_maximo=1,
            )
        )
