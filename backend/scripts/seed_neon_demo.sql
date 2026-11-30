-- ============================================================================
-- Inicialización idempotente de sede demo, carriles y tarifas para Neon (neondb)
-- Reproducción exacta en SQL de seed_development_data() en:
--   backend/app/modules/auth/infrastructure/seed.py
--
-- Alcance garantizado:
--   - NO inserta, modifica ni elimina usuarios ni contraseñas.
--   - NO ejecuta migraciones ni altera esquemas.
--   - Se ejecuta en una transacción explícita (ROLLBACK automático ante error).
--   - Seguro para ejecutar múltiples veces sin duplicar registros.
-- ============================================================================

BEGIN;

DO $$
DECLARE
    c_sede_nombre       CONSTANT TEXT    := 'Sede Demo Parqueadero';
    c_zona_horaria      CONSTANT TEXT    := 'America/Bogota';
    c_inicio_dia        CONSTANT TIME    := TIME '06:00:00';
    c_cupos_carro       CONSTANT INTEGER := 100;
    c_cupos_moto        CONSTANT INTEGER := 50;
    c_tarifa_nombre     CONSTANT TEXT    := 'Tarifa estándar';
    c_gracia_min        CONSTANT INTEGER := 0;

    v_sede_id           UUID;
    v_sede_zona         TEXT;
    v_sede_inicio       TIME;
    v_sedes_totales     INTEGER;
    v_sentido           TEXT;
    v_carriles_count    INTEGER;
    v_local_now         TIMESTAMP;
    v_vigente_desde     DATE;
    v_tarifas_count     INTEGER;
    v_tarifas_hoy_count INTEGER;
    v_alembic_rev       TEXT;
    v_rn02_invalidas    INTEGER;

    v_sedes_creadas     INTEGER := 0;
    v_sedes_existentes  INTEGER := 0;
    v_carriles_creados  INTEGER := 0;
    v_carriles_exist    INTEGER := 0;
    v_tarifas_creadas   INTEGER := 0;
    v_tarifas_exist     INTEGER := 0;

    r_tarifa            RECORD;
