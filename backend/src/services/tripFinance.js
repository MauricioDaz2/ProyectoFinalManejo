const { randomInt } = require('node:crypto');
const { sql, conectarBD } = require('../config/db');
const trip = require('./tripOperations');
const cc = require('./frequencyControl');
const fare = require('./passengerFare');
const { fail, norm } = require('./tripRules');

const categories = ['COMBUSTIBLE', 'ALIMENTACION', 'PEAJE', 'HOSPEDAJE', 'OTROS'];
const paid = "UPPER(LTRIM(RTRIM(EST_BOL))) IN ('OK','PAGADO','EMITIDO','CONFIRMADO','USADO')";
const request = (db, id) => new sql.Request(db).input('hoja', sql.VarChar(5), id);

function money(value) {
    const text = String(value ?? '');
    if (!/^\d{1,8}(\.\d{1,2})?$/.test(text)) throw fail(400, 'Introduce un importe válido.');
    return Math.round(Number(text) * 100);
}

function operation(value) {
    if (typeof value !== 'string' || !/^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value)) {
        throw fail(400, 'Identificador de operación inválido.');
    }
    return value;
}

async function active(db, user, id, lock = false) {
    if (lock) await trip.actor(db, user);
    const h = id ? await trip.sheet(db, user, id, lock) : (await trip.sheets(db, user)).find(h => norm(h.EST_VIA_HOJ) === 'EN CURSO');
    if (!h || norm(h.EST_VIA_HOJ) !== 'EN CURSO') throw fail(409, 'No tienes un viaje en curso.');
    return h;
}

async function quote(db, h) {
    const route = await trip.stops(db, h);
    const origin = route[h.PARADA_ACTUAL ?? 0];
    const destinations = route.filter(p => p.COMERCIAL && p.ORDEN > origin?.ORDEN && p.NOMBRE.length <= 20);
    const { recordset: [schema] } = await new sql.Request(db).query(`
        SELECT COL_LENGTH('dbo.BUSES','PLANTILLA_JSON') AS plantilla,
               COL_LENGTH('dbo.ASIENTOS_BUS','FIL_ASI') AS coordenadas;`);
    const coordinates = schema.coordenadas ? 'A.FIL_ASI,A.COL_ASI,A.UBI_ASI' : 'NULL AS FIL_ASI,NULL AS COL_ASI,NULL AS UBI_ASI';
    const result = await request(db, h.ID_HOJ).query(`
        SELECT F.TAR_BAS_FRE, ${schema.plantilla ? 'B.PLANTILLA_JSON' : 'NULL AS PLANTILLA_JSON'}
        FROM dbo.HOJAS_RUTAS H JOIN dbo.FRECUENCIAS F ON F.ID_FRE=H.ID_FRE_PER
        JOIN dbo.BUSES B ON B.ID_BUS=${cc.effectiveBus()} WHERE H.ID_HOJ=@hoja;
        SELECT A.ID_ASI,A.PIS_ASI,A.ID_TIP_PER,A.REC_PERS_ASI,${coordinates},S.NOM_TIP,S.PRE_TIP,
               CONVERT(bit, CASE WHEN ocupacion.ESTADO_ASIENTO IS NULL THEN 1 ELSE 0 END) AS libre,
               COALESCE(ocupacion.ESTADO_ASIENTO,'LIBRE') AS ESTADO_ASIENTO
        FROM dbo.HOJAS_RUTAS H JOIN dbo.ASIENTOS_BUS A ON A.ID_BUS_PER=${cc.effectiveBus()}
        LEFT JOIN dbo.TIPOS_ASIENTOS S ON S.ID_TIP=A.ID_TIP_PER
        OUTER APPLY (
            SELECT TOP (1) CASE WHEN UPPER(LTRIM(RTRIM(T.EST_BOL))) IN ('RESERVADO','PENDIENTE')
                THEN 'RESERVADO' ELSE 'OCUPADO' END AS ESTADO_ASIENTO
            FROM dbo.BOLETOS T WHERE T.ID_HOJ_PER=@hoja AND T.ID_ASI_PER=A.ID_ASI
              AND ${cc.activeSeatTicket('T')}
            ORDER BY CASE WHEN UPPER(LTRIM(RTRIM(T.EST_BOL))) IN ('RESERVADO','PENDIENTE') THEN 1 ELSE 0 END
        ) ocupacion
        WHERE H.ID_HOJ=@hoja ORDER BY A.PIS_ASI,FIL_ASI,COL_ASI,A.ID_ASI;`);
    const { TAR_BAS_FRE: price, PLANTILLA_JSON: raw } = result.recordsets[0][0];
    let plantilla = null;
    try {
        const layout = JSON.parse(raw);
        if (Array.isArray(layout?.pisos)) plantilla = layout;
    } catch {
        // Las unidades con diseños antiguos conservan el mapa de asientos registrados.
    }
    const available = Boolean(origin?.COMERCIAL && origin.NOMBRE.length <= 20 && destinations.length && price > 0);
    return { id: h.ID_HOJ, origen: origin?.NOMBRE, destinos: destinations, precio: price, disponible: available,
        motivo: available ? null : !origin?.COMERCIAL ? 'La parada actual no admite ventas.'
            : !destinations.length ? 'No hay destinos comerciales después de la parada actual.'
            : 'La frecuencia necesita una tarifa base válida.',
        viaje: { bus: h.NUM_BUS, placa: h.PLA_BUS, origen: h.CIU_ORI_FRE, destino: h.CIU_DES_FRE, salida: h.SALIDA_PLAN_UTC },
        conParadas: route.length > 2, plantilla, asientos: result.recordsets[1].map(seat => ({
            ...seat, precio: price > 0 ? fare.quote(price, ['TIP02','TIP03'].includes(seat.ID_TIP_PER)
                ? seat.ID_TIP_PER : 'TIP01', undefined, undefined, seat.REC_PERS_ASI).total : null
        })) };
}

