# RFC-000114 · Actualización de la gestión de buses, frecuencias y operación de viajes

## Resumen del cambio

Esta RFC conecta de punta a punta la planificación de la cooperativa con la venta y la operación del viaje. La cooperativa arma grupos de buses por frecuencia, previsualiza la rotación diaria y **publica** las hojas de ruta. Desde ese momento la salida se vende en línea y en ventanilla, y el chofer y el controlador la operan con el mismo mapa de asientos. También agrega asientos personalizados con recargo, la asignación de tripulación desde el listado de buses y la venta a bordo por tiempo para rutas con paradas.

| Área | Archivos principales |
|---|---|
| Grupos y rotación | `backend/src/services/routeGroups.js`, `frontend/src/js/coop_grupos_frecuencia.js`, `frontend/src/js/coop_rotacion.js`, `frontend/src/views/cooperativa/resoluciones_ant.html` |
| Buses y tripulación | `backend/src/services/busTemplates.js`, `frontend/src/js/coop_buses.js`, `frontend/src/views/cooperativa/gestion_buses.html` |
| Venta y disponibilidad | `backend/src/services/frequencyControl.js`, `backend/src/services/passengerFare.js`, `userReservaController.js`, `oficinistaBoletoController.js` |
| Operación del viaje | `backend/src/services/tripOperations.js`, `backend/src/services/tripFinance.js`, `frontend/src/js/chofer_bienvenida.js`, `frontend/src/components/portal_operativo.html` |
| Parada de buses | `frontend/src/js/coop_parada.js`, `frontend/src/views/cooperativa/parada_buses.html` |

## Gestión del cambio según ITIL

Este cambio siguió la práctica de **habilitación del cambio** (*change enablement*) de ITIL 4, aplicada en el proyecto mediante el sistema de Control de Cambios, el Comité de Control de Cambios (CCC), las issues y los pull requests de GitHub.

### 1. Registro de la solicitud de cambio (RFC)

