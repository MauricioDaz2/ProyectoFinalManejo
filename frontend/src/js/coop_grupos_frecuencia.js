(() => {
  'use strict';
  const panel = document.getElementById('rotacionApp');
  if (!panel) return;
  const form = panel.querySelector('form');
  const frequency = form.elements.frecuencia;
  const group = form.elements.grupo;
  const buses = form.elements.buses;
  const status = panel.querySelector('[role=status]');
  const table = panel.querySelector('tbody');
  let frequencies = [];
  let groups = [];
  let fleet = [];
  let request = 0;
  const label = row => [row.CIU_ORI_FRE, row.CIU_DES_FRE].join(' → ');

  function loadBusOptions(previous = []) {
    const selected = frequencies.find(row => row.ID_FRE === frequency.value);
    const eligible = fleet.filter(bus => selected && (!selected.ID_CAT_OP || bus.ID_CAT === selected.ID_CAT_OP)
      && (!bus.ID_GRU || String(bus.ID_GRU) === group.value));
    buses.replaceChildren(...eligible.map(bus => new Option(bus.NUM_BUS + ' · ' + bus.PLA_BUS, bus.ID_BUS)));
    for (const option of buses.options) option.selected = previous.includes(option.value);
  }

  function render() {
    table.replaceChildren();
    for (const row of frequencies) {
      const line = table.insertRow();
      const existing = groups.filter(item => item.ID_FRE_PER === row.ID_FRE);
      line.insertCell().textContent = label(row);
      line.insertCell().textContent = row.HORA_SAL_FRE?.slice(0, 5) || '—';
      line.insertCell().textContent = existing.map(item => item.NOMBRE).join(', ') || '—';
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn btn-secondary btn-sm';
      button.textContent = 'Crear grupo';
      button.disabled = String(row.EST_RES) !== '1';
      button.addEventListener('click', () => {
        group.value = '';
        form.elements.nombre.value = '';
        frequency.value = row.ID_FRE;
        loadBusOptions();
        form.elements.nombre.focus();
      });
      line.insertCell().append(button);
    }
    if (!frequencies.length) {
      const cell = table.insertRow().insertCell();
      cell.colSpan = 4;
      cell.textContent = 'Todavía no hay frecuencias.';
    }
    const previous = frequency.value;
    frequency.replaceChildren(new Option('Selecciona una frecuencia', ''), ...frequencies
      .filter(row => String(row.EST_RES) === '1').map(row => new Option(label(row), row.ID_FRE)));
    frequency.value = frequencies.some(row => row.ID_FRE === previous && String(row.EST_RES) === '1') ? previous : '';
    const groupId = group.value;
    group.replaceChildren(new Option('Nuevo grupo', ''), ...groups.map(row => new Option(row.NOMBRE, row.ID_GRU)));
    group.value = groups.some(row => String(row.ID_GRU) === groupId) ? groupId : '';
    loadBusOptions([...buses.selectedOptions].map(option => option.value));
  }

  async function refresh() {
    const version = ++request;
    try {
      const [catalog, data] = await Promise.all([App.api('/coop/frecuencias'), App.api('/coop/grupos-programacion')]);
      if (version !== request) return;
      frequencies = catalog.frecuencias || [];
      groups = data.grupos.filter(row => row.TIPO === 'BUS');
      fleet = data.flota;
      render();
    } catch (error) {
      if (version === request) status.textContent = error.message;
    }
  }

  group.addEventListener('change', () => {
    const selected = groups.find(item => String(item.ID_GRU) === group.value);
    form.elements.nombre.value = selected?.NOMBRE || '';
    frequency.value = selected?.ID_FRE_PER || '';
    loadBusOptions(selected?.miembros);
  });
  frequency.addEventListener('change', () => loadBusOptions([...buses.selectedOptions].map(option => option.value)));
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const miembros = [...buses.selectedOptions].map(option => option.value);
    if (miembros.length !== 4) {
      status.textContent = 'Selecciona cuatro buses distintos.';
      return;
    }
    const button = form.querySelector('[type=submit]');
    button.disabled = true;
    try {
      const saved = await App.api('/coop/grupos-programacion', {
        method: 'POST',
        body: { tipo: 'BUS', id: group.value || null, nombre: form.elements.nombre.value, frecuencia: frequency.value, miembros }
      });
      status.textContent = 'Grupo guardado.';
      await refresh();
      group.value = String(saved.id);
      group.dispatchEvent(new Event('change'));
    } catch (error) {
      status.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });
  document.getElementById('tabRotacion').addEventListener('click', refresh);
  window.addEventListener('coop:frecuencias-updated', refresh);
})();
