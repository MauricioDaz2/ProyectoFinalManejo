const test = require('node:test');
const assert = require('node:assert/strict');
const {passengers, matchPassengers, receiptType} = require('../backend/src/services/webCheckout');
const adult = {asiento:'A001', nombre:'Persona de prueba', documento:'extranjero', cedula:'guest01', tipo:'ADULTO'};

test('los viajeros tienen asiento, documento válido, nombre y categoría independientes', () => {
    assert.equal(passengers([adult])[0].cedula, 'GUEST01');
    for (const changes of [{nombre:' '}, {cedula:'x'}, {documento:'cedula',cedula:'123456789'}, {tipo:'OTRA'}, {asiento:''}]) {
        assert.throws(() => passengers([{...adult, ...changes}]), {status:400});
    }
    assert.throws(() => passengers([adult, {...adult,asiento:'A002'}]), {status:400});
    assert.throws(() => passengers([adult, {...adult,cedula:'GUEST02'}]), {status:400});
    assert.equal(passengers([adult, {...adult, asiento:'A002', cedula:'GUEST02', tipo:'NINO'}]).length, 2);
});

test('la compra web admite cédulas de diez dígitos sin aplicar el dígito de control', () => {
    const rows = [{...adult, documento:'cedula', cedula:'1234567890'},
        {...adult, asiento:'A002', documento:'cedula', cedula:'1234567891'}];
    assert.deepEqual(passengers(rows).map(row=>row.cedula), ['1234567890','1234567891']);
});

test('el comprobante requiere una firma admitida', () => {
    assert.equal(receiptType(Buffer.from('%PDF-1.4')), 'pdf');
    assert.equal(receiptType(Buffer.from('89504e470d0a1a0a','hex')), 'png');
    assert.throws(() => receiptType(Buffer.from('incorrecto')), {status:400});
});

test('la revisión de varios boletos vincula cada pasajero por asiento aunque cambie el orden', () => {
    const segundo = { ...adult, asiento: 'A002', cedula: 'GUEST02' };
    const rows = passengers([segundo, adult]);
    const tickets = [{ ticket: 'R0001', asiento: 'A001' }, { ticket: 'R0002', asiento: 'A002' }];
    assert.deepEqual(matchPassengers(['R0001', 'R0002'], tickets, rows).map(row => row.cedula), ['GUEST01', 'GUEST02']);
    assert.throws(() => matchPassengers(['R0001', 'R0002'], tickets, [rows[0]]), { status: 400 });
});
