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
