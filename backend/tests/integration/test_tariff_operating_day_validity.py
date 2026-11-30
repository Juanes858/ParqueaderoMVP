from datetime import date, datetime, time
from decimal import Decimal
from uuid import uuid4
from zoneinfo import ZoneInfo

import pytest
from sqlalchemy.orm import Session

from app.core.clock import FixedClock
from app.modules.accesos.application.entry import RegistrarEntradaUseCase
from app.modules.accesos.infrastructure.models import Carril, Sede
from app.modules.auth.infrastructure.seed import seed_development_data
from app.modules.cobros.domain.motor_cobro import TarifaNoConfiguradaError
from app.modules.tarifas.application.services import (
    dia_operativo_de_sede,
    estado_vigencia_tarifa,
    listar_tarifas,
)
from app.modules.tarifas.infrastructure.models import Tarifa

BOGOTA_TZ = ZoneInfo("America/Bogota")


def _new_sede_with_entry_lane(db_session: Session, nombre: str) -> tuple[Sede, Carril]:
    sede = Sede(
        nombre=f"{nombre}-{uuid4()}",
        zona_horaria="America/Bogota",
        inicio_dia_operativo=time(6, 0),
        cupos_carro=50,
        cupos_moto=50,
    )
    db_session.add(sede)
    db_session.flush()
    carril = Carril(sede_id=sede.id, sentido="ENTRADA")
    db_session.add(carril)
    db_session.flush()
    return sede, carril


def _add_tarifa(
    db_session: Session,
    sede: Sede,
    *,
    tipo_vehiculo: str,
    franja: str,
    valor: Decimal,
    vigente_desde: date,
    vigente_hasta: date | None = None,
    activa: bool = True,
) -> Tarifa:
    tarifa = Tarifa(
        sede_id=sede.id,
        tipo_vehiculo=tipo_vehiculo,
        franja=franja,
        valor=valor,
        vigente_desde=vigente_desde,
        vigente_hasta=vigente_hasta,
        activa=activa,
    )
    db_session.add(tarifa)
    db_session.flush()
    return tarifa


def test_seed_at_early_morning_uses_operating_day_and_allows_entry(
    db_session: Session,
) -> None:
    madrugada = datetime(2026, 11, 30, 1, 13, tzinfo=BOGOTA_TZ)
    seed_development_data(db_session, clock=FixedClock(madrugada))

    sede = db_session.query(Sede).filter(Sede.nombre == "Sede Demo Parqueadero").one()
    carril = (
        db_session.query(Carril)
        .filter(Carril.sede_id == sede.id, Carril.sentido == "ENTRADA")
        .one()
    )
    tarifas = listar_tarifas(db_session, sede_id=sede.id)
    assert len(tarifas) == 4
    assert all(tarifa.vigente_desde == date(2026, 11, 29) for tarifa in tarifas)
    assert dia_operativo_de_sede(sede, FixedClock(madrugada)) == date(2026, 11, 29)
    assert all(
        estado_vigencia_tarifa(tarifa, date(2026, 11, 29)) == "VIGENTE"
        for tarifa in tarifas
    )

    use_case = RegistrarEntradaUseCase(db_session, clock=FixedClock(madrugada))
    carro = use_case.ejecutar(
        evento_id=uuid4(),
        placa="ABC123",
        carril_id=carril.id,
        ocurrido_en=madrugada,
        confianza_lpr=1.0,
        lectura_manual=True,
    )
    moto = use_case.ejecutar(
        evento_id=uuid4(),
        placa="XYZ12A",
        carril_id=carril.id,
        ocurrido_en=madrugada,
        confianza_lpr=1.0,
        lectura_manual=True,
    )

    assert carro.dia_operativo == date(2026, 11, 29)
    assert carro.franja == "NOCTURNA"
    assert carro.valor == Decimal("4000.00")
    assert moto.dia_operativo == date(2026, 11, 29)
    assert moto.franja == "NOCTURNA"
    assert moto.valor == Decimal("2000.00")