async function current(user, id) {
    const db = await conectarBD();
    const h = id ? await trip.sheet(db, user, id)
        : (await trip.sheets(db, user)).find(hoja => norm(hoja.EST_VIA_HOJ) === 'EN CURSO');
    if (h && ['PROGRAMADO','PROGRAMADA'].includes(norm(h.EST_VIA_HOJ))) {
        const map = await quote(db, h);
        return { ...map, disponible: false, permitePrepararCobro: map.disponible, motivo: map.motivo || (user.rolId === 'R006'
            ? 'Inicia el viaje para habilitar la venta. Puedes consultar el mapa de asientos.'
            : 'El chofer debe iniciar el viaje para habilitar la venta. Puedes consultar el mapa de asientos.') };
    }
    if (!h || norm(h.EST_VIA_HOJ) !== 'EN CURSO') {
        return { id: h?.ID_HOJ ?? null, disponible: false, destinos: [], asientos: [], precio: null,
            motivo: h ? 'La venta a bordo se habilita cuando este viaje está en curso.' : 'No tienes ningún viaje en curso.' };
    }
    const map = await quote(db, h);
    if (user.rolId === 'R006' && map.conParadas) {
        map.cronometros = (await request(db,h.ID_HOJ).input('actor',sql.VarChar(10),user.id).query(`
            IF OBJECT_ID('dbo.HOJA_TRAMOS_CRONOMETRADOS','U') IS NOT NULL
            SELECT B.ID_ASI_PER AS asiento, C.INICIO_UTC AS inicio, C.FIN_UTC AS fin, C.PRECIO_CENT AS centavos
            FROM dbo.HOJA_TRAMOS_CRONOMETRADOS C JOIN dbo.BOLETOS B ON B.ID_BOL=C.ID_BOL
            WHERE B.ID_HOJ_PER=@hoja AND C.ID_CHO=@actor AND B.EST_BOL='RESERVADO';`)).recordset || [];
    }
    return map;
}

function timedPrice(base, surcharge, elapsed, planned) {
    if (!Number.isFinite(elapsed) || !Number.isFinite(planned) || elapsed <= 0 || planned <= 0) {
        throw fail(409, 'La duración registrada aún no permite calcular la tarifa.');
    }
    return Math.max(1, Math.round(base * elapsed / planned)) + surcharge;
}

