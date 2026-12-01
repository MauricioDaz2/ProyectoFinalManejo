# RFC-000100 · Compra web con validación de pagos, bloqueo temporal de asientos y registro de acompañantes

## Resumen del cambio

La compra en línea del pasajero (`R005`) pasa a un flujo en dos pasos: primero se **bloquean los asientos por cinco minutos** y después se **registran los viajeros y el comprobante de pago**. Cada asiento queda asociado a un viajero con nombre y documento propios, de modo que un titular puede comprar para sus acompañantes. El oficinista solo ve en su bandeja las reservas que ya tienen comprobante.

- Backend: `backend/src/controllers/userReservaController.js` (`reservarAsiento`, `subirComprobanteTransferencia`), `backend/src/routes/userReservaRoutes.js` y el nuevo servicio `backend/src/services/webCheckout.js`.
- Comprobantes privados: se guardan en `backend/private_media/comprobantes/` (ignorado por Git) y se sirven por `GET /api/comprobantes/:file` en `backend/src/server.js`.
- Oficinista: `oficinistaBoletoController.js` busca y valida boletos por la cédula del viajero.
- Agenda del personal: `workerSchedule.js` evita que un chofer o controlador compre un asiento en un viaje que se cruza con su turno.
- Frontend: `frontend/src/js/usuario_asientos.js`, `frontend/src/views/usuario/seleccion_asientos.html` y `frontend/src/js/user_boletos.js`.

## Instalación

1. Respaldar la base `BD_COOPERATIVAS_BUSES`.
2. Confirmar que ya están aplicadas `migracion_pasajeros_facturacion.sql` y `016_reservas_temporizador_transferencia_oficinista.sql`.
3. Ejecutar `database/scripts/019_nombre_pasajero_boleto.sql`, que agrega `BOLETOS.NOM_PAS_BOL nvarchar(100) NULL`. Es aditiva e idempotente.
4. Reiniciar el backend con `npm start`.

Si falta alguna de esas columnas, la API responde 503 con el nombre de la migración pendiente y no realiza ningún cobro.

## Flujo de compra

| Paso | Qué pasa |
|---|---|
| 1. Selección | El pasajero elige entre 1 y 10 asientos distintos de una salida programada. |
| 2. Bloqueo | `POST /api/usuario/reservas/bloqueos` crea un boleto `RESERVADO` por asiento con `FEC_EXP_RES_UTC` a 5 minutos y `EST_REV_PAG = 'PENDIENTE_COMPROBANTE'`. El precio sale de `passengerFare.quote` (RFC-000099). |
| 3. Recuperar selección | Si el pasajero recarga la página, `GET /api/usuario/reservas/:idHoja/bloqueos` devuelve sus bloqueos vigentes con el tiempo restante. Solo puede tener una selección activa por salida (`BLOQUEO_EXISTENTE`). |
| 4. Viajeros | Por cada asiento se registra nombre, tipo de documento (cédula de 10 dígitos o documento extranjero de 5 a 10 caracteres) y categoría (`ADULTO`, `NINO`, `ADULTO_MAYOR`, `DISCAPACIDAD`). No se permiten documentos ni asientos repetidos. |
| 5. Comprobante | `POST /api/usuario/reservas/comprobante` recibe el archivo, el método (`TRANSFERENCIA` o `DEPOSITO`), el banco y los viajeros. Aplica el 50 % a las categorías preferenciales y pasa la reserva a `EN_REVISION`. |
| 6. Aprobación | El oficinista revisa el comprobante en su bandeja y aprueba o rechaza. |

El efectivo no se acepta en línea: la API responde `EFECTIVO_SOLO_VENTANILLA`.

## Validaciones de seguridad

- El comprobante debe ser JPG, PNG, WebP o PDF de máximo 5 MB. Se comprueba la firma real del archivo, no solo el tipo declarado. Si no coinciden, se rechaza.
- El archivo se guarda con un nombre UUID aleatorio y se elimina si la transacción falla.
- `GET /api/comprobantes/:file` exige sesión y solo entrega el archivo al dueño de la reserva, al administrador (`R001`) o a la cooperativa u oficinista de la misma empresa (`R002`, `R003`). Responde con `Content-Security-Policy: sandbox` y `no-store`.
- Toda la confirmación corre en una transacción `SERIALIZABLE`. Si el bloqueo vence durante la confirmación, se responde 409 y no se guarda nada.
- El oficinista no puede marcar como pagada una transferencia sin comprobante, ni aprobarla desde el cambio de estado general. Debe hacerlo desde la bandeja de pagos.

## Contrato API

| Método y ruta | Uso |
|---|---|
| `POST /api/usuario/reservas/bloqueos` | Cuerpo `{ idHoja, asientos: [...] }`. Responde 201 con `reservas`, `expiraEnUtc` y `segundosRestantes`. |
| `GET /api/usuario/reservas/:idHoja/bloqueos` | Bloqueos vigentes del pasajero en esa salida. |
| `POST /api/usuario/reservas/comprobante` | `multipart/form-data` con `comprobante`, `idHoja`, `idBoletos` (JSON), `metodoPago`, `bancoOrigen` y `pasajeros` (JSON). |
| `GET /api/comprobantes/:file` | Descarga protegida del comprobante. |

## Verificación

1. Iniciar sesión como pasajero, elegir 2 asientos y confirmar. Aparece el contador de 5:00.
2. Recargar la página: se recupera la misma selección con el tiempo restante.
3. Registrar un adulto y un niño con documentos distintos y subir un PNG. El total aplica el 50 % al niño y la reserva queda «En revisión».
4. Intentar repetir el documento o subir un archivo renombrado a `.png` que no es imagen: la API lo rechaza.
5. Como oficinista, la reserva aparece en la bandeja con el comprobante. Un oficinista de otra cooperativa no puede abrirlo.
6. Esperar 5 minutos sin subir comprobante: los asientos vuelven a estar libres.

## Pruebas

```powershell
node --test
```

`test/web-checkout.test.cjs`, `test/rfc-000080-oficinista-reservas.test.cjs`, `test/worker-passenger.test.cjs`, `test/frecuencias-sql.test.cjs` y `test/personal-access.test.cjs` cubren la validación de viajeros, la asociación asiento-viajero, la detección del tipo de comprobante, las frecuencias sin cupos y el cruce con la agenda del personal.

## Reversión

Revertir el merge de la RFC (PR #75). La columna `NOM_PAS_BOL` puede quedarse, porque el código anterior la ignora. Si se quiere eliminar:

```sql
ALTER TABLE dbo.BOLETOS DROP COLUMN NOM_PAS_BOL;
```

Los comprobantes ya recibidos siguen en `backend/private_media/comprobantes/` y conviene respaldarlos antes de borrar esa carpeta.
