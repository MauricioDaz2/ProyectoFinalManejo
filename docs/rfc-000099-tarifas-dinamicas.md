# RFC-000099 · Cálculo dinámico de tarifas con recargos y descuentos porcentuales

## Resumen del cambio

El precio de cada boleto deja de depender del precio fijo de `TIPOS_ASIENTOS.PRE_TIP` y se calcula en el servidor a partir de la **tarifa base de la frecuencia** (`FRECUENCIAS.TAR_BAS_FRE`), el **tipo de asiento** y la **categoría del pasajero**. El mismo cálculo se usa en la compra web del pasajero, en la ventanilla del oficinista y en la venta a bordo del chofer, así que un asiento cuesta lo mismo en los tres canales.

- Servicio: `backend/src/services/passengerFare.js`, con las funciones `quote` y `confirmQuote`.
- Consumidores: `userReservaController.js` (mapa de asientos y bloqueos web), `oficinistaBoletoController.js` (venta en ventanilla) y `tripFinance.js` (venta a bordo, desde RFC-000114).
- Interfaz: `frontend/src/js/usuario_asientos.js` y `frontend/src/js/oficinista_ventanilla.js` muestran el desglose base + recargo − descuento antes de confirmar.
- Sin migraciones propias. Usa `TAR_BAS_FRE` (migración 015) y, si existe, `ASIENTOS_BUS.REC_PERS_ASI` (migración 022 de RFC-000114).

## Gestión del cambio según ITIL

Este cambio siguió la práctica de **habilitación del cambio** (*change enablement*) de ITIL 4, aplicada en el proyecto mediante el sistema de Control de Cambios, el Comité de Control de Cambios (CCC), las issues y los pull requests de GitHub.

### 1. Registro de la solicitud de cambio (RFC)

