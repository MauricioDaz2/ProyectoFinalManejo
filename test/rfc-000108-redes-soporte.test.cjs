const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const profileContent = require('../backend/src/services/profileContent');

test('profileContent incluye defaults y normalización válida de redesSociales y soporte', () => {
  const base = profileContent.defaults({ NOM_COP: 'Coop Prueba', TEL_COP: '032990000' });
  assert.deepEqual(base.redesSociales, { facebook: '', instagram: '', tiktok: '', x: '', whatsapp: '' });
  assert.deepEqual(base.soporte, { telefono: '', correo: '', horario: '', detalle: '' });

  const normalized = profileContent.normalize({
    ...base,
    redesSociales: {
      facebook: '  https://facebook.com/coopprueba  ',
      instagram: 'https://instagram.com/coopprueba',
      tiktok: 'https://www.tiktok.com/@coopprueba',
      x: 'https://x.com/coopprueba',
      whatsapp: ' +593 99 123 4567 '
    },
    soporte: {
      telefono: ' +593 3 299 1111 ',
      correo: ' soporte@coopprueba.ec ',
      horario: ' Lunes a domingo, 06:00 a 22:00 ',
      detalle: ' Asistencia para encomiendas y cambios. '
    }
  });

  assert.equal(normalized.redesSociales.facebook, 'https://facebook.com/coopprueba');
  assert.equal(normalized.redesSociales.whatsapp, '+593 99 123 4567');
  assert.equal(normalized.soporte.telefono, '+593 3 299 1111');
  assert.equal(normalized.soporte.correo, 'soporte@coopprueba.ec');
  assert.equal(normalized.soporte.horario, 'Lunes a domingo, 06:00 a 22:00');
  assert.equal(normalized.soporte.detalle, 'Asistencia para encomiendas y cambios.');

  const compat = profileContent.normalize({
    nombre: 'Compat',
    descripcion: '',
    mision: '',
    telefono: '',
    direccion: '',
    correo: '',
    principal: '#103971',
    secundario: '#ffb900',
    logo: null,
    portada: null,
    galeria: [],
    servicios: []
  });
  assert.deepEqual(compat.redesSociales, base.redesSociales);
  assert.deepEqual(compat.soporte, base.soporte);

  const pub = profileContent.publicData({ ID_COP: 'CP001' }, normalized, false);
  assert.deepEqual(pub.contenido.redesSociales, normalized.redesSociales);
  assert.deepEqual(pub.contenido.soporte, normalized.soporte);
});

test('profileContent rechaza URLs inseguras, campos extra y datos de soporte inválidos', () => {
  const base = profileContent.defaults({ NOM_COP: 'Coop Prueba' });
  assert.throws(() => profileContent.normalize({ ...base, redesSociales: { ...base.redesSociales, facebook: 'javascript:alert(1)' } }), /http/i);
  assert.throws(() => profileContent.normalize({ ...base, redesSociales: { ...base.redesSociales, instagram: 'data:text/html,xss' } }), /http/i);
  assert.throws(() => profileContent.normalize({ ...base, redesSociales: { ...base.redesSociales, whatsapp: 'abc' } }), /WhatsApp/i);
  assert.throws(() => profileContent.normalize({ ...base, redesSociales: { telegram: 'https://t.me/test' } }), /no permitidos/i);
  assert.throws(() => profileContent.normalize({ ...base, soporte: { ...base.soporte, correo: 'invalido' } }), /correo de soporte/i);
  assert.throws(() => profileContent.normalize({ ...base, soporte: { ...base.soporte, telefono: 'abc' } }), /teléfono de soporte/i);
  assert.throws(() => profileContent.normalize({ ...base, soporte: { extra: 'x' } }), /no permitidos/i);
});

