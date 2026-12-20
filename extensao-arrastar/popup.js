'use strict';
(function () {
  const $ = (id) => document.getElementById(id);
  const mostra = (id, on) => $(id).classList.toggle('esconde', !on);
  function status(cls, txt, det) { $('st').className = 'st ' + (cls || ''); $('stT').textContent = txt; $('det').textContent = det || ''; }

  async function atualiza(forcar) {
    const a = await chrome.runtime.sendMessage({ dudu: 'estado' }).catch(() => null);
    if (!a || !a.ok) { status('er', 'Du-Du fechado', (a && a.msg) || 'Abra o Du-Du e tente de novo.'); mostra('conectar', false); mostra('atualizar', false); return; }
    if (!a.pareado) { status('', 'Du-Du encontrado', 'Falta conectar: clique abaixo e confirme no Du-Du (vai aparecer uma janela de permissão).'); mostra('conectar', true); mostra('atualizar', false); return; }
    const d = await chrome.runtime.sendMessage({ dudu: 'destinos', forcar: !!forcar }).catch(() => null);
    mostra('conectar', false); mostra('atualizar', true);
    if (!d || !d.ok) { status('er', 'Conectado, mas sem pastas', (d && d.msg) || ''); return; }
    const ng = d.galeria.length, ne = d.eagle && d.eagle.online ? d.eagle.pastas.length : 0;
    status('ok', 'Conectado ao Du-Du', ng + (ng === 1 ? ' pasta da Galeria' : ' pastas da Galeria') + (d.eagle && d.eagle.online ? ' · ' + ne + (ne === 1 ? ' pasta do Eagle' : ' pastas do Eagle') : ' · Eagle fechado'));
  }

  $('conectar').addEventListener('click', async () => {
    $('conectar').disabled = true; status('', 'Esperando você permitir no Du-Du…', 'Olhe a janela que abriu no Du-Du.');
    const r = await chrome.runtime.sendMessage({ dudu: 'parear' }).catch((e) => ({ ok: false, msg: String(e) }));
    $('conectar').disabled = false;
    if (!r || !r.ok) status('er', 'Não conectou', (r && r.msg) || ''); else atualiza(true);
  });
  $('atualizar').addEventListener('click', () => atualiza(true));
  chrome.storage.local.get('ligado').then((r) => { $('ligado').checked = r.ligado !== false; });
  $('ligado').addEventListener('change', () => chrome.storage.local.set({ ligado: $('ligado').checked }));
  chrome.storage.local.get('sons').then((r) => { $('sons').checked = r.sons !== false; });
  $('sons').addEventListener('change', () => chrome.storage.local.set({ sons: $('sons').checked }));
  atualiza(false);
})();
