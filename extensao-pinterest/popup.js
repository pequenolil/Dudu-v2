'use strict';
(function () {
  const $ = (id) => document.getElementById(id);
  const mostra = (id, on) => $(id).classList.toggle('esconde', !on);
  const fmt = (n) => Number(n || 0).toLocaleString('pt-BR');
  let aba = null, info = null, cam = null, listando = false, rolando = false;

  function msg(texto, erro) { const m = $('msg'); m.textContent = texto || ''; m.className = 'aviso' + (erro ? ' er' : ''); mostra('msg', !!texto); }
  const bg = (o) => chrome.runtime.sendMessage(Object.assign({ dudu: '' }, o));

  function desenhaEstado(e) {
    if (!e) { mostra('prog', false); return false; }
    const ativo = !e.fim && !e.cancelado;
    mostra('prog', true);
    const pct = e.total ? Math.min(100, Math.round((e.feitos / e.total) * 100)) : 0;
    $('barra').style.width = pct + '%';
    $('nOk').textContent = fmt(e.ok); $('nAntes').textContent = fmt(e.antes + e.videosPulados);
    $('nFal').textContent = fmt(e.falhas); $('nTot').textContent = fmt(e.total);
    let tit = '“' + e.nome + '” — ' + pct + '%';
    if (e.fim) tit = (e.falhas ? '⚠ ' : '✓ ') + '“' + e.nome + '” terminou' + (e.falhas ? ' com ' + fmt(e.falhas) + ' falhas' : '');
    else if (e.cancelado) tit = '“' + e.nome + '” cancelada';
    else if (e.pausado) tit = '“' + e.nome + '” pausada em ' + pct + '%';
    if (e.modo === 'rolando' && !e.fim) tit += ' (modo rolagem: a API do Pinterest não respondeu)';
    if (e.esperado && e.total < e.esperado * 0.9) tit += ' — atenção: listei ' + fmt(e.total) + ' de ' + fmt(e.esperado) + ' pins da pasta';
    if (e.apagados) tit += ' · ' + fmt(e.apagados) + ' que você tinha apagado foram baixados de novo';
    $('erroApi').textContent = e.modo === 'rolando' && e.erroApi ? 'Por que caiu no modo rolagem: ' + e.erroApi : '';
    $('progTit').textContent = tit;
    $('progTit').className = 'meta' + (e.fim && !e.falhas ? ' okc' : '');
    mostra('pausar', ativo && !e.pausado);
    mostra('continuar', ativo && e.pausado);
    mostra('cancelar', ativo);
    mostra('refazer', !!e.fim && e.falhas > 0);
    mostra('regravar', !ativo || !!e.pausado);
    return ativo;
  }

  async function atualiza() {
    const r = await bg({ dudu: 'estado' }).catch(() => null);
    const ativo = desenhaEstado(r && r.estado);
    // listagem rodando na aba (o popup pode ter sido fechado e aberto de novo): progresso visto há menos de 60 s
    let lst = null; try { lst = (await chrome.storage.local.get('listando')).listando; } catch (_) {}
    const listandoNaAba = !!(lst && Date.now() - lst.t < 60000);
    if (listandoNaAba && !listando) msg('Listando os pins de "' + lst.nome + '"… ' + fmt(lst.n) + ' (já está rodando na aba do Pinterest)');
    $('baixar').disabled = listando || listandoNaAba || ativo;
  }

  async function inicio() {
    [aba] = await chrome.tabs.query({ active: true, currentWindow: true });
    await atualiza();
    if (!aba || !/^https:\/\/([a-z]+\.)?pinterest\.(com|com\.br|pt)\//i.test(aba.url || '')) {
      msg('Abra uma pasta do Pinterest nesta aba (pinterest.com/usuario/nome-da-pasta) e clique de novo.');
      return;
    }
    let r;
    try { r = await chrome.tabs.sendMessage(aba.id, { dudu: 'info' }); }
    catch (_) { msg('Recarregue a página do Pinterest (F5) e abra a extensão de novo: ela foi instalada depois que a página abriu.'); return; }
    if (!r || !r.ok) { msg('Isto não é uma pasta. Abra uma pasta do Pinterest (pinterest.com/usuario/nome-da-pasta).'); return; }
    cam = r.cam; info = r.info;
    msg('');
    mostra('pasta', true);
    if (cam.perfil) {
      $('nome').textContent = 'Perfil inteiro de ' + cam.usuario;
      $('meta').textContent = info && info.pins ? fmt(info.pins) + ' pins' + (info.pastas ? ' em ' + fmt(info.pastas) + ' pastas' : '') : 'Todas as suas pastas';
      $('lPerfil').classList.remove('esconde'); $('lPerfil').style.display = 'flex';
      mostra('opcoes', true); mostra('lSecoes', true);
      $('baixar').textContent = 'Baixar o perfil inteiro'; mostra('baixar', true);
      const jb = await bg({ dudu: 'jaBaixados', chave: info.id }).catch(() => null);
      if (jb && jb.n) $('meta').textContent += ' · ' + fmt(jb.n) + ' já baixados antes (os que ainda estão no PC são pulados)';
      return;
    }
    $('nome').textContent = info ? info.nome : (cam.pasta + (cam.secao ? ' / ' + cam.secao : ''));
    let meta = info ? fmt(info.pins) + ' pins' + (info.secoes ? ' · ' + info.secoes + (info.secoes === 1 ? ' seção' : ' seções') : '') : 'Não consegui ler os detalhes (vou tentar rolando a página).';
    if (!info && r.erro) $('erroApi').textContent = 'Detalhe do erro: ' + r.erro;
    if (cam.secao) meta = 'Só a seção “' + cam.secao + '”';
    if (info) {
      const chave = info.id + (cam.secao ? ':' + cam.secao : '');
      const j = await bg({ dudu: 'jaBaixados', chave }).catch(() => null);
      if (j && j.n) {
        meta += ' · ' + fmt(j.n) + ' já baixados antes (os que ainda estão no PC são pulados)';
        mostra('esquecer', true);
        $('esquecer').onclick = async () => {
          if (!confirm('Baixar tudo de novo, mesmo o que já está no PC? (os repetidos ganham " (1)" no nome)')) return;
          await bg({ dudu: 'esquecer', chave }); mostra('esquecer', false);
          $('meta').textContent = $('meta').textContent.replace(/ · [\d.]+ já baixados antes.*$/, '');
        };
      }
    }
    $('meta').textContent = meta;
    mostra('opcoes', true);
    mostra('lSecoes', !cam.secao && !!(info && info.secoes));
    mostra('baixar', true);
  }

  $('baixar').addEventListener('click', async () => {
    listando = true; $('baixar').disabled = true;
    msg('Listando os pins… 0');
    try {
      const modo = (document.querySelector('input[name=modo]:checked') || {}).value || 'pastas';
      const r = await chrome.tabs.sendMessage(aba.id, { dudu: 'listar', secoes: $('secoes').checked, videos: $('videos').value, modo });
      if (!r || !r.ok) { msg('Não consegui começar. Recarregue a página (F5).', true); listando = false; $('baixar').disabled = false; }
    } catch (_) { msg('Recarregue a página do Pinterest (F5) e tente de novo.', true); listando = false; $('baixar').disabled = false; }
  });
  $('parar').addEventListener('click', async () => { try { await chrome.tabs.sendMessage(aba.id, { dudu: 'pararRolagem' }); } catch (_) {} msg('Parando a rolagem e começando a baixar o que já achei…'); mostra('parar', false); });
  $('pausar').addEventListener('click', () => bg({ dudu: 'pausar' }).then(atualiza));
  $('continuar').addEventListener('click', () => bg({ dudu: 'continuar' }).then(atualiza));
  $('cancelar').addEventListener('click', () => { if (confirm('Cancelar o download? O que já baixou fica salvo, e da próxima vez ele continua de onde parou.')) bg({ dudu: 'cancelar' }).then(atualiza); });
  $('refazer').addEventListener('click', () => bg({ dudu: 'refazerFalhas' }).then(atualiza));
  $('regravar').addEventListener('click', async () => {
    $('regravar').disabled = true; $('metaMsg').className = 'aviso'; $('metaMsg').textContent = 'Gravando… (pode fechar esta janela, continua sozinho)';
    const r = await bg({ dudu: 'regravarMeta' }).catch((e) => ({ ok: false, msg: String((e && e.message) || e) }));
    $('regravar').disabled = false;
    if (r) { $('metaMsg').textContent = r.msg || (r.ok ? 'Pronto.' : 'Não deu certo.'); $('metaMsg').className = 'aviso ' + (r.ok ? 'okc' : 'er'); }
  });

  chrome.runtime.onMessage.addListener((m) => {
    if (!m || !m.dudu) return;
    if (m.dudu === 'progresso-lista') msg('Listando os pins… ' + fmt(m.n) + (rolando ? ' (modo rolagem: rolando a página; espera até 3 min sem pin novo)' : ' (tudo é lido antes de baixar)') + (m.aviso ? ' · ' + m.aviso : ''));
    if (m.dudu === 'rolando') { rolando = true; mostra('parar', true); }
    if (m.dudu === 'enfileirar') { listando = false; rolando = false; mostra('parar', false); msg(''); }
    if (m.dudu === 'erro-lista') { listando = false; msg('Não consegui listar: ' + m.msg, true); $('baixar').disabled = false; }
    if (m.dudu === 'estado') desenhaEstado(m.estado);
    if (m.dudu === 'meta') { $('metaMsg').className = 'aviso'; $('metaMsg').textContent = 'Gravando as informações dos pins… ' + m.feito + ' de ' + m.total + (m.falhas ? ' (' + m.falhas + ' falharam)' : ''); }
  });
  setInterval(atualiza, 1000);
  inicio();
})();