| Campo | Valor |
|---|---|
| Identificador | RFC-000099 (ID interno #99) |
| Título | Implementación del cálculo dinámico de tarifas con recargos y descuentos porcentuales |
| Origen | Solicitud técnica registrada en el sistema de Control de Cambios |
| Issue de seguimiento | [#58](https://github.com/MauricioDaz2/ProyectoFinalManejo/issues/58), creada el 27/11/2026 |
| Responsable de la implementación | samu (@Samu4194) |
| Justificación | El precio se tomaba de un valor fijo por tipo de asiento y podía diferir entre canales o manipularse desde el navegador. Se necesitaba un cálculo único en el servidor a partir de la tarifa de la frecuencia. |

### 2. Clasificación del cambio

| Criterio | Valor |
|---|---|
| Tipo de cambio | **Normal**. No es un cambio estándar preaprobado ni una emergencia: requiere evaluación y autorización del CCC antes de implementarse. |
| Impacto | Medio. Afecta el precio de todos los boletos nuevos en Pasajero, Ventanilla y venta a bordo, pero no modifica boletos ya emitidos. |
| Urgencia | Media. Era requisito para integrar las RFC-000098 y RFC-000100. |
| Prioridad | Media. |

### 3. Evaluación de impacto y riesgo

**Servicios y componentes afectados:** servicio de venta de boletos (compra web, ventanilla y venta a bordo); `passengerFare.js`, `userReservaController.js`, `oficinistaBoletoController.js` y las vistas de selección de asientos y ventanilla.

| Riesgo | Probabilidad | Mitigación |
|---|---|---|
| Cobro de un precio distinto al mostrado | Media | Confirmación del precio en el servidor con `confirmQuote` (HTTP 409 si cambió). |
| Frecuencias sin tarifa base | Media | La venta se rechaza con un mensaje claro en lugar de cobrar 0. |
| Errores de redondeo | Baja | Cálculo en centavos enteros. |
| Base de datos sin la migración de bloqueos | Baja | Compatibilidad con esquemas antiguos (commit `c3e69ef`). |

### 4. Autorización (CAB)

El Comité de Control de Cambios (CCC) cumple el rol de CAB (*Change Advisory Board*). La solicitud quedó en estado **«Aprobado por CCC»** y pasó a **«Fase 4: Implementación»**. En GitHub se registra con las etiquetas `cambio-aprobado` y `fase-4` en la issue #58.

### 5. Planificación e implementación

| Elemento | Detalle |
|---|---|
| Rama | `feat/RFC-000099-implementacion-del-calculo-dinamico-de-tarifas-con-recargos-y-descuentos-porcent`, creada desde `develop` |
| Commits | `1b47d2f` feat(tarifas): calcular y confirmar el precio de cada boleto desde la frecuencia; `c3e69ef` fix(tarifas): recuperar la tarifa de frecuencia sin la migración de bloqueos; `452f1ba` integración con develop. |
| Base de datos | Sin migraciones nuevas. |
| Ventana de despliegue | Integración en `develop` mediante [PR #74](https://github.com/MauricioDaz2/ProyectoFinalManejo/pull/74), abierto el 30/11/2026. La liberación a producción (`main`) se hace en el siguiente merge de `develop` a `main`. |

### 6. Pruebas y validación

Pruebas automatizadas con `node --test`: 186 aprobadas, 0 fallidas y 1 omitida (prueba SQL de RFC-000078, corregida después en RFC-000100). El detalle de los casos está en las secciones «Verificación» y «Pruebas» de este documento.

### 7. Plan de reversión (*backout*)

Riesgo de reversión bajo: no hay cambios de base de datos. Basta con revertir el merge del PR #74. Los pasos exactos están en la sección «Reversión» de este documento.

### 8. Revisión post-implementación (PIR) y cierre

| Criterio | Resultado |
|---|---|
| Integración | PR #74 fusionado en `develop` el 30/11/2026 por @MauricioDaz2 (merge `e8a0ad4`). |
| Cierre del registro | Issue #58 cerrada automáticamente al fusionar el PR. |
| ¿Cumplió el objetivo? | Sí. El precio se calcula y valida en el servidor y es el mismo en los tres canales de venta. |
| Incidentes derivados | Ninguno registrado a la fecha. |
| Pendientes y lecciones aprendidas | El recargo VIP (`VIP_SURCHARGE_PERCENT`) quedó en 0 % hasta definir su valor. Se acordó validar en conjunto con RFC-000098 y RFC-000100 al integrar en develop. |
| Estado final del cambio | **Implementado en `develop`. Pendiente de liberación a `main`.** |

## Reglas de cálculo

Todo el cálculo se hace en centavos enteros para evitar errores de redondeo.

| Paso | Regla |
|---|---|
| Tarifa base | `TAR_BAS_FRE` de la frecuencia. Si es nula, cero o negativa, la venta se rechaza con «La frecuencia no tiene tarifa base válida». |
| Tipo de asiento | Solo se aceptan `TIP01` (normal), `TIP02` (VIP) y `TIP03` (discapacidad). Otro tipo devuelve 422. |
| Recargo VIP | Para `TIP02` se suma un porcentaje de la base definido en la variable de entorno `VIP_SURCHARGE_PERCENT` (entero de 0 a 100, por defecto 0). |
| Recargo personalizado | Si el asiento tiene `REC_PERS_ASI` (asientos personalizados de la plantilla), ese valor se suma tal cual. |
| Descuento | Las categorías preferenciales pagan el 50 % de base + recargos: `NINO`, `MENOR_EDAD`, `ADULTO_MAYOR`, `TERCERA_EDAD`, `DISCAPACIDAD` y sus variantes `_50`. `ADULTO` y `NORMAL` pagan el 100 %. |

`quote` devuelve `{ base, surcharge, discount, total }` en dólares. Ejemplo con base 10 y recargo VIP de 25 %: un adulto en `TIP02` paga 12,50 y un adulto mayor en el mismo asiento paga 6,25.

## Confirmación del precio

El cliente envía el precio que vio (`PRE_FIN_BOL`). `confirmQuote` lo compara con el precio recalculado en el servidor. Si la tarifa cambió entre la consulta y la confirmación, la API responde **409** con «La tarifa actual es $X. Actualiza la selección y confirma el nuevo precio.» y no registra la venta. Así el oficinista nunca cobra un precio desactualizado.

## Verificación

1. Configurar una frecuencia con `TAR_BAS_FRE = 10`.
2. En la selección de asientos del pasajero, un asiento normal muestra «base 10.00 + recargo 0.00 = $10.00». Al elegir «Niño / Menor (50%)» el precio individual baja a 5,00.
3. En ventanilla, el mismo asiento muestra el mismo precio. Con «descuento preferencial 50%» aparece el desglose.
4. Cambiar la tarifa base de la frecuencia mientras el oficinista tiene el asiento abierto y confirmar: la venta se rechaza con 409 y el nuevo precio.

## Pruebas

```powershell
node --test
```

`test/passenger-fare.test.cjs` cubre los totales por tipo de asiento y categoría, el redondeo de tarifas con centavos, el rechazo de tarifas o categorías no válidas y la confirmación del precio. También se ajustaron `public-cooperativa`, `rfc-000080-oficinista-reservas` y `worker-passenger` al nuevo cálculo.

## Reversión

Revertir el merge de la RFC (PR #74). No hay cambios de base de datos que deshacer. Para quitar solo el recargo VIP sin revertir el código, basta con dejar `VIP_SURCHARGE_PERCENT` en 0.