async function timed(user,id,body) {
    if (user.rolId !== 'R006') throw fail(403,'Esta operación corresponde al chofer.');
    const { accion, asiento } = body || {};
    if (!['iniciar','finalizar','cobrar'].includes(accion) || typeof asiento !== 'string' || !/^[A-Z0-9_-]{1,5}$/.test(asiento)) {
        throw fail(400,'Selecciona un asiento y una operación válida.');
    }
    return trip.transaction(async db => {
        await cc.lock(db);
        const h = await active(db,user,id,true);
        const scope = () => request(db,h.ID_HOJ).input('actor',sql.VarChar(10),user.id).input('seat',sql.VarChar(5),asiento);
        const timer = (await scope().query(`
            SELECT TOP (1) B.ID_BOL, B.EST_BOL, C.INICIO_UTC, C.FIN_UTC, C.PRECIO_CENT,
                   C.BASE_CENT,C.RECARGO_CENT,C.PREVISTO_MS, SYSUTCDATETIME() AS AHORA
            FROM dbo.HOJA_TRAMOS_CRONOMETRADOS C WITH (UPDLOCK,HOLDLOCK)
            JOIN dbo.BOLETOS B ON B.ID_BOL=C.ID_BOL
            WHERE B.ID_HOJ_PER=@hoja AND B.ID_ASI_PER=@seat AND C.ID_CHO=@actor
              AND B.EST_BOL IN ('RESERVADO','PAGADO')
            ORDER BY C.INICIO_UTC DESC;`)).recordset[0];
        if (accion === 'iniciar') {
            if (timer) return { asiento, inicio: timer.INICIO_UTC };
            const q = await quote(db,h);
            const destino = q.destinos.find(p=>p.ORDEN===body.destino);
            const unidad = q.asientos.find(a=>a.ID_ASI===asiento&&a.libre);
            const previsto = +new Date(h.LLEGADA_PLAN_UTC)-+new Date(h.SALIDA_PLAN_UTC);
            if (!q.conParadas || !q.disponible || !destino || !unidad || !(previsto > 0)) {
                throw fail(409,'El tramo necesita un asiento libre, destino autorizado y horario previsto.');
            }
            let boleto;
            for (let intento=0; intento<10 && !boleto; intento++) {
                const codigo = 'V'+randomInt(36 ** 4).toString(36).toUpperCase().padStart(4,'0');
                const resultado = await scope().input('id',sql.VarChar(5),codigo)
                    .input('origen',sql.VarChar(20),q.origen).input('destino',sql.VarChar(20),destino.NOMBRE)
                    .input('base',sql.Int,money(q.precio)).input('recargo',sql.Int,money(unidad.REC_PERS_ASI || 0))
                    .input('previsto',sql.BigInt,previsto).query(`
                    IF NOT EXISTS (SELECT 1 FROM dbo.BOLETOS WITH (UPDLOCK,HOLDLOCK) WHERE ID_BOL=@id)
                    BEGIN
                        INSERT dbo.BOLETOS (ID_BOL,ORI_TRA_BOL,DES_TRA_BOL,PRE_FIN_BOL,MET_PAG_BOL,EST_BOL,COD_QR_BOL,FEC_COM_BOL,ID_HOJ_PER,ID_ASI_PER)
                        VALUES (@id,@origen,@destino,0,'EFECTIVO','RESERVADO',@id,${cc.today},@hoja,@seat);
                        INSERT dbo.HOJA_TRAMOS_CRONOMETRADOS(ID_BOL,ID_CHO,BASE_CENT,RECARGO_CENT,PREVISTO_MS)
                        OUTPUT inserted.INICIO_UTC AS inicio VALUES (@id,@actor,@base,@recargo,@previsto);
                    END;`);
                boleto = resultado.recordset?.[0];
            }
            if (!boleto) throw fail(409,'No se pudo reservar el asiento.');
            return { asiento, ...boleto };
        }
        if (!timer) throw fail(404,'El asiento no tiene un tramo cronometrado.');
        if (accion === 'finalizar') {
            if (timer.FIN_UTC) return { asiento, precio:Number(timer.PRECIO_CENT)/100, fin:timer.FIN_UTC,
                segundos:Math.floor((+timer.FIN_UTC-+timer.INICIO_UTC)/1000) };
            const precio = timedPrice(timer.BASE_CENT,timer.RECARGO_CENT,+timer.AHORA-+timer.INICIO_UTC,Number(timer.PREVISTO_MS));
            await scope().input('id',sql.VarChar(5),timer.ID_BOL).input('fin',sql.DateTime2,timer.AHORA)
                .input('centavos',sql.BigInt,precio)
                .query('UPDATE dbo.HOJA_TRAMOS_CRONOMETRADOS SET FIN_UTC=@fin, PRECIO_CENT=@centavos WHERE ID_BOL=@id');
            return { asiento, precio:precio/100, fin:timer.AHORA, segundos:Math.floor((+timer.AHORA-+timer.INICIO_UTC)/1000) };
        }
        if (!timer.FIN_UTC) throw fail(409,'Finaliza el tramo antes de cobrar.');
        if (timer.EST_BOL === 'PAGADO') {
            const { recordset:[venta] } = await scope().input('id',sql.VarChar(5),timer.ID_BOL)
                .query('SELECT ID_BOL AS boleto,VUELTO AS vuelto FROM dbo.HOJA_VENTAS_BORDO WHERE ID_BOL=@id');
            return { ...venta, precio:Number(timer.PRECIO_CENT)/100 };
        }
        const cash = money(body.efectivo), precio = Number(timer.PRECIO_CENT);
        if (cash < precio) throw fail(400,'El efectivo recibido es inferior a la tarifa.');
        const vuelto = (cash-precio)/100;
        await scope().input('id',sql.VarChar(5),timer.ID_BOL).input('precio',sql.Decimal(20,2),precio/100)
            .input('cash',sql.Decimal(20,2),cash/100).input('vuelto',sql.Decimal(20,2),vuelto).query(`
            UPDATE dbo.BOLETOS SET EST_BOL='PAGADO',PRE_FIN_BOL=@precio WHERE ID_BOL=@id AND EST_BOL='RESERVADO';
            INSERT dbo.HOJA_VENTAS_BORDO(ID_OPERACION,ID_BOL,ID_USU,EFECTIVO,VUELTO)
            VALUES(NEWID(),@id,@actor,@cash,@vuelto);`);
        return { boleto:timer.ID_BOL, precio:precio/100, vuelto };
    });
}