BEGIN
    -- 1. Validar que el esquema mínimo esperado exista (migración >= 0007/0008).
    IF to_regclass('public.sede') IS NULL
       OR to_regclass('public.carril') IS NULL
       OR to_regclass('public.tarifa') IS NULL
       OR to_regclass('public.alembic_version') IS NULL THEN
        RAISE EXCEPTION 'Faltan tablas base en public (sede, carril, tarifa o alembic_version).';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'tarifa'
          AND column_name IN ('nombre', 'tiempo_gracia_min', 'activa')
        GROUP BY table_name
        HAVING COUNT(*) = 3
    ) THEN
        RAISE EXCEPTION 'La tabla tarifa no tiene las columnas de la migración 0007/0008.';
    END IF;

    SELECT version_num
    INTO v_alembic_rev
    FROM alembic_version
    LIMIT 1;

    IF v_alembic_rev IS NULL THEN
        RAISE EXCEPTION 'alembic_version está vacía; ejecuta las migraciones antes de inicializar datos.';
    END IF;

    -- 2. Resolver o crear la sede 'Sede Demo Parqueadero'.
    SELECT id, zona_horaria, inicio_dia_operativo
    INTO v_sede_id, v_sede_zona, v_sede_inicio
    FROM sede
    WHERE nombre = c_sede_nombre;

    IF v_sede_id IS NULL THEN
        SELECT COUNT(*) INTO v_sedes_totales FROM sede;
        IF v_sedes_totales > 0 THEN
            RAISE EXCEPTION
                'Ya existen % sede(s) distinta(s) a "%". Se detiene para evitar configuraciones mezcladas.',
                v_sedes_totales, c_sede_nombre;
        END IF;

        INSERT INTO sede (
            nombre,
            zona_horaria,
            inicio_dia_operativo,
            cupos_carro,
            cupos_moto
        )
        VALUES (
            c_sede_nombre,
            c_zona_horaria,
            c_inicio_dia,
            c_cupos_carro,
            c_cupos_moto
        )
        RETURNING id INTO v_sede_id;

        v_sedes_creadas := 1;
    ELSE
        IF v_sede_zona <> c_zona_horaria OR v_sede_inicio <> c_inicio_dia THEN
            RAISE EXCEPTION
                'La sede "%" ya existe con zona_horaria=% o inicio_dia_operativo=% incompatibles (esperado %, %).',
                c_sede_nombre, v_sede_zona, v_sede_inicio, c_zona_horaria, c_inicio_dia;
        END IF;
        v_sedes_existentes := 1;
    END IF;

    -- 3. Crear los carriles ENTRADA y SALIDA si no existen (sin sobrescribir existentes).
    FOREACH v_sentido IN ARRAY ARRAY['ENTRADA', 'SALIDA'] LOOP
        SELECT COUNT(*)
        INTO v_carriles_count
        FROM carril
        WHERE sede_id = v_sede_id
          AND sentido = v_sentido;

        IF v_carriles_count > 1 THEN
            RAISE EXCEPTION
                'Estado parcial/duplicado: existen % carriles con sentido % para la sede %.',
                v_carriles_count, v_sentido, v_sede_id;
        ELSIF v_carriles_count = 0 THEN
            INSERT INTO carril (sede_id, sentido)
            VALUES (v_sede_id, v_sentido);
            v_carriles_creados := v_carriles_creados + 1;
        ELSE
            v_carriles_exist := v_carriles_exist + 1;
        END IF;
    END LOOP;

    -- 4. Crear las 4 tarifas iniciales si no existen (mismo día operativo que OperatingDayService).
    v_local_now := CURRENT_TIMESTAMP AT TIME ZONE c_zona_horaria;
    IF v_local_now::time < c_inicio_dia THEN
        v_vigente_desde := (v_local_now::date - 1);
    ELSE
        v_vigente_desde := v_local_now::date;
    END IF;

    FOR r_tarifa IN
        SELECT *
        FROM (
            VALUES
                ('CARRO', 'DIURNA',   6000.00::NUMERIC(12, 2)),
                ('CARRO', 'NOCTURNA', 4000.00::NUMERIC(12, 2)),
                ('MOTO',  'DIURNA',   4000.00::NUMERIC(12, 2)),
                ('MOTO',  'NOCTURNA', 2000.00::NUMERIC(12, 2))
        ) AS t(tipo_vehiculo, franja, valor)
    LOOP
        SELECT COUNT(*)
        INTO v_tarifas_count
        FROM tarifa
        WHERE sede_id = v_sede_id
          AND tipo_vehiculo = r_tarifa.tipo_vehiculo
          AND franja = r_tarifa.franja;

        SELECT COUNT(*)
        INTO v_tarifas_hoy_count
        FROM tarifa
        WHERE sede_id = v_sede_id
          AND tipo_vehiculo = r_tarifa.tipo_vehiculo
          AND franja = r_tarifa.franja
          AND vigente_desde = v_vigente_desde;

        IF v_tarifas_hoy_count > 0 AND v_tarifas_count > 1 THEN
            RAISE EXCEPTION
                'Estado inesperado en tarifa (% - %): múltiples vigencias detectadas.',
                r_tarifa.tipo_vehiculo, r_tarifa.franja;
        ELSIF v_tarifas_count = 0 THEN
            INSERT INTO tarifa (
                sede_id,
                nombre,
                tipo_vehiculo,
                franja,
                valor,
                tiempo_gracia_min,
                activa,
                vigente_desde,
                vigente_hasta
            )
            VALUES (
                v_sede_id,
                c_tarifa_nombre,
                r_tarifa.tipo_vehiculo,
                r_tarifa.franja,
                r_tarifa.valor,
                c_gracia_min,
                TRUE,
                v_vigente_desde,
                NULL
            );
            v_tarifas_creadas := v_tarifas_creadas + 1;
        ELSE
            v_tarifas_exist := v_tarifas_exist + 1;
        END IF;
    END LOOP;

    -- 5. Validar regla RN-02 (tarifa NOCTURNA < DIURNA por tipo de vehículo) antes de confirmar.
    SELECT COUNT(*)
    INTO v_rn02_invalidas
    FROM tarifa d
    JOIN tarifa n
      ON d.sede_id = n.sede_id
     AND d.tipo_vehiculo = n.tipo_vehiculo
    WHERE d.sede_id = v_sede_id
      AND d.franja = 'DIURNA'
      AND n.franja = 'NOCTURNA'
      AND d.activa IS TRUE
      AND n.activa IS TRUE
      AND d.vigente_hasta IS NULL
      AND n.vigente_hasta IS NULL
      AND n.valor >= d.valor;

    IF v_rn02_invalidas > 0 THEN
        RAISE EXCEPTION 'Violación de RN-02: existe una tarifa NOCTURNA >= DIURNA activa en la sede %.', v_sede_id;
    END IF;

    RAISE NOTICE 'Seed idempotente completado -> sedes(creadas=%, existentes=%), carriles(creados=%, existentes=%), tarifas(creadas=%, existentes=%), alembic=%',
        v_sedes_creadas, v_sedes_existentes, v_carriles_creados, v_carriles_exist, v_tarifas_creadas, v_tarifas_exist, v_alembic_rev;
