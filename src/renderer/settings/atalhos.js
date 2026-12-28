/* Configurações → Atalhos (27/12): troca os atalhos da barra, do Lembretes, da voz e da roda (features/atalhos.js). */
(function () {
  var box = document.getElementById('atalhosLista'), msg = document.getElementById('atalhosMsg');
  var A = window.api && window.api.atalhos;
  if (!box || !A) return;
  var ITENS = [['barra', 'Abrir a barra', false], ['notas', 'Abrir os Lembretes', true], ['voz', 'Falar com o Du-Du (aperta e fala)', true], ['roda', 'Roda de programas', true]];
  var BONITO = function (a) { return a ? a.replace(/Control/g, 'Ctrl').replace(/\+/g, ' + ') : 'desligado'; };
  var gravando = null;
  function tecla(e) {
    var k = e.key;
    if (/^[a-z]$/i.test(k)) return k.toUpperCase();
    if (/^[0-9]$/.test(k)) return k;
    if (/^F([1-9]|1\d|2[0-4])$/.test(k)) return k;
    var m = { ' ': 'Space', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Tab: 'Tab', Backspace: 'Backspace', Delete: 'Delete', Insert: 'Insert', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown', '+': 'Plus', '-': 'Minus' };
    return m[k] || (e.code && /^Key[A-Z]$/.test(e.code) ? e.code.slice(3) : (e.code && /^Digit\d$/.test(e.code) ? e.code.slice(5) : null));
  }
  function desenha(at) {
    box.textContent = '';
    ITENS.forEach(function (it) {
      var r = document.createElement('div'); r.className = 'at';
      var n = document.createElement('span'); n.textContent = it[1];
      var kb = document.createElement('kbd'); kb.textContent = BONITO(at[it[0]]);
      var bt = document.createElement('button'); bt.type = 'button'; bt.className = 'btn-secondary'; bt.textContent = 'Trocar';
      bt.onclick = function () { if (gravando) gravando.kb.classList.remove('grava'); gravando = { qual: it[0], kb: kb, antes: kb.textContent }; kb.classList.add('grava'); kb.textContent = 'aperte as teclas…'; msg.textContent = ''; };
      r.appendChild(n); r.appendChild(kb); r.appendChild(bt);
      if (it[2]) { var off = document.createElement('button'); off.type = 'button'; off.className = 'btn-secondary'; off.textContent = 'Desligar'; off.onclick = function () { troca(it[0], ''); }; r.appendChild(off); }
      box.appendChild(r);
    });
  }
  function troca(qual, novo) {
    A.trocar(qual, novo).then(function (r) { msg.textContent = (r && r.msg) || ''; if (r && r.atalhos) desenha(r.atalhos); else A.ler().then(desenha); }).catch(function () { msg.textContent = 'Não consegui trocar o atalho.'; });
  }
  document.addEventListener('keydown', function (e) {
    if (!gravando) return;
    e.preventDefault(); e.stopPropagation();
    if (e.key === 'Escape') { gravando.kb.classList.remove('grava'); gravando.kb.textContent = gravando.antes; gravando = null; return; }
    if (['Control', 'Alt', 'Shift', 'Meta'].indexOf(e.key) >= 0) return;   // espera a tecla de verdade
    var t = tecla(e); if (!t) { msg.textContent = 'Essa tecla não dá para usar.'; return; }
    var mods = []; if (e.ctrlKey) mods.push('Control'); if (e.altKey) mods.push('Alt'); if (e.shiftKey) mods.push('Shift'); if (e.metaKey) mods.push('Super');
    var g = gravando; gravando = null; g.kb.classList.remove('grava');
    troca(g.qual, mods.concat([t]).join('+'));
  }, true);
  A.ler().then(desenha).catch(function () { msg.textContent = 'Não consegui ler os atalhos.'; });
})();

/* Configurações → Roda de programas: os programas do PC da 2ª aba (até 8) */
(function () {
  var R = window.api && window.api.roda, box = document.getElementById('rodaPcLista'), sel = document.getElementById('rodaPcMap'), add = document.getElementById('rodaPcAdd');
  if (!R || !box || !R.pcLer) return;
  var L = [];
  function salva() { R.pcSalvar(L).then(function (l) { L = l || []; desenha(); }); }
  function desenha() {
    box.textContent = '';
    if (!L.length) { var v = document.createElement('p'); v.className = 'field-hint'; v.textContent = 'Nenhum ainda.'; box.appendChild(v); }
    L.forEach(function (x, i) {
      var r = document.createElement('div'); r.className = 'pc';
      var n = document.createElement('input'); n.type = 'text'; n.value = x.nome; n.maxLength = 40; n.title = 'Nome que aparece na roda'; n.onchange = function () { x.nome = n.value.trim() || x.nome; salva(); };
      var c = document.createElement('small'); c.textContent = x.caminho; c.title = x.caminho;
      var sobe = document.createElement('button'); sobe.type = 'button'; sobe.className = 'btn-secondary'; sobe.textContent = '↑'; sobe.title = 'Mais para o começo'; sobe.disabled = !i; sobe.onclick = function () { L.splice(i - 1, 0, L.splice(i, 1)[0]); salva(); };
      var tira = document.createElement('button'); tira.type = 'button'; tira.className = 'btn-secondary'; tira.textContent = 'Tirar'; tira.onclick = function () { L.splice(i, 1); salva(); };
      r.appendChild(n); r.appendChild(c); r.appendChild(sobe); r.appendChild(tira); box.appendChild(r);
    });
    add.disabled = L.length >= 8; sel.disabled = L.length >= 8;
  }
  add.onclick = function () { R.pcEscolher().then(function (p) { if (p && L.length < 8) { L.push({ caminho: p }); salva(); } }); };
  sel.onchange = function () { var o = sel.options[sel.selectedIndex]; if (o && o.value && L.length < 8) { L.push({ nome: o.textContent, caminho: o.value }); salva(); } sel.value = ''; };
  R.mapeados().then(function (m) { (m || []).forEach(function (x) { var o = document.createElement('option'); o.value = x.caminho; o.textContent = x.nome; sel.appendChild(o); }); }).catch(function () { /* esperado: sem programas mapeados */ });
  R.pcLer().then(function (l) { L = l || []; desenha(); });
})();

/* coluna antiga de programas ao lado da barra: desligada por padrão desde a roda (27/12); a caixa liga de novo */
(function () {
  var cx = document.getElementById('rodaDock');
  if (!cx || !window.api || !window.api.roda || !window.api.roda.dock) return;
  window.api.roda.dock().then(function (v) { cx.checked = !!v; }).catch(function () { /* esperado: versão sem a opção */ });
  cx.addEventListener('change', function () { window.api.roda.dock(cx.checked).catch(function () { /* esperado: janela fechando */ }); });
})();

/* Obsidian (27/12): escolher o vault, mandar tudo, trazer um quadro (.canvas) e abrir no Obsidian */
(function () {
  var O = window.api && window.api.obsidian, $ = function (id) { return document.getElementById(id); };
  if (!O || !$('obsSec')) return;
  var mostra = function (e, extra) {
    if (!e) return; $('obsVault').value = e.vault || $('obsVault').value; $('obsAuto').checked = !!e.auto;
    $('obsMsg').textContent = (extra || e.msg || '') + (e.ultima ? ' · Última vez: ' + new Date(e.ultima).toLocaleString('pt-BR') : '');
    ['obsMandar', 'obsPuxar', 'obsTrazer', 'obsAbrir', 'obsRest'].forEach(function (b) { if ($(b)) $(b).disabled = !e.ok; });
  };
  O.estado().then(function (e) { mostra(e); }).catch(function () { /* esperado: versão sem Obsidian */ });
  $('obsEscolher').onclick = function () { O.escolher().then(function (p) { if (p) { $('obsVault').value = p; O.definir(p).then(function (e) { mostra(e, e.msg); }); } }); };
  $('obsSalvar').onclick = function () { O.definir($('obsVault').value).then(function (e) { if (e && e.ok === false && !e.vault) { $('obsMsg').textContent = e.msg; return; } mostra(e, e.msg); }); };
  $('obsAuto').onchange = function () { O.auto($('obsAuto').checked).then(function (e) { mostra(e); }); };
  $('obsMandar').onclick = function () { $('obsMsg').textContent = 'Mandando…'; O.mandar().then(function (r) { O.estado().then(function (e) { mostra(e, r && r.msg); }); }); };
  $('obsTrazer').onclick = function () { O.trazer().then(function (r) { if (r && r.msg) $('obsMsg').textContent = r.msg; }); };
  $('obsAbrir').onclick = function () { O.abrir(); };
  if ($('obsRest') && O.instalarRest) $('obsRest').onclick = function () { var b = $('obsRest'); b.disabled = true; $('obsMsg').textContent = 'Baixando o Local REST API do GitHub…'; O.instalarRest().then(function (r) { b.disabled = false; $('obsMsg').textContent = (r && r.msg) || 'Pronto.'; }); };
  if ($('obsPuxar') && O.puxar) $('obsPuxar').onclick = function () { $('obsMsg').textContent = 'Trazendo…'; O.puxar().then(function (r) { $('obsMsg').textContent = (r && r.msg) || 'Pronto.'; }); };
})();

/* roda fixa no meio da tela (27/12) */
(function () {
  var cx = document.getElementById('rodaFixo');
  if (!cx || !window.api || !window.api.roda || !window.api.roda.fixo) return;
  window.api.roda.fixo().then(function (v) { cx.checked = !!v; }).catch(function () { /* esperado: versão sem a opção */ });
  cx.addEventListener('change', function () { window.api.roda.fixo(cx.checked).catch(function () { /* esperado: janela fechando */ }); });
})();

/* engrenagem solta ao lado da barra (27/12): as Configurações saíram da roda e viraram um botão à parte */
(function () {
  var cx = document.getElementById('rodaEng');
  if (!cx || !window.api || !window.api.roda || !window.api.roda.engrenagem) return;
  window.api.roda.engrenagem().then(function (v) { cx.checked = !!v; }).catch(function () { /* esperado: versão sem a opção */ });
  cx.addEventListener('change', function () { window.api.roda.engrenagem(cx.checked).catch(function () { /* esperado: janela fechando */ }); });
})();

/* ordem da 1ª aba da roda (programas do Du-Du) e "completar com os mais usados" — pedido do Lucas, 27/12 */
(function () {
  var box = document.getElementById('rodaOrdem'), R = window.api && window.api.roda;
  if (!box || !R || !R.todos) return;
  var NOMES = { galeria: '🖼️ Galeria', tarefas: '✅ Tarefas e projetos', mural: '✨ Mural', diario: '📔 Diário', leitor: '📖 Leitor', lembrete: '📝 Lembretes',
    spotify: '🎵 Spotify', ytmusic: '▶️ YT Music', config: '⚙️ Configurações', aparencia: '🎨 Aparência', modos: '🌓 Modos', animatrix: '🎬 Bancada de Animação', editor: '🎛️ Editor da barra', bancada: '🎬 Eizou (animação)', guardaroupa: '👕 Guarda-roupa do Du-Du' };
  var L = [];
  function salva() { R.ordem(L.filter(function (x) { return x.ativo; }).map(function (x) { return x.id; })).then(function (n) { L = n || L; desenha(); }).catch(function () { /* esperado: janela fechando */ }); }
  function desenha() {
    box.textContent = '';
    var nAtivos = L.filter(function (x) { return x.ativo; }).length;
    L.forEach(function (x, i) {
      var row = document.createElement('div'); row.className = 'ro' + (x.ativo ? '' : ' off');
      var cx = document.createElement('input'); cx.type = 'checkbox'; cx.checked = x.ativo; cx.disabled = !x.ativo && nAtivos >= 8;
      cx.title = cx.disabled ? 'Já tem 8; desmarque outro antes' : 'Mostrar na roda';
      cx.onchange = function () { x.ativo = cx.checked; L.sort(function (a, b) { return (b.ativo ? 1 : 0) - (a.ativo ? 1 : 0); }); salva(); };
      var nm = document.createElement('span'); nm.textContent = NOMES[x.id] || x.id;
      var up = document.createElement('button'); up.type = 'button'; up.className = 'btn-secondary'; up.textContent = '↑'; up.title = 'Subir'; up.disabled = !x.ativo || i === 0;
      up.onclick = function () { var t = L[i - 1]; L[i - 1] = x; L[i] = t; salva(); };
      var dn = document.createElement('button'); dn.type = 'button'; dn.className = 'btn-secondary'; dn.textContent = '↓'; dn.title = 'Descer'; dn.disabled = !x.ativo || !L[i + 1] || !L[i + 1].ativo;
      dn.onclick = function () { var t = L[i + 1]; L[i + 1] = x; L[i] = t; salva(); };
      row.appendChild(cx); row.appendChild(nm); row.appendChild(up); row.appendChild(dn); box.appendChild(row);
    });
  }
  R.todos().then(function (n) { L = n || []; desenha(); }).catch(function () { /* esperado: versão sem a roda */ });
  var au = document.getElementById('rodaPcAuto');
  if (au && R.pcAuto) {
    R.pcAuto().then(function (v) { au.checked = !!v; }).catch(function () { /* esperado: versão sem a opção */ });
    au.addEventListener('change', function () { R.pcAuto(au.checked).catch(function () { /* esperado: janela fechando */ }); });
  }
})();

/* Fase 0 parte 3: Desfazer mudanças — as versões anteriores dos dados, com "voltar para esta" */
(function () {
  var box = document.getElementById('histLista'), H = window.api && window.api.historico, mais = document.getElementById('histMais');
  if (!box || !H) return;
  var N = 8;
  function nome(rel) {
    var r = String(rel || '');
    if (/^murais\//.test(r)) return '✨ Mural (' + r.slice(7).replace(/\.json$/, '') + ')';
    if (/^galeria\//.test(r)) return '🖼️ Galeria (' + r.slice(8).replace(/\.json$/, '') + ')';
    if (/diario|diary/i.test(r)) return '📔 Diário (' + r.replace(/\.json$/, '') + ')';
    if (/lembrete|notas?\b/i.test(r)) return '📝 Lembretes (' + r.replace(/\.json$/, '') + ')';
    return '📄 ' + r.replace(/\.json$/, '');
  }
  function quando(t) { var d = new Date(t); return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) + ' ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }); }
  function desenha() {
    H.lista().then(function (L) {
      box.textContent = '';
      if (!L || !L.length) { var v = document.createElement('div'); v.className = 'field-hint'; v.textContent = 'Nada guardado ainda: as versões aparecem aqui conforme você usa o Du-Du.'; box.appendChild(v); if (mais) mais.style.display = 'none'; return; }
      L.slice(0, N).forEach(function (x) {
        var r = document.createElement('div'); r.className = 'hi';
        var s = document.createElement('span'); s.textContent = nome(x.rel); var q = document.createElement('small'); q.textContent = 'antes de ' + quando(x.t);
        var b = document.createElement('button'); b.type = 'button'; b.className = 'btn-secondary'; b.textContent = 'Voltar para esta';
        b.onclick = function () { if (!confirm('Voltar “' + nome(x.rel) + '” para como estava antes de ' + quando(x.t) + '?\nO Du-Du reinicia em seguida. (A versão de agora fica guardada aqui também.)')) return;
          H.restaurar(x.id, true).then(function (res) { if (!res || !res.ok) alert((res && res.msg) || 'Não consegui.'); }); };
        r.appendChild(s); r.appendChild(q); r.appendChild(b); box.appendChild(r);
      });
      if (mais) mais.style.display = L.length > N ? '' : 'none';
    }).catch(function () { /* esperado: versão sem o histórico */ });
  }
  if (mais) mais.onclick = function () { N += 20; desenha(); };
  desenha();
})();

/* Sons dos programas (27/12): pacote, volume, mudo geral e por programa (config sons.ui) */
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var S = window.api && window.api.sonsUI; if (!S || !$('sonsPacote')) return;
  var PROGS = [['roda', 'Roda'], ['galeria', 'Galeria'], ['mural', 'Mural'], ['tarefas', 'Tarefas'], ['diario', 'Diário'], ['bancada', 'Eizou'], ['editor', 'Editor da barra'], ['guardaroupa', 'Guarda-roupa']];
  function mostra(c) {
    if (!c) return;
    $('sonsPacote').value = c.pacote; $('sonsVol').value = Math.round((c.volume || 0) * 100); $('sonsMudo').checked = !!c.mudo;
    var box = $('sonsProgs'); box.textContent = '';
    PROGS.forEach(function (p) {
      var l = document.createElement('label'), i = document.createElement('input'); i.type = 'checkbox'; i.checked = !(c.programas && c.programas[p[0]] === false); i.disabled = !!c.mudo;
      i.onchange = function () { S.definir({ programa: p[0], ligado: i.checked }).then(mostra); };
      l.appendChild(i); l.appendChild(document.createTextNode(' ' + p[1])); box.appendChild(l);
    });
  }
  function testa() { if (window.SonsUI) { var pq = $('sonsPacote').value; if (pq === 'auto') pq = window.SonsUI.pacote(); ['clique', 'tecla', 'tecla', 'enter'].forEach(function (t, k) { setTimeout(function () { window.SonsUI.toca(t, k, pq); }, k * 160); }); } }
  S.ler().then(mostra).catch(function (e) { console.warn('[sons]', e && e.message); });
  $('sonsPacote').onchange = function () { S.definir({ pacote: this.value }).then(function (c) { mostra(c); if (window.SonsUI) window.SonsUI.recarrega(); testa(); }); };
  $('sonsVol').onchange = function () { S.definir({ volume: (+this.value || 0) / 100 }).then(function (c) { mostra(c); if (window.SonsUI) window.SonsUI.recarrega(); testa(); }); };
  $('sonsMudo').onchange = function () { S.definir({ mudo: this.checked }).then(mostra); };
  $('sonsTestar').onclick = testa;
})();