async function sell(user, id, body) {
    const cash = money(body.efectivo);
    const enteredPrice = body.precio == null ? null : money(body.precio);
    if (enteredPrice !== null && enteredPrice <= 0) throw fail(400, 'Introduce una tarifa mayor a cero.');
    const token = operation(body.operacion);
    return trip.transaction(async db => {
        await cc.lock(db);
        const h = await active(db, user, id, true);
        const sale = request(db, h.ID_HOJ).input('token', sql.UniqueIdentifier, token);
        const prior = (await sale.query(`
            SELECT V.ID_BOL boleto, V.VUELTO vuelto, T.PRE_FIN_BOL precio, T.ID_ASI_PER asiento,
                   T.ID_HOJ_PER hoja, V.ID_USU actor, V.EFECTIVO efectivo
            FROM dbo.HOJA_VENTAS_BORDO V JOIN dbo.BOLETOS T ON T.ID_BOL=V.ID_BOL WHERE V.ID_OPERACION=@token`)).recordset[0];
        if (prior) {
            if (prior.hoja !== h.ID_HOJ || prior.actor !== user.id || prior.asiento !== body.asiento || money(prior.efectivo) !== cash
                || (enteredPrice !== null && money(prior.precio) !== enteredPrice)) {
                throw fail(409, 'Identificador de venta en uso.');
            }
            return { boleto: prior.boleto, vuelto: prior.vuelto, precio: prior.precio };
        }

        const q = await quote(db, h);
        if (!q.disponible) throw fail(409, q.motivo);
        const destination = q.destinos.find(p => p.ORDEN === body.destino);
        if (!destination) throw fail(400, 'Selecciona un destino posterior autorizado.');
        const selected = q.asientos.find(a => a.ID_ASI === body.asiento && a.libre);
        if (!selected) throw fail(409, 'El asiento ya no está disponible.');
        if (enteredPrice !== null && (user.rolId !== 'R006' || !q.conParadas)) throw fail(403, 'Solo el chofer puede ingresar la tarifa de un viaje con paradas.');
        const price = enteredPrice ?? money(selected.precio.toFixed(2));
        if (cash < price) throw fail(400, 'El efectivo recibido es inferior a la tarifa.');

        for (let attempt = 0; attempt < 10; attempt++) {
            const ticket = 'V' + randomInt(36 ** 4).toString(36).toUpperCase().padStart(4, '0');
            const inserted = await request(db, h.ID_HOJ)
                .input('ticket', sql.VarChar(5), ticket).input('token', sql.UniqueIdentifier, token)
                .input('seat', sql.VarChar(5), body.asiento).input('actor', sql.VarChar(10), user.id)
                .input('origin', sql.VarChar(20), q.origen).input('destination', sql.VarChar(20), destination.NOMBRE)
                .input('price', sql.Decimal(10,2), price / 100).input('cash', sql.Decimal(10,2), cash / 100)
                .input('change', sql.Decimal(10,2), (cash-price) / 100)
                .input('controller', sql.VarChar(10), user.rolId === 'R004' ? user.id : null)
                .query(`
                    IF NOT EXISTS (SELECT 1 FROM dbo.BOLETOS WITH (UPDLOCK,HOLDLOCK) WHERE ID_BOL=@ticket)
                    BEGIN
                        INSERT dbo.BOLETOS (ID_BOL,ORI_TRA_BOL,DES_TRA_BOL,PRE_FIN_BOL,MET_PAG_BOL,EST_BOL,COD_QR_BOL,FEC_COM_BOL,ID_HOJ_PER,ID_ASI_PER,ID_USU_CON)
                        VALUES (@ticket,@origin,@destination,@price,'EFECTIVO','PAGADO',@ticket,${cc.today},@hoja,@seat,@controller);
                        INSERT dbo.HOJA_VENTAS_BORDO (ID_OPERACION,ID_BOL,ID_USU,EFECTIVO,VUELTO)
                        VALUES (@token,@ticket,@actor,@cash,@change);
                        SELECT @ticket AS boleto;
                    END;`);
            if (inserted.recordset?.length) return { boleto: ticket, precio: price / 100, vuelto: (cash-price) / 100 };
        }
        throw fail(409, 'No se pudo asignar un código. Reintenta la venta.');
    });
}

