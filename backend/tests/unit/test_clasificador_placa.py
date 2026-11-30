# backend/tests/unit/test_clasificador_placa.py
import pytest

from app.modules.accesos.domain.placa import ClasificadorPlaca, PlacaInvalidaError


def test_clasificar_carro():
    assert ClasificadorPlaca.clasificar("ABC123") == "CARRO"

def test_clasificar_moto():
    assert ClasificadorPlaca.clasificar("ABC12D") == "MOTO"

def test_normalizar_y_clasificar_carro():
    assert ClasificadorPlaca.clasificar("abc 123") == "CARRO"
    assert ClasificadorPlaca.clasificar("abc-123") == "CARRO"

@pytest.mark.parametrize("placa_invalida", [
    "AB1234",   # Faltan letras
    "ABCD12",   # Sobran letras
    "",         # Vacía
    "   ",      # Solo espacios
])
def test_clasificar_placa_invalida_lanza_error(placa_invalida):
    with pytest.raises(PlacaInvalidaError) as exc_info:
        ClasificadorPlaca.clasificar(placa_invalida)
    mensaje = str(exc_info.value).lower()
    assert "inválido" in mensaje or "vacía" in mensaje



def test_normalizar_quita_espacios_multiples_y_guiones():
    assert ClasificadorPlaca.normalizar("abc 123") == "ABC123"
    assert ClasificadorPlaca.normalizar("ABC-123") == "ABC123"
    assert ClasificadorPlaca.normalizar("  abc  -  12d ") == "ABC12D"


def test_esquemas_accesos_normalizan_placa_y_permiten_ocurrido_en_opcional():
    from uuid import uuid4

    from app.modules.accesos.api.v1.router import (
        EntradaRequest,
        EntradaSimuladaRequest,
        SalidaRequest,
    )

    carril_id = uuid4()
    entrada = EntradaRequest(evento_id=uuid4(), placa="abc 123", carril_id=carril_id)
    assert entrada.placa == "ABC123"
    assert entrada.ocurrido_en is None

    simulada = EntradaSimuladaRequest(carril_id=carril_id, placa="ABC-123")
    assert simulada.placa == "ABC123"

    salida = SalidaRequest(placa="abc-12d", carril_id=carril_id)
    assert salida.placa == "ABC12D"