@pytest.mark.parametrize(
    ("momento", "expected_day", "expected_franja", "expected_car", "expected_moto"),
    [
        (
            datetime(2026, 11, 30, 1, 13, tzinfo=BOGOTA_TZ),
            date(2026, 11, 29),
            "NOCTURNA",
            Decimal("4000.00"),
            Decimal("2000.00"),
        ),
        (
            datetime(2026, 11, 30, 5, 59, tzinfo=BOGOTA_TZ),
            date(2026, 11, 29),
            "NOCTURNA",
            Decimal("4000.00"),
            Decimal("2000.00"),
        ),
        (
            datetime(2026, 11, 30, 6, 0, tzinfo=BOGOTA_TZ),
            date(2026, 11, 30),
            "DIURNA",
            Decimal("6000.00"),
            Decimal("4000.00"),
        ),
        (
            datetime(2026, 11, 30, 18, 0, tzinfo=BOGOTA_TZ),
            date(2026, 11, 30),
            "NOCTURNA",
            Decimal("4000.00"),
            Decimal("2000.00"),
        ),
    ],
)
def test_car_and_moto_find_diurna_and_nocturna_tariffs_across_boundaries(
    db_session: Session,
    momento: datetime,
    expected_day: date,
    expected_franja: str,
    expected_car: Decimal,
    expected_moto: Decimal,
) -> None:
    sede, carril = _new_sede_with_entry_lane(db_session, "Sede Franjas")
    start = date(2026, 11, 28)
    _add_tarifa(
        db_session,
        sede,
        tipo_vehiculo="CARRO",
        franja="DIURNA",
        valor=Decimal("6000.00"),
        vigente_desde=start,
    )
    _add_tarifa(
        db_session,
        sede,
        tipo_vehiculo="CARRO",
        franja="NOCTURNA",
        valor=Decimal("4000.00"),
        vigente_desde=start,
    )
    _add_tarifa(
        db_session,
        sede,
        tipo_vehiculo="MOTO",
        franja="DIURNA",
        valor=Decimal("4000.00"),
        vigente_desde=start,
    )
    _add_tarifa(
        db_session,
        sede,
        tipo_vehiculo="MOTO",
        franja="NOCTURNA",
        valor=Decimal("2000.00"),
        vigente_desde=start,
    )
    db_session.commit()

    use_case = RegistrarEntradaUseCase(db_session, clock=FixedClock(momento))
    carro = use_case.ejecutar(
        evento_id=uuid4(),
        placa="KLM456",
        carril_id=carril.id,
        ocurrido_en=momento,
        confianza_lpr=1.0,
        lectura_manual=True,
    )
    moto = use_case.ejecutar(
        evento_id=uuid4(),
        placa="RST78B",
        carril_id=carril.id,
        ocurrido_en=momento,
        confianza_lpr=1.0,
        lectura_manual=True,
    )

    assert carro.dia_operativo == expected_day
    assert carro.franja == expected_franja
    assert carro.valor == expected_car
    assert moto.dia_operativo == expected_day
    assert moto.franja == expected_franja
    assert moto.valor == expected_moto


def test_tariff_validity_states_handle_prior_future_and_expired_dates(
    db_session: Session,
) -> None:
    sede, carril = _new_sede_with_entry_lane(db_session, "Sede Vigencias")
    madrugada = datetime(2026, 11, 30, 1, 13, tzinfo=BOGOTA_TZ)
    dia_op = date(2026, 11, 29)

    tarifa_futura = _add_tarifa(
        db_session,
        sede,
        tipo_vehiculo="CARRO",
        franja="NOCTURNA",
        valor=Decimal("4000.00"),
        vigente_desde=date(2026, 11, 30),
    )
    tarifa_vencida = _add_tarifa(
        db_session,
        sede,
        tipo_vehiculo="MOTO",
        franja="NOCTURNA",
        valor=Decimal("2000.00"),
        vigente_desde=date(2026, 11, 1),
        vigente_hasta=date(2026, 11, 28),
    )
    tarifa_anterior_vigente = _add_tarifa(
        db_session,
        sede,
        tipo_vehiculo="CARRO",
        franja="DIURNA",
        valor=Decimal("6000.00"),
        vigente_desde=date(2026, 11, 20),
    )
    tarifa_inactiva = _add_tarifa(
        db_session,
        sede,
        tipo_vehiculo="MOTO",
        franja="DIURNA",
        valor=Decimal("4000.00"),
        vigente_desde=date(2026, 11, 20),
        activa=False,
    )
    db_session.commit()

    assert estado_vigencia_tarifa(tarifa_futura, dia_op) == "PROGRAMADA"
    assert estado_vigencia_tarifa(tarifa_vencida, dia_op) == "VENCIDO"
    assert estado_vigencia_tarifa(tarifa_anterior_vigente, dia_op) == "VIGENTE"
    assert estado_vigencia_tarifa(tarifa_inactiva, dia_op) == "INACTIVA"

    vigentes = listar_tarifas(
        db_session,
        sede_id=sede.id,
        solo_vigentes=True,
        clock=FixedClock(madrugada),
    )
    assert [item.id for item in vigentes] == [tarifa_anterior_vigente.id]

    use_case = RegistrarEntradaUseCase(db_session, clock=FixedClock(madrugada))
    with pytest.raises(TarifaNoConfiguradaError, match="CARRO.*NOCTURNA"):
        use_case.ejecutar(
            evento_id=uuid4(),
            placa="AAA111",
            carril_id=carril.id,
            ocurrido_en=madrugada,
            confianza_lpr=1.0,
            lectura_manual=True,
        )

    with pytest.raises(TarifaNoConfiguradaError, match="MOTO.*NOCTURNA"):
        use_case.ejecutar(
            evento_id=uuid4(),
            placa="BBB11A",
            carril_id=carril.id,
            ocurrido_en=madrugada,
            confianza_lpr=1.0,
            lectura_manual=True,
        )
