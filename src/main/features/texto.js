'use strict';
const { avisa: _avisaErro } = require('../utils/aviso-erro');   // erros que antes sumiam em silêncio vão para o log
/**
 * @module features/texto
 * @description Texto: pegar o texto de um pedaço da tela, traduzir e corrigir inglês — numa janelinha só.
 *
 *   "texto da tela" / "copiar texto da tela"  → abre o recorte do Windows; o texto do recorte (OCR do próprio
 *                                                Windows, sem IA) vai para a área de transferência e para a janela
 *   "traduzir" / "traduz o que eu copiei"      → traduz o que está copiado (inglês → português, português → inglês)
 *   "traduzir: <texto>" / "traduzir para inglês: <texto>"
 *   "corrigir inglês: <texto>" / "corrigir o inglês copiado"
 *   "modo inglês" / "modo inglês desligar"     → com ele ligado, selecione uma frase e aperte o atalho da barra:
 *                                                a frase vira a versão corrigida ali mesmo e o porquê vai para a
 *                                                aba "Correções de inglês" ("ver correções")
 *
 * Traduzir e corrigir usam a IA leve (Gemini grátis primeiro). O OCR é do Windows (Windows.Media.Ocr), com os
 * idiomas instalados no Windows.
 */
const path = require('path');
const fs = require('fs');
const state = require('../state-store');

let _pendente = null;   // { texto, origem, acao } que a janela pega ao abrir

