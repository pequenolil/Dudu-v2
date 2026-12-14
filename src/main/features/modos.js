'use strict';
/**
 * @module features/modos
 * @description Modos: um nome que abre vários itens de uma vez ("modo estudo" → Notion, lofi, som chuva...).
 *
 * Cada item é um comando comum do Du-Du (app, site, som, pasta, volume...) e roda pela barra de comando
 * local (execLocal), um depois do outro. Ficam no state ("modos"); na 1ª vez importa os modos do
 * config.json do Du-Du antigo.
 *
 * Public surface:
 *   ler()                 → { nome: [itens] }
 *   salvar(obj)           → { ok } | { error }
 *   rodar(nome)           → Promise<{ msg } | { error }>
 *   achar(nome)           → nome exato do modo (sem acento/maiúscula) ou null
 *   sugestoes()           → string[] (autocompletar do editor)
 */
const fs = require('fs');
const path = require('path');
const { app } = require('electron');
const state = require('../state-store');
const paths = require('../utils/paths');

const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();
let _rodando = false;

/* Na 1ª vez: importa "modos" do config.json do Du-Du antigo (só lê; não mexe nos arquivos de lá). */
function _migra() {
  if (state.get('modosMigrado', false)) return;
  state.set('modosMigrado', true);
  if (Object.keys(state.get('modos', {}) || {}).length) return;
  const cands = [
    path.resolve(paths.srcRoot(), '..', '..', '..', 'lembretes-postit', 'lembretes-postit', 'config.json'),
    path.join(app.getPath('appData'), 'lembretes-postit', 'config.json'),
    path.join(app.getPath('appData'), 'Du-Du', 'config.json'),
    path.resolve(paths.srcRoot(), '..', '..', 'config.json')
  ];
  for (const f of cands) {
    try {
      const j = JSON.parse(fs.readFileSync(f, 'utf8'));
      if (j && j.modos && typeof j.modos === 'object' && !Array.isArray(j.modos) && Object.keys(j.modos).length) {
        const r = salvar(j.modos);
        if (r.ok) { console.log('[modos] importados do Du-Du antigo:', Object.keys(j.modos).join(', ')); return; }
      }
    } catch (_) {}
  }
}

function ler() {
  _migra();
  const m = state.get('modos', {});
  return m && typeof m === 'object' && !Array.isArray(m) ? m : {};
}

function salvar(m) {
  if (!m || typeof m !== 'object' || Array.isArray(m)) return { error: 'Dados inválidos.' };
  const out = {}, ks = Object.keys(m);
  if (ks.length > 30) return { error: 'Máximo de 30 modos.' };
  for (const k of ks) {
    const nome = String(k).trim().slice(0, 30);
    if (!nome) return { error: 'Todo modo precisa de um nome.' };
    if (!Array.isArray(m[k])) return { error: 'Dados inválidos.' };
    out[nome] = m[k].map((x) => String(x).trim().slice(0, 80)).filter(Boolean).slice(0, 20);
  }
  state.set('modos', out);
  return { ok: true };
}

function achar(nome) {
  const alvo = norm(nome);
  return Object.keys(ler()).find((k) => norm(k) === alvo) || null;
}

/** Roda os itens do modo, um por vez, como se você digitasse cada um na barra. */
async function rodar(nome) {
  const k = achar(nome);
  const todos = Object.keys(ler());
  if (!k) return { error: 'Não conheço o modo “' + nome + '”.' + (todos.length ? ' Modos: ' + todos.join(', ') + '.' : ' Crie um em “modos”.') };
  const itens = ler()[k] || [];
  if (!itens.length) return { error: 'O modo “' + k + '” ainda não tem itens.' };
  if (_rodando) return { error: 'Já estou abrindo um modo, espere um pouco.' };
  _rodando = true;
  const { execLocal } = require('../utils/v1-command-executor');
  const falhas = [];
  let n = 0;
  try {
    for (const item of itens) {
      if (/^(?:ativar |ativa |entrar no |iniciar )?modo\s/i.test(norm(item))) { falhas.push(item); continue; }   // sem modo dentro de modo
      try {
        const r = await execLocal(item, false);
        if (r && !r.erro && !r.error) n++; else falhas.push(item);
      } catch (_) { falhas.push(item); }
      await new Promise((res) => setTimeout(res, 700));
    }
  } finally { _rodando = false; }
  try { require('./diary').autoLog('sistema', 'Modo ' + k + ' (' + n + ' de ' + itens.length + ')'); } catch (_) {}
  return { msg: 'Modo ' + k + ': ' + n + ' de ' + itens.length + ' itens abertos.' + (falhas.length ? ' Não consegui: ' + falhas.slice(0, 4).join(', ') + '.' : '') };
}

function sugestoes() {
  const s = new Set();
  try { for (const n of require('./sound-mixer').getState().sons) s.add('som ' + n); } catch (_) {}
  /* programas cadastrados (config "programs": { apelido: caminho }). Antes lia "programas", que fica vazio. */
  try { const P = require('../config-store').get('programs', {}) || {}; for (const k of Object.keys(P)) s.add('abrir ' + k); } catch (_) {}
  /* programas e jogos instalados (Steam, Epic, atalhos do menu Iniciar/área de trabalho, apps registrados):
   * antes não entravam, e "a maior parte dos programas não aparecia" ao montar um modo */
  try {
    const apps = require('./game-launcher').appsIndex().slice().sort((a, b) => (b.rank || 0) - (a.rank || 0) || String(a.nome).localeCompare(String(b.nome), 'pt-BR'));
    const vistos = new Set();
    for (const a of apps) {
      const nome = String(a && a.nome || '').trim(), k = nome.toLowerCase();
      if (!nome || vistos.has(k) || /^(?:uninstall|desinstalar|remover)\b/i.test(nome)) continue;
      vistos.add(k); s.add('abrir ' + nome);
    }
  } catch (_) {}
  for (const c of ['abrir youtube music', 'abrir spotify', 'parar som', 'volume 30', 'mutar', 'pomodoro', 'abrir lembretes', 'abrir tarefas', 'pasta downloads', 'bloquear a tela']) s.add(c);
  return Array.from(s).slice(0, 1500);
}

module.exports = { ler, salvar, rodar, achar, sugestoes };