| Campo | Valor |
|---|---|
| Identificador | RFC-000114 (ID interno #114) |
| Título | Actualización de la gestión de buses, frecuencias y operación de viajes |
| Origen | Solicitud técnica registrada en el sistema de Control de Cambios |
| Issue de seguimiento | [#76](https://github.com/MauricioDaz2/ProyectoFinalManejo/issues/76), creada el 01/12/2026 |
| Responsable de la implementación | david (@MauricioDaz2) |
| Justificación | La planificación de la cooperativa no estaba conectada con la venta ni con la operación: las hojas de ruta no se publicaban para la venta y la tripulación se editaba dentro del formulario del bus. |

### 2. Clasificación del cambio

| Criterio | Valor |
|---|---|
| Tipo de cambio | **Normal**. No es un cambio estándar preaprobado ni una emergencia: requiere evaluación y autorización del CCC antes de implementarse. |
| Impacto | Alto. Afecta a Cooperativa, Oficinista, Chofer, Controlador y Usuario final, además de cuatro migraciones de base de datos. |
| Urgencia | Alta. Necesaria para operar y vender las salidas planificadas. |
| Prioridad | Alta. |

### 3. Evaluación de impacto y riesgo

**Servicios y componentes afectados:** planificación de hojas de ruta, venta de boletos (web, ventanilla y a bordo) y operación del viaje; `routeGroups.js`, `busTemplates.js`, `frequencyControl.js`, `tripOperations.js`, `tripFinance.js` y los portales de cada rol.

| Riesgo | Probabilidad | Mitigación |
|---|---|---|
| Hojas de ruta duplicadas o con horarios cruzados | Media | La publicación reutiliza hojas existentes y rechaza horarios ocupados y buses con viajes en curso. |
| Venta en un viaje que no ha iniciado | Media | La venta a bordo se habilita solo con el viaje «En curso». |
| Cierre del viaje con cobros pendientes | Baja | No se puede finalizar el viaje con tramos sin cobrar. |
| Errores en la vigencia de frecuencias que cruzan la medianoche | Media | La vigencia se valida por la fecha de salida (migración 023). |

### 4. Autorización (CAB)

El Comité de Control de Cambios (CCC) cumple el rol de CAB (*Change Advisory Board*). La solicitud quedó en estado **«Aprobado por CCC»** y pasó a **«Fase 4: Implementación»**. En GitHub se registra con las etiquetas `cambio-aprobado` y `fase-4` en la issue #76.

### 5. Planificación e implementación

| Elemento | Detalle |
|---|---|
| Rama | `feat/RFC-000114-actualizacion-de-la-gestion-de-buses-frecuencias-y-operacion-de-viajes`, creada desde `develop` |
| Commits | commits atómicos con prefijo `feat(RFC-000114)`, `fix(RFC-000114)` y `style(RFC-000114)`. El último publicado es `b3fc15e` fix(RFC-000114): permite preparar el cobro antes de iniciar el viaje. |
| Base de datos | Migraciones aditivas e idempotentes `021_frecuencia_grupos_buses.sql`, `022_asiento_personalizado.sql`, `023_vigencia_por_fecha_de_salida.sql` y `024_venta_bordo_por_tiempo.sql`. |
| Ventana de despliegue | Integración en `develop` mediante [PR #77](https://github.com/MauricioDaz2/ProyectoFinalManejo/pull/77), abierto el 01/12/2026. La liberación a producción (`main`) se hace en el siguiente merge de `develop` a `main`. |

### 6. Pruebas y validación

Pruebas automatizadas de navegación por rol, plantillas y disponibilidad de asientos, consultas de viajes, validación de boletos y venta a bordo (17 aprobadas en la última corrección). Se verificó el ingreso de efectivo con coma decimal, la lectura QR simulada y el ingreso manual del código, y que el servidor responde HTTP 200 en la comprobación de salud. El detalle de los casos está en las secciones «Verificación» y «Pruebas» de este documento.

### 7. Plan de reversión (*backout*)

Revertir el merge del PR #77 y deshacer las migraciones 021 a 024 en orden inverso, o restaurar el respaldo `.bak` tomado antes del cambio. Los pasos exactos están en la sección «Reversión» de este documento.

### 8. Revisión post-implementación (PIR) y cierre

| Criterio | Resultado |
|---|---|
| Integración | PR #77 fusionado en `develop` el 01/12/2026 por @christopher5854 (merge `5219210`). |
| Cierre del registro | Issue #76 cerrada automáticamente al fusionar el PR. |
| ¿Cumplió el objetivo? | Sí. Las salidas publicadas desde la rotación se venden en línea y en ventanilla, y el chofer y el controlador las operan con el mismo mapa de asientos. |
| Incidentes derivados | Ninguno registrado a la fecha. |
| Pendientes y lecciones aprendidas | Falta la prueba del lector QR con una cámara física en el navegador. |
| Estado final del cambio | **Implementado en `develop`. Pendiente de liberación a `main`.** |

## Instalación

1. Respaldar la base `BD_COOPERATIVAS_BUSES`.
2. Ejecutar en orden las migraciones nuevas. Todas son aditivas e idempotentes:
   - `021_frecuencia_grupos_buses.sql`: agrega `GRUPOS_PROGRAMACION.ID_FRE_PER` con su llave foránea a `FRECUENCIAS`.
   - `022_asiento_personalizado.sql`: agrega `ASIENTOS_BUS.REC_PERS_ASI decimal(10,2)` con la restricción `REC_PERS_ASI >= 0`.
   - `023_vigencia_por_fecha_de_salida.sql`: redefine `dbo.fn_CC_HojaVigente` para que la vigencia se valide por la fecha de salida. La llegada puede pasar la medianoche.
   - `024_venta_bordo_por_tiempo.sql`: crea `dbo.HOJA_TRAMOS_CRONOMETRADOS`.
3. Ejecutar `npm ci` y reiniciar el backend.

## Funcionamiento

### Cooperativa (`R002`)

- **Grupos por frecuencia.** Cada grupo de programación queda ligado a una frecuencia. Solo se ofrecen buses de la categoría de la frecuencia que no pertenezcan a otro grupo. La hoja general se mantiene aparte y excluye las frecuencias ya agrupadas.
- **Publicar la rotación.** `POST /api/coop/grupos-programacion/publicar` recibe entre 1 y 100 filas `{ idBus, idFre, fecha }` y crea las hojas de ruta en una sola transacción. Toma la hora de salida y la llegada de la frecuencia (si la llegada es menor, la pasa al día siguiente) y asigna el chofer y el controlador predeterminados del bus. Si la hoja ya existe con el mismo bus y horario, la reutiliza. Rechaza frecuencias repetidas en la misma fecha, horarios ocupados, buses con un viaje en curso y frecuencias no vigentes. Cada error indica la fecha, la frecuencia y el bus afectados.
- **Tripulación desde el listado.** `GET` y `PUT /api/coop/buses/:id/tripulacion` leen y asignan los dos choferes y el controlador predeterminados. Los dos choferes deben ser distintos. Ya no se editan dentro del formulario del bus.
- **Asientos personalizados.** La plantilla del bus acepta celdas `PERSONALIZADO` con nombre (hasta 40 caracteres), costo (hasta 2 decimales) e icono (⭐, 💺, 🪑 o ♿). El costo se guarda en `REC_PERS_ASI` y se suma a la tarifa en todos los canales.
- **Parada de buses.** Muestra las reservas de cada hoja de ruta.

### Venta

- Una salida se puede reservar en línea solo si la hoja está `PROGRAMADA`, el bus no está inactivo, la frecuencia admite reservas y la fecha está dentro de su vigencia (`reservableWeb`).
- Los bloqueos web vencidos sin comprobante dejan de contar como ocupados (`activeSeatTicket`), así que el mapa se libera sin esperar a la limpieza.
- El mapa distingue tres estados: **Libre**, **Reservado** (pendiente de pago) y **Ocupado**. Los asientos se numeran por piso (`101`, `102`, `201`...).
- La ventanilla marca en el calendario las fechas que tienen salidas.

### Chofer (`R006`) y controlador (`R004`)

- `GET /api/operacion/venta?hoja=<id>` devuelve el mapa del viaje seleccionado. Antes de iniciar el viaje se puede consultar el mapa y preparar el cobro (`permitePrepararCobro`), pero la venta se habilita solo cuando el viaje está **En curso**. Si no se puede vender, la respuesta explica el motivo.
- El chofer también puede registrar abordajes. Si no tiene viajes asignados, ve las unidades donde figura como chofer.
- El controlador ve el nombre del viajero de cada asiento y si la reserva está pendiente o con pago en revisión.

### Venta a bordo por tiempo

Para rutas con paradas intermedias, el chofer cobra tramos con `POST /api/operacion/hojas/:id/venta-tiempo`:

| `accion` | Efecto |
|---|---|
| `iniciar` | Reserva un asiento libre hacia un destino autorizado y arranca el cronómetro. |
| `finalizar` | Detiene el cronómetro. Precio = máx(1 centavo, base × tiempo real ÷ tiempo previsto) + recargo del asiento. |
| `cobrar` | Registra el efectivo, calcula el vuelto y deja el boleto `PAGADO` en `HOJA_VENTAS_BORDO`. |

El viaje no se puede finalizar mientras haya tramos sin cobrar.

## Verificación

1. Crear un grupo para una frecuencia con hora de salida y llegada, agregar sus buses y previsualizar la rotación.
2. Publicar 3 días. Se crean las hojas con la tripulación predeterminada. Publicar de nuevo no las duplica.
3. Como pasajero, la salida aparece en el catálogo. Un asiento personalizado de costo 2,00 cuesta la tarifa base + 2,00.
4. Bloquear un asiento sin pagar: aparece como Reservado para el controlador. A los 5 minutos vuelve a Libre.
5. Como chofer, con el viaje Programado el mapa se ve pero no se vende. Al iniciar el viaje se habilita la venta.
6. En una ruta con paradas, iniciar, finalizar y cobrar un tramo. Intentar finalizar el viaje con un tramo abierto devuelve 409.

## Pruebas

```powershell
node --test
```

Se actualizaron `rfc-000083-rotacion`, `route-groups`, `trip-operations`, `worker-portal-ui`, `rfc-000080-oficinista-reservas`, `rfc-000109-parada-ui`, `web-checkout`, `frecuencias-ui` y `coop-lotes-ui`. Cubren la publicación y sus conflictos, la separación de grupos, la tripulación por unidad, los estados del mapa, el cobro por tramo y la vigencia por fecha de salida.

## Reversión

Revertir el merge de la RFC (PR #77). Para deshacer la base de datos, en orden inverso:

```sql
DROP TABLE IF EXISTS dbo.HOJA_TRAMOS_CRONOMETRADOS;
ALTER TABLE dbo.ASIENTOS_BUS DROP CONSTRAINT CK_ASIENTO_RECARGO_PERSONAL;
ALTER TABLE dbo.ASIENTOS_BUS DROP COLUMN REC_PERS_ASI;
ALTER TABLE dbo.GRUPOS_PROGRAMACION DROP CONSTRAINT FK_GRUPO_FRECUENCIA;
ALTER TABLE dbo.GRUPOS_PROGRAMACION DROP COLUMN ID_FRE_PER;
```

Para `fn_CC_HojaVigente`, volver a ejecutar la versión anterior de la función (migración 014) o restaurar el respaldo `.bak`.