const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/* ---------------- idioma (só para escolher a ação automática) ---------------- */
const PT = new Set('de que nao o a os as um uma para com por mais mas como eu voce ele ela isso esse essa este esta muito tambem ja quando ou se ao na no nas nos da do das dos foi ser tem sao estou vou meu minha seu sua aqui agora entao porque obrigado'.split(' '));
const EN = new Set('the and you that is was for are with this have not but they his her from what all can were your there their will would about which when one an do if my so me we be it of to in on at by he she i am been has had just like how out up get'.split(' '));
function idioma(texto) {
  const ws = norm(texto).match(/[a-z']+/g) || [];
  let p = 0, e = 0;
  for (const w of ws) { if (PT.has(w)) p++; if (EN.has(w)) e++; }
  if (/[ãõçáéíóúâêô]/i.test(texto)) p += 2;
  if (p === e) return ws.length ? 'en' : '';
  return p > e ? 'pt' : 'en';
}

/* ---------------- IA: traduzir / corrigir ---------------- */
let _ia = async (sys, txt) => require('../ai/ai-router').callTextLight(sys, [{ role: 'user', content: txt }], { maxTokens: 1500 });
const _limpa = (s) => String(s || '').trim().replace(/^```(?:\w+)?\s*|\s*```$/g, '').trim();
async function traduzir(texto, para) {
  const t = String(texto || '').trim().slice(0, 6000);
  if (!t) return { ok: false, msg: 'Não tem texto para traduzir.' };
  const alvo = para === 'pt' || para === 'en' ? para : (idioma(t) === 'pt' ? 'en' : 'pt');
  const nome = alvo === 'pt' ? 'Brazilian Portuguese' : 'natural, everyday English';
  try {
    const r = _limpa(await _ia('You are a translator. Translate the user text to ' + nome + '. Keep line breaks, names, emojis and formatting. Reply with ONLY the translation, no notes or quotes.', t));
    return r ? { ok: true, texto: r, para: alvo } : { ok: false, msg: 'A IA não devolveu nada.' };
  } catch (e) { return { ok: false, msg: 'Não consegui traduzir: ' + _erro(e) }; }
}
async function corrigir(texto) {
  const t = String(texto || '').trim().slice(0, 6000);
  if (!t) return { ok: false, msg: 'Não tem texto para corrigir.' };
  try {
    const raw = await _ia('You are an English writing assistant. Fix grammar, spelling and awkward phrasing in the user text, keeping its meaning, tone and formatting. Return ONLY a JSON object: {"corrected": "<the corrected text>", "notes": "<one short sentence in Brazilian Portuguese about the main fixes, or \\"Nenhuma correção necessária.\\">"}', t);
    let j = null;
    try { j = JSON.parse(_limpa(raw).replace(/^[^{]*/, '').replace(/[^}]*$/, '')); } catch (_e) { _avisaErro('texto:58', _e); }
    if (j && typeof j.corrected === 'string' && j.corrected.trim()) return { ok: true, texto: j.corrected.trim(), nota: String(j.notes || '').trim() };
    const r = _limpa(raw);
    return r ? { ok: true, texto: r, nota: '' } : { ok: false, msg: 'A IA não devolveu nada.' };
  } catch (e) { return { ok: false, msg: 'Não consegui corrigir: ' + _erro(e) }; }
}
const _erro = (e) => String((e && e.message) || e || '').slice(0, 160) || 'sem resposta';

/* ---------------- OCR do Windows ---------------- */
/* Windows.Media.Ocr pelo PowerShell (WinRT). O tipo do resultado vai explícito no AsTask (no PowerShell a operação
 * assíncrona é um __ComObject e não dá para descobrir o tipo). Saída: uma linha de texto por linha reconhecida. */
function _psOcr(arq) {
  const p = String(arq).replace(/'/g, "''");
  return [
    'try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch {}',
    'Add-Type -AssemblyName System.Runtime.WindowsRuntime',
    "$at=([System.WindowsRuntimeSystemExtensions].GetMethods()|Where-Object{$_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'})[0]",
    'function AW($a,$r){$t=$at.MakeGenericMethod($r).Invoke($null,@($a));$t.Wait(-1)|Out-Null;$t.Result}',
    '$null=[Windows.Storage.StorageFile,Windows.Storage,ContentType=WindowsRuntime]',
    '$null=[Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]',
    '$null=[Windows.Graphics.Imaging.SoftwareBitmap,Windows.Foundation,ContentType=WindowsRuntime]',
    '$null=[Windows.Storage.Streams.RandomAccessStream,Windows.Storage.Streams,ContentType=WindowsRuntime]',
    "$f=AW ([Windows.Storage.StorageFile]::GetFileFromPathAsync('" + p + "')) ([Windows.Storage.StorageFile])",
    '$s=AW ($f.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])',
    '$d=AW ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($s)) ([Windows.Graphics.Imaging.BitmapDecoder])',
    '$b=AW ($d.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])',
    '$e=[Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()',
    "if($null -eq $e){Write-Output '__SEM_IDIOMA__'}else{$r=AW ($e.RecognizeAsync($b)) ([Windows.Media.Ocr.OcrResult]);$r.Lines|ForEach-Object{$_.Text}}",
    'try{$s.Dispose()}catch{}'
  ].join('; ');
}
let _rodaPs = async (cmd) => require('../utils/powershell-pool').exec(cmd, { timeoutMs: 30_000, aquece: 'WinRT-OCR' });
async function ocrArquivo(arq) {
  let out = '';
  try { out = String(await _rodaPs(_psOcr(arq)) || ''); }
  catch (e) { return { ok: false, msg: 'O leitor de texto do Windows não respondeu: ' + _erro(e) }; }
  if (/__SEM_IDIOMA__/.test(out)) return { ok: false, msg: 'O Windows não tem um idioma com leitura de texto instalado (Configurações → Hora e idioma → Idioma).' };
  const texto = out.split(/\r?\n/).map((l) => l.trimEnd()).join('\n').trim();
  return texto ? { ok: true, texto } : { ok: false, msg: 'Não achei texto nesse recorte.' };
}

/* recorte: abre a Ferramenta de Captura do Windows e espera a imagem chegar na área de transferência */
let _recortando = null;
function _recortar() {
  if (process.platform !== 'win32') return Promise.resolve({ ok: false, msg: 'Pegar texto da tela só funciona no Windows.' });
  if (_recortando) return _recortando;
  const { clipboard, shell } = require('electron');
  const assin = () => { try { const im = clipboard.readImage(); if (!im || im.isEmpty()) return ''; const s = im.getSize(); const bm = im.toBitmap(); return s.width + 'x' + s.height + ':' + require('crypto').createHash('md5').update(bm).digest('hex'); } catch (_) { return ''; } };
  const antes = assin();
  _recortando = new Promise((resolve) => {
    const t0 = Date.now();
    const fim = (r) => { clearInterval(t); _recortando = null; resolve(r); };
    const t = setInterval(() => {
      if (Date.now() - t0 > 120_000) return fim({ ok: false, cancelado: true, msg: 'Não chegou nenhum recorte.' });
      const a = assin();
      if (!a || a === antes) return;
      fim({ ok: true, png: clipboard.readImage().toPNG() });
    }, 400);
    Promise.resolve(shell.openExternal('ms-screenclip:')).catch(() => fim({ ok: false, msg: 'Não consegui abrir a Ferramenta de Captura do Windows.' }));
  });
  return _recortando;
}
async function textoDaTela() {
  const r = await _recortar();
  if (!r.ok) return r;
  let arq;
  try {
    const dir = path.join(require('electron').app.getPath('temp'), 'dudu-texto');
    fs.mkdirSync(dir, { recursive: true });
    arq = path.join(dir, 'recorte-' + Date.now() + '.png');
    fs.writeFileSync(arq, r.png);
  } catch (e) { return { ok: false, msg: 'Não consegui salvar o recorte: ' + _erro(e) }; }
  try {
    const o = await ocrArquivo(arq);
    if (o.ok) { try { require('electron').clipboard.writeText(o.texto); } catch (_e) { _avisaErro('texto:132', _e); } }
    return o;
  } finally { fs.promises.unlink(arq).catch(() => {}); }
}

/* ---------------- janela ---------------- */
let _abreJanela = () => require('../windows').openTexto();
function abrir(p) { _pendente = Object.assign({ texto: '', origem: '', acao: '' }, p || {}); _abreJanela(); return _pendente; }
function pegarPendente() { const p = _pendente; _pendente = null; return p; }
function copiar(t) { try { require('electron').clipboard.writeText(String(t || '')); return { ok: true }; } catch (e) { return { ok: false, msg: _erro(e) }; } }
const _copiado = () => { try { return require('electron').clipboard.readText() || ''; } catch (_) { return ''; } };

/* ---------------- frases da barra ---------------- */
function parse(texto) {
  const raw = String(texto || ''), t = norm(raw).replace(/[.!?]+$/, '').trim();
  if (!t) return null;
  if (/^(?:du ?du,? )?(?:(?:copiar|copia|copie|pegar|pega|pegue|ler|le|leia|tirar|tira|extrair|extrai|reconhecer|capturar|captura)(?: o)? texto (?:da|na|de) tela|texto da tela|ocr)$/.test(t)) return { tipo: 'tela' };
  if (/^(?:du ?du,? )?(?:ver |mostrar |mostra |abrir |abre )?(?:as )?(?:minhas )?correcoes(?: (?:de |do )?(?:ingles|english))?$|^(?:ver |mostrar |abrir )?(?:o )?historico (?:de |das )?correcoes(?: (?:de |do )?ingles)?$/.test(t)) return { tipo: 'correcoes' };
  if (/^(?:du ?du,? )?modo (?:de )?(?:ingles|english)(?: (?:ligar|liga|ligado|on|ativar|ativa))?$/.test(t)) return { tipo: 'modo', on: true };
  if (/^(?:du ?du,? )?(?:(?:desligar|desliga|desativar|desativa|sair do|parar o|para o) modo (?:de )?(?:ingles|english)|modo (?:de )?(?:ingles|english) (?:desligar|desliga|desligado|off|desativar|desativa))$/.test(t)) return { tipo: 'modo', on: false };
  let m = raw.match(/^\s*(?:du ?du,?\s*)?(?:traduz(?:ir|a|e)?|tradução de)(?:\s+(?:isso|isto|esse texto|este texto))?(?:\s+(?:para|pro|pra)\s+(?:o\s+)?(ingl[eê]s|portugu[eê]s))?\s*[:\n]\s*([\s\S]+)$/i);
  if (m && m[2].trim()) return { tipo: 'traduzir', texto: m[2].trim(), para: m[1] ? (/^ingl/i.test(m[1]) ? 'en' : 'pt') : '' };
  m = t.match(/^(?:du ?du,? )?(?:traduz(?:ir|a|e)?)(?: (?:o que eu copiei|o que copiei|o copiado|o texto copiado|isso|isto|o que esta copiado))?(?: (?:para|pro|pra) (?:o )?(ingles|portugues))?$/);
  if (m) return { tipo: 'traduzir', texto: '', para: m[1] ? (m[1] === 'ingles' ? 'en' : 'pt') : '' };
  m = raw.match(/^\s*(?:du ?du,?\s*)?(?:corrig|arrum|revis|ajeit|melhor)\w*[^:\n]{0,40}?(?:ingl[eê]s|english)[^:\n]{0,30}[:\n]\s*([\s\S]+)$/i);
  if (m && m[1].trim()) return { tipo: 'corrigir', texto: m[1].trim() };
  if (/^(?:du ?du,? )?(?:corrig|arrum|revis|ajeit)\w*\b/.test(t) && /\b(?:ingles|english)\b/.test(t) && (/(?:transferencia|copiei|copiado|clipboard|colei)/.test(t) || t.length < 30)) return { tipo: 'corrigir', texto: '' };
  return null;
}

async function executar(p) {
  if (!p) return null;
  if (p.tipo === 'tela') {
    const r = await textoDaTela();
    if (!r.ok) return r.cancelado ? { msg: 'Beleza, sem recorte.', humor: 'ok' } : { error: r.msg };
    abrir({ texto: r.texto, origem: 'tela' });
    return { msg: 'Peguei o texto do recorte e copiei (' + r.texto.length + ' caracteres). Abri a janela Texto, se quiser traduzir ou corrigir.', humor: 'feliz', semFala: true };
  }
  if (p.tipo === 'modo') return ligarModo(p.on);
  if (p.tipo === 'correcoes') { _abreCorrecoes(true); return { msg: historico().length ? 'Abri as suas correções de inglês.' : 'Ainda não tem correções. Ligue o “modo inglês”, selecione uma frase e aperte o atalho da barra.', humor: 'ok' }; }
  const texto = p.texto || _copiado().trim();
  if (!texto) return { error: 'Copie um texto primeiro (Ctrl+C) ou escreva depois de dois-pontos: “traduzir: …”.' };
  if (p.tipo === 'traduzir') { abrir({ texto, origem: p.texto ? 'barra' : 'copiado', acao: p.para === 'en' ? 'en' : p.para === 'pt' ? 'pt' : 'auto' }); return { msg: 'Traduzindo na janela Texto…', humor: 'ok', semFala: true }; }
  if (p.tipo === 'corrigir') { abrir({ texto, origem: p.texto ? 'barra' : 'copiado', acao: 'corrigir' }); return { msg: 'Corrigindo na janela Texto…', humor: 'ok', semFala: true }; }
  return null;
}

/* ---------------- modo inglês: no atalho da barra ---------------- */
/* Como na versão antiga: com o modo inglês ligado, selecione uma frase em inglês em qualquer programa e aperte o
 * atalho da barra (Ctrl+Alt+L). O Du-Du copia a seleção sozinho, troca ela pela versão corrigida ali mesmo e manda
 * o porquê das mudanças para a aba "Correções de inglês" (sua frase × a corrigida, e os detalhes). Sem nada
 * selecionado, o atalho só abre a barra, como sempre. Em português, a frase vira inglês. */
const PROMPT_INGLES = `You are an English writing tutor for a Brazilian who is practicing English. The user selected a text they wrote (usually English; it may mix in Portuguese, or be all Portuguese).
Rewrite it as correct, natural English. Keep the meaning, the tone, the slang and informal words the user chose on purpose (like "cuz", "gonna", "lol"), names, emojis and line breaks. Do not make it formal.
Return ONLY a JSON object:
{"corrigido": "<the corrected text>",
 "mudancas": [{"de": "<exact excerpt from the user's text>", "para": "<how it became>", "porque": "<short, friendly explanation in Brazilian Portuguese>"}],
 "comentario": "<one or two sentences in Brazilian Portuguese: something the user did well and, if useful, a more natural alternative for a part, with the alternative in English inside quotes; or empty>"}
List each real change (grammar, spelling, word choice), not capitalization-only changes unless important. You may also add an item where "de" equals "para" to confirm a doubtful part is fine. If nothing needs fixing, return the same text and an empty "mudancas".`;

async function corrigirExplicando(texto) {
  const t = String(texto || '').trim().slice(0, 4000);
  if (!t) return { ok: false, msg: 'Não tem texto.' };
  let raw;
  try { raw = await _ia(PROMPT_INGLES, t); } catch (e) { return { ok: false, msg: 'Não consegui corrigir: ' + _erro(e) }; }
  let j = null;
  try { j = JSON.parse(_limpa(raw).replace(/^[^{]*/, '').replace(/[^}]*$/, '')); } catch (_e) { _avisaErro('texto:198', _e); }
  if (!j || typeof j.corrigido !== 'string' || !j.corrigido.trim()) return { ok: false, msg: 'A IA respondeu num formato que eu não entendi.' };
  const mud = (Array.isArray(j.mudancas) ? j.mudancas : []).filter((m) => m && (m.de || m.para)).slice(0, 20)
    .map((m) => ({ de: String(m.de || '').slice(0, 300), para: String(m.para || '').slice(0, 300), porque: String(m.porque || '').slice(0, 400) }));
  return { ok: true, original: t, corrigido: j.corrigido.trim(), mudancas: mud, comentario: String(j.comentario || '').trim().slice(0, 600) };
}

/* histórico das correções (a aba "Correções de inglês") */
const HIST_MAX = 60;
function historico() { const h = state.get('ingles.hist', []); return Array.isArray(h) ? h : []; }
function _guardaHist(c) { const h = historico(); h.unshift(Object.assign({ t: Date.now() }, c)); state.set('ingles.hist', h.slice(0, HIST_MAX)); }
function limparHistorico() { state.set('ingles.hist', []); return { ok: true }; }
let _abreCorrecoes = (foco) => require('../windows').openCorrecoes(foco);

/* teclas: espera soltar Ctrl/Alt/Shift/Win (o atalho ainda está apertado) e manda Ctrl+C ou Ctrl+V para o programa em foco */
const CS_TECLA = 'using System; using System.Runtime.InteropServices; using System.Threading; public static class DuduTecla { [DllImport("user32.dll")] static extern short GetAsyncKeyState(int k); [DllImport("user32.dll")] static extern void keybd_event(byte v, byte s, uint f, UIntPtr e); static bool Algum() { int[] ks = { 0x10, 0x11, 0x12, 0x5B, 0x5C, 0xA4, 0xA5 }; foreach (int k in ks) if ((GetAsyncKeyState(k) & 0x8000) != 0) return true; return false; } public static string Combo(byte k) { int t = 0; while (Algum() && t < 2000) { Thread.Sleep(15); t += 15; } if (Algum()) return "preso"; keybd_event(0x11, 0, 0, UIntPtr.Zero); keybd_event(k, 0, 0, UIntPtr.Zero); keybd_event(k, 0, 2, UIntPtr.Zero); keybd_event(0x11, 0, 2, UIntPtr.Zero); return "ok"; } }';
const _psTecla = (vk) => "if (-not ('DuduTecla' -as [type])) { Add-Type -TypeDefinition '" + CS_TECLA + "' }; [DuduTecla]::Combo(" + vk + ')';
let _tecla = async (vk) => String(await require('../utils/powershell-pool').exec(_psTecla(vk), { timeoutMs: 6000, aquece: 'DuduTecla' }) || '').trim();
const _dorme = (ms) => new Promise((r) => setTimeout(r, ms));

/* área de transferência: guarda o que estava lá e devolve depois (texto, HTML e imagem) */
function _guardaClip() {
  try { const { clipboard } = require('electron'); const img = clipboard.readImage(); return { text: clipboard.readText(), html: clipboard.readHTML(), img: img && !img.isEmpty() ? img : null }; } catch (_) { return null; }
}
function _devolveClip(c) {
  if (!c) return;
  try { const { clipboard } = require('electron'); const o = {}; if (c.text) o.text = c.text; if (c.html) o.html = c.html; if (c.img) o.image = c.img; if (Object.keys(o).length) clipboard.write(o); else clipboard.clear(); } catch (_e) { _avisaErro('texto:224', _e); }
}
let _clipTexto = () => { try { return require('electron').clipboard.readText(); } catch (_) { return ''; } };
let _clipPoe = (t) => { try { require('electron').clipboard.writeText(t); } catch (_e) { _avisaErro('texto:227', _e); } };

/** O que está selecionado no programa em foco ('' se nada). Copia com Ctrl+C e devolve a área de transferência. */
async function pegarSelecao() {
  const antes = _guardaClip();
  const marca = '__dudu_sel_' + Date.now() + '__';
  _clipPoe(marca);
  let sel = '';
  try {
    const r = await _tecla(0x43);
    if (r !== 'ok') return '';
    for (let k = 0; k < 9; k++) { await _dorme(40); const t = _clipTexto(); if (t && t !== marca) { sel = t; break; } }
  } catch (_) { sel = ''; }
  finally { _devolveClip(antes); }
  return sel;
}
/** Troca a seleção (ainda marcada no programa) por `texto`, com Ctrl+V, e devolve a área de transferência. */
async function colarNoLugar(texto) {
  const antes = _guardaClip();
  _clipPoe(texto);
  let ok = false;
  try { ok = (await _tecla(0x56)) === 'ok'; await _dorme(350); } catch (_) { ok = false; }
  finally { _devolveClip(antes); }
  return ok;
}

/* Onde o Ctrl+C não pode ser mandado: num terminal, Ctrl+C sem seleção interrompe o programa que está rodando
 * (o VS Code tem terminal embutido). Também não em jogo nem com uma janela do próprio Du-Du em foco. */
const SEM_COPIA = /^(?:windowsterminal|wt|cmd|powershell|pwsh|powershell_ise|conhost|openconsole|mintty|alacritty|wezterm-gui|wezterm|hyper|tabby|putty|kitty|code|code - insiders|electron|du-du|dudu)$/i;
let _foco = async () => { try { return await require('../capture/window-detect').getForegroundWindow({ timeoutMs: 2500 }); } catch (_) { return null; } };
const _jogo = () => { try { return require('../game/game-overlay').isGameMode(); } catch (_) { return false; } };

let _ocupado = false;
/** Chamado pelo atalho da barra. Devolve true se usou o atalho (havia seleção); false = abrir a barra normal. */
async function aoAtalhoDaBarra() {
  if (!modoLigado() || _ocupado) return false;
  _ocupado = true;
  try {
    if (_jogo()) return false;
    const fg = await _foco();
    if (!fg || !fg.processName || SEM_COPIA.test(fg.processName) || fg.pid === process.pid) return false;
    const sel = (await pegarSelecao()).trim();
    if (!sel || sel.length > 4000 || sel.split(/\s+/).length < 2) return false;   // nada (ou uma palavra só) selecionado: barra normal
    _avisa('Corrigindo o seu inglês… ✍️', 'pensando');
    const pt = idioma(sel) === 'pt';
    const r = await corrigirExplicando(sel);
    if (!r.ok) { _avisa(r.msg, 'confuso'); return true; }
    const igual = r.corrigido.replace(/\s+/g, ' ') === sel.replace(/\s+/g, ' ');
    let colou = false;
    if (!igual) colou = await colarNoLugar(r.corrigido);
    if (!igual && !colou) _clipPoe(r.corrigido);   // não deu para colar no lugar: deixa copiado
    _guardaHist({ original: sel, corrigido: r.corrigido, mudancas: r.mudancas, comentario: r.comentario, pt, colou });
    _abreCorrecoes(false);
    const n = r.mudancas.filter((m) => m.de !== m.para).length;
    _avisa(igual ? 'Seu inglês já estava certo! 👍' : (pt ? 'Passei para o inglês' : 'Corrigi') + (colou ? '' : ' e deixei copiado (cole com Ctrl+V)') + (n ? ' — ' + n + (n === 1 ? ' mudança' : ' mudanças') + ', o porquê está na aba Correções.' : '.'), igual ? 'feliz' : 'ok');
    return true;
  } finally { _ocupado = false; }
}
let _avisa = (msg, humor) => { try { require('./companion').say(msg, humor || 'ok', false, 6000); } catch (_e) { _avisaErro('texto:285', _e); } try { const { Notification } = require('electron'); if (Notification && Notification.isSupported()) new Notification({ title: 'Du-Du · inglês', body: msg, silent: true }).show(); } catch (_e) { _avisaErro('texto:285', _e); } };

function modoLigado() { return state.get('ingles.on', false) === true; }
function ligarModo(on) {
  state.set('ingles.on', !!on);
  if (!on) return { msg: 'Modo inglês desligado: o atalho da barra voltou a só abrir a barra.', humor: 'ok' };
  return { msg: 'Modo inglês ligado! Selecione uma frase em inglês em qualquer programa e aperte o atalho da barra: eu troco pela versão corrigida e o porquê das mudanças vai para a aba Correções (“ver correções”). Sem nada selecionado, o atalho abre a barra normal.', humor: 'feliz' };
}
function iniciar() {
  try { if (require('electron').globalShortcut.isRegistered('Control+Alt+E')) require('electron').globalShortcut.unregister('Control+Alt+E'); } catch (_) {}
}
function parar() {}

module.exports = { parse, executar, traduzir, corrigir, corrigirExplicando, idioma, ocrArquivo, textoDaTela, abrir, pegarPendente, copiar, ligarModo, modoLigado, aoAtalhoDaBarra, historico, limparHistorico, iniciar, parar,
  _teste: { setIa: (f) => { _ia = f; }, setPs: (f) => { _rodaPs = f; }, setJanela: (f) => { _abreJanela = f; }, psOcr: _psOcr, psTecla: _psTecla,
    setTecla: (f) => { _tecla = f; }, setClip: (ler, poe) => { _clipTexto = ler; _clipPoe = poe; }, setAvisa: (f) => { _avisa = f; }, setCorrecoes: (f) => { _abreCorrecoes = f; }, setFoco: (f) => { _foco = f; } } };