END $$;

COMMIT;

-- ============================================================================
-- CONSULTAS DE VERIFICACIÓN (SOLO LECTURA)
-- ============================================================================

-- 1. Verificar que existe exactamente 1 sede 'Sede Demo Parqueadero'
SELECT
    COUNT(*) AS total_sedes_demo,
    CASE WHEN COUNT(*) = 1 THEN 'OK' ELSE 'ERROR' END AS estado_sede
FROM sede
WHERE nombre = 'Sede Demo Parqueadero';

SELECT id, nombre, zona_horaria, inicio_dia_operativo, cupos_carro, cupos_moto
FROM sede
WHERE nombre = 'Sede Demo Parqueadero';

-- 2. Verificar los 2 carriles (ENTRADA y SALIDA) vinculados a la sede
SELECT
    s.nombre AS sede,
    c.id AS carril_id,
    c.sentido
FROM carril c
JOIN sede s ON s.id = c.sede_id
WHERE s.nombre = 'Sede Demo Parqueadero'
ORDER BY c.sentido;

-- 3. Verificar las 4 tarifas vigentes y su vínculo con sede_id
SELECT
    s.nombre AS sede,
    t.id AS tarifa_id,
    t.nombre AS tarifa_nombre,
    t.tipo_vehiculo,
    t.franja,
    t.valor,
    t.tiempo_gracia_min,
    t.activa,
    t.vigente_desde,
    t.vigente_hasta
FROM tarifa t
JOIN sede s ON s.id = t.sede_id
WHERE s.nombre = 'Sede Demo Parqueadero'
ORDER BY t.tipo_vehiculo, t.franja, t.vigente_desde;

-- 4. Verificar regla de negocio RN-02 (NOCTURNA < DIURNA para CARRO y MOTO)
SELECT
    d.tipo_vehiculo,
    d.valor AS valor_diurna,
    n.valor AS valor_nocturna,
    (n.valor < d.valor) AS cumple_rn02
FROM tarifa d
JOIN tarifa n
  ON d.sede_id = n.sede_id
 AND d.tipo_vehiculo = n.tipo_vehiculo
JOIN sede s ON s.id = d.sede_id
WHERE s.nombre = 'Sede Demo Parqueadero'
  AND d.franja = 'DIURNA'
  AND n.franja = 'NOCTURNA'
  AND d.activa IS TRUE
  AND n.activa IS TRUE
ORDER BY d.tipo_vehiculo;

-- 5. Resumen final consolidado (incluyendo verificación de que usuarios e historial no fueron tocados)
SELECT
    (SELECT version_num FROM alembic_version LIMIT 1) AS alembic_revision,
    (SELECT COUNT(*) FROM sede WHERE nombre = 'Sede Demo Parqueadero') AS sedes_demo,
    (SELECT COUNT(*) FROM carril c JOIN sede s ON s.id = c.sede_id WHERE s.nombre = 'Sede Demo Parqueadero') AS carriles_demo,
    (SELECT COUNT(*) FROM tarifa t JOIN sede s ON s.id = t.sede_id WHERE s.nombre = 'Sede Demo Parqueadero') AS tarifas_demo,
    (SELECT COUNT(*) FROM usuario WHERE activo IS TRUE) AS usuarios_activos_intactos;