async function report(user, id) {
    const db = await conectarBD();
    await trip.sheet(db, user, id);
    const { recordsets } = await request(db, id).query(`
        SELECT COUNT(*) AS vendidos, COUNT(CASE WHEN UPPER(LTRIM(RTRIM(EST_BOL)))='USADO'
            OR E.abordo=1
            THEN 1 END) AS abordados, COALESCE(SUM(PRE_FIN_BOL),0) AS ingresos,
            (SELECT COALESCE(SUM(MONTO),0) FROM dbo.HOJA_GASTOS WHERE ID_HOJ=@hoja) AS gastos
        FROM dbo.BOLETOS T OUTER APPLY (SELECT TOP (1) 1 AS abordo FROM dbo.HOJA_EVENTOS E WHERE E.ID_HOJ=@hoja AND E.ID_BOL=T.ID_BOL AND E.TIPO='ABORDAJE') E WHERE ID_HOJ_PER=@hoja AND ${paid};
        SELECT ID_GAS,CATEGORIA,MONTO,DETALLE,FECHA_UTC FROM dbo.HOJA_GASTOS WHERE ID_HOJ=@hoja ORDER BY FECHA_UTC DESC;`);
    const totals = recordsets[0][0];
    return { ...totals, saldo: (Math.round(totals.ingresos * 100) - Math.round(totals.gastos * 100)) / 100, registros: recordsets[1] };
}

async function expense(user, id, body) {
    const amount = money(body.monto);
    const token = operation(body.operacion);
    const description = typeof body.detalle === 'string' ? body.detalle.trim() : '';
    if (!amount || !categories.includes(body.categoria) || description.length > 200) throw fail(400, 'Revisa los datos del gasto.');
    return trip.transaction(async db => {
        await active(db, user, id, true);
        const r = await request(db, id).input('token', sql.UniqueIdentifier, token).input('actor', sql.VarChar(10), user.id)
            .input('amount', sql.Decimal(10,2), amount / 100).input('category', sql.VarChar(15), body.categoria)
            .input('description', sql.NVarChar(200), description)
            .query(`
                IF NOT EXISTS (SELECT 1 FROM dbo.HOJA_GASTOS WITH (UPDLOCK,HOLDLOCK) WHERE ID_GAS=@token)
                    INSERT dbo.HOJA_GASTOS (ID_GAS,ID_HOJ,ID_USU,CATEGORIA,MONTO,DETALLE)
                    VALUES (@token,@hoja,@actor,@category,@amount,@description);
                SELECT ID_GAS FROM dbo.HOJA_GASTOS WHERE ID_GAS=@token AND ID_HOJ=@hoja AND ID_USU=@actor
                    AND CATEGORIA=@category AND MONTO=@amount AND DETALLE=@description;`);
        if (!r.recordset.length) throw fail(409, 'Identificador de gasto en uso.');
        return { id: token };
    });
}

module.exports = { current, sell, report, expense, timed, timedPrice };