test('vista pública renderiza redes sociales seguras y sección de soporte o las oculta si están vacías', async () => {
  function runPublic(contenido) {
    const all = new Map();
    const create = (tag = 'div') => ({
      tagName: tag, textContent: '', innerHTML: '', value: '', children: [], events: {}, hidden: false,
      classList: { add() {}, remove() {}, toggle() { return true; } },
      addEventListener(name, cb) { this.events[name] = cb; }, setAttribute() {},
      replaceChildren(...children) { this.children = children; }, append(...children) { this.children.push(...children); },
      querySelectorAll() { return []; }, reportValidity() { return true; }
    });
    const get = (id) => { if (!all.has(id)) all.set(id, create()); return all.get(id); };
    const doc = { getElementById: get, querySelector: get, documentElement: { style: { setProperty() {} } }, querySelectorAll: () => [], createElement: create, addEventListener() {} };
    vm.runInNewContext(fs.readFileSync('frontend/src/js/public_cooperativa.js', 'utf8'), {
      document: doc, location: { search: '?id=CP001' }, window: {}, URL, URLSearchParams, Date, Intl, AbortSignal,
      Image: class { set src(v) { this.url = v; } }, Option: class { constructor(l, v) { this.value = v; } },
      fetch: async (url) => {
        const data = url.includes('/public/cooperativas/')
          ? { cooperativa: { ID_COP: 'CP001', NOM_COP: 'Coop Prueba', TEL_COP: '032990000', DIR_COP: 'Av. Principal' }, fotos: [], contenido }
          : url.includes('/rutas?') ? { rutas: [] } : { salidas: [] };
        return { ok: true, status: 200, json: async () => ({ success: true, ...data }) };
      }
    });
    return new Promise((resolve) => setImmediate(() => resolve({ get })));
  }

  const withData = await runPublic({
    principal: '#103971', secundario: '#ffb900', descripcion: '', mision: '', correo: '', servicios: [], portada: null,
    redesSociales: { facebook: 'https://facebook.com/coop', instagram: 'javascript:alert(1)', whatsapp: '+593 99 123 4567' },
    soporte: { telefono: '+593 3 299 1111', correo: 'ayuda@coop.ec', horario: '24/7', detalle: 'Atención continua.' }
  });
  assert.equal(withData.get('contactSocialBox').hidden, false);
  const links = withData.get('contactSocialLinks').children;
  assert.equal(links.length, 2);
  assert.equal(links[0].href, 'https://facebook.com/coop');
  assert.equal(links[0].rel, 'noopener noreferrer');
  assert.equal(links[0].target, '_blank');
  assert.equal(links[1].href, 'https://wa.me/593991234567');
  assert.equal(links[1].rel, 'noopener noreferrer');
  assert.equal(withData.get('soporte').hidden, false);
  assert.equal(withData.get('navSupport').hidden, false);
  assert.equal(withData.get('supportPhone').children[0].href, 'tel:+59332991111');
  assert.equal(withData.get('supportEmail').children[0].href, 'mailto:ayuda@coop.ec');
  assert.equal(withData.get('supportSchedule').textContent, '24/7');

  const withoutData = await runPublic({
    principal: '#103971', secundario: '#ffb900', descripcion: '', mision: '', correo: '', servicios: [], portada: null
  });
  assert.equal(withoutData.get('contactSocialBox').hidden, true);
  assert.equal(withoutData.get('soporte').hidden, true);
  assert.equal(withoutData.get('navSupport').hidden, true);
});

test('personalizar.html y cooperativa.html contienen los controles de redes y soporte', () => {
  const editorHtml = fs.readFileSync('frontend/src/views/cooperativa/personalizar.html', 'utf8');
  for (const id of ['socialFacebook', 'socialInstagram', 'socialTiktok', 'socialX', 'socialWhatsapp', 'soporteTelefono', 'soporteCorreo', 'soporteHorario', 'soporteDetalle']) {
    assert.ok(editorHtml.includes(`id="${id}"`), `Falta id="${id}" en personalizar.html`);
  }
  const publicHtml = fs.readFileSync('frontend/src/views/public/cooperativa.html', 'utf8');
  for (const id of ['navSupport', 'contactSocialBox', 'contactSocialLinks', 'soporte', 'supportTitle', 'supportDetail', 'supportPhoneRow', 'supportPhone', 'supportEmailRow', 'supportEmail', 'supportScheduleRow', 'supportSchedule']) {
    assert.ok(publicHtml.includes(`id="${id}"`), `Falta id="${id}" en cooperativa.html`);
  }
});
