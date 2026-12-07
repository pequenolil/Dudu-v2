'use strict';
/**
 * @module skill-engine
 * @description Dynamic skill loader + executor. Skills are JSON files in
 * builtin/ (shipped) and userData/skills/ (user, hot-reloaded without restart).
 *
 * Skill JSON schema:
 *   id, name, description, version, triggers[], action{ type, command?,
 *   message?, url?, humor?, successMessage? }
 *
 * Public: init, reload, list, findByTrigger, findById, execute, stop, validateSkill
 */
const fs   = require('fs');
const path = require('path');
const { app, shell, Notification } = require('electron');
const { execFile } = require('child_process');

const BUILTIN_DIR = path.join(__dirname, 'builtin');
function _userDir() { return path.join(app.getPath('userData'), 'skills'); }

const REQUIRED = ['id', 'name', 'description', 'triggers', 'action'];
const ACTION_TYPES = new Set(['shell', 'notify', 'companion-say', 'open-url']);

function validateSkill(obj) {
  if (!obj || typeof obj !== 'object') return 'not an object';
  for (const k of REQUIRED) if (!(k in obj)) return `missing field: ${k}`;
  if (typeof obj.id !== 'string' || !/^[a-z0-9_-]+$/.test(obj.id))
    return 'id must be snake_case/kebab-case';
  if (!Array.isArray(obj.triggers) || !obj.triggers.length)
    return 'triggers must be a non-empty array';
  if (!obj.action || !ACTION_TYPES.has(obj.action.type))
    return `action.type must be one of: ${[...ACTION_TYPES].join(', ')}`;
  return null;
}

/** @type {Map<string, object>} */
const _skills = new Map();
let _watcher  = null;
let _defaultSay = null;

function _loadDir(dir) {
  let files;
  try { files = fs.readdirSync(dir); } catch (_) { return; }
  for (const f of files) {
    if (!f.endsWith('.json')) continue;
    try {
      const skill = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
      const err = validateSkill(skill);
      if (err) { console.warn(`[skill-engine] Skip ${f}: ${err}`); continue; }
      _skills.set(skill.id, skill);
    } catch (e) { console.warn(`[skill-engine] Load error ${f}:`, e.message); }
  }
}

function _reload() {
  _skills.clear();
  _loadDir(BUILTIN_DIR);
  const ud = _userDir();
  if (fs.existsSync(ud)) _loadDir(ud);
  console.log(`[skill-engine] ${_skills.size} skill(s) loaded.`);
}

function _startWatcher() {
  if (_watcher) return;
  const ud = _userDir();
  try {
    fs.mkdirSync(ud, { recursive: true });
    _watcher = fs.watch(ud, { persistent: false }, (_, filename) => {
      if (filename && filename.endsWith('.json')) {
        console.log(`[skill-engine] Hot-reload: ${filename}`);
        _reload();
      }
    });
    _watcher.on('error', () => {});
  } catch (_) {}
}

function init(companionSay) {
  _defaultSay = companionSay || null;
  _reload();
  _startWatcher();
}

function reload() { _reload(); }

function list() {
  return [..._skills.values()].map(({ id, name, description, triggers }) =>
    ({ id, name, description, triggers }));
}

function findByTrigger(text) {
  if (!text) return null;
  const lower = text.toLowerCase();
  for (const skill of _skills.values())
    for (const t of skill.triggers)
      if (lower.includes(t.toLowerCase())) return skill;
  return null;
}

function findById(id) { return _skills.get(id) || null; }

async function execute(skillId, ctx = {}) {
  const skill = _skills.get(skillId);
  if (!skill) return { ok: false, msg: `Skill "${skillId}" não encontrada.` };
  const say = ctx.companionSay || _defaultSay;
  const { action } = skill;
  const confirm = (msg, humor) => { if (say) say(msg, humor || 'animado'); };
  try {
    switch (action.type) {
      case 'shell': {
        const cmd = String(action.command || '');
        if (!cmd) return { ok: false, msg: 'Skill sem comando.' };
        await new Promise((res, rej) =>
          execFile('cmd.exe', ['/c', cmd], { windowsHide: true, timeout: 10000 },
            e => e ? rej(e) : res()));
        const msg = action.successMessage || `${skill.name} executado!`;
        confirm(msg, action.humor);
        return { ok: true, msg };
      }
      case 'notify': {
        const msg = String(action.message || skill.description);
        try { new Notification({ title: 'Du-Du', body: msg }).show(); } catch (_) {}
        confirm(msg, action.humor || 'normal');
        return { ok: true, msg };
      }
      case 'companion-say': {
        const msg = String(action.message || skill.description);
        confirm(msg, action.humor || 'normal');
        return { ok: true, msg };
      }
      case 'open-url': {
        const url = String(action.url || '');
        if (!url) return { ok: false, msg: 'Skill sem URL.' };
        await shell.openExternal(url);
        const msg = action.successMessage || `Aberto: ${url}`;
        confirm(msg, action.humor);
        return { ok: true, msg };
      }
      default:
        return { ok: false, msg: `Tipo desconhecido: ${action.type}` };
    }
  } catch (e) {
    return { ok: false, msg: `Erro em ${skill.name}: ${e.message}` };
  }
}

function stop() { if (_watcher) { _watcher.close(); _watcher = null; } }

/**
 * run(triggerOrId, ctx) — alias used by ipc-registry CMD_RUN.
 * Tries to match by trigger text first; falls back to exact skill id.
 */
async function run(triggerOrId, ctx = {}) {
  const byTrigger = findByTrigger(triggerOrId);
  if (byTrigger) { const r = await execute(byTrigger.id, ctx); r.matched = true; return r; }
  const byId = findById(triggerOrId);
  if (byId)      { const r = await execute(byId.id, ctx); r.matched = true; return r; }
  // No skill matched → return without 'matched' flag so CMD_RUN falls through to AI
  return { ok: false };
}

/**
 * suggest(text) — alias used by ipc-registry CMD_SUGGEST.
 * Returns up to 5 skills whose triggers partially match the given text.
 */
function suggest(text) {
  if (!text) return list();
  const lower = text.toLowerCase();
  return [..._skills.values()]
    .filter(s => s.triggers.some(t => t.toLowerCase().includes(lower) || lower.includes(t.toLowerCase())))
    .slice(0, 5)
    .map(({ id, name, description, triggers }) => ({ id, name, description, triggers }));
}

/**
 * executeById(id, ctx) — alias used by ipc-registry MODOS_RUN.
 * Thin wrapper over execute() for semantic clarity.
 */
async function executeById(id, ctx = {}) { return execute(id, ctx); }

module.exports = {
  init, reload, list, findByTrigger, findById,
  execute, executeById,
  run, suggest,
  stop, validateSkill,
};
