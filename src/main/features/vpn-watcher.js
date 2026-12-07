'use strict';
/**
 * @module vpn-watcher
 * @description VPN connection monitor for Du-Du v2.
 *
 * Polls the system network adapters (via PowerShell) to detect whether a
 * VPN interface is connected or disconnected and notifies the user via the
 * companion when the state changes.
 *
 * Uses powershell-pool from Phase 1 for efficient PS execution.
 *
 * Public surface:
 *   init()           — start polling
 *   shutdown()       — stop polling
 *   setOn(on)
 *   status()         → { on, connected, adapter, since, lastCheck }
 *   check()          → Promise<{ connected, adapter }>
 */

const state    = require('../state-store');
const config   = require('../config-store');
const psPool   = require('../utils/powershell-pool');
const companion = require('./companion');
const queue    = require('../scheduler/task-queue');

const POLL_MS = 60_000; // check every minute

/** VPN adapter name patterns */
const VPN_PATTERNS = [
  /vpn/i, /tunnel/i, /openvpn/i, /wireguard/i, /nordvpn/i,
  /expressvpn/i, /protonvpn/i, /tap-windows/i, /tun/i
];

const PS_SCRIPT =
  `Get-NetAdapter | Where-Object { $_.Status -eq 'Up' } | Select-Object -ExpandProperty Name`;

let _timer     = null;
let _connected = false;
let _adapter   = null;
let _since     = null;

/* ---- Helpers ---- */

function _looksLikeVpn(name) {
  return VPN_PATTERNS.some(rx => rx.test(name));
}

async function _doCheck() {
  let lines = [];
  try {
    const out = await psPool.run(PS_SCRIPT, { timeoutMs: 8000 });
    lines = out.split('\n').map(l => l.trim()).filter(Boolean);
  } catch (_) {
    return { connected: _connected, adapter: _adapter };
  }

  const vpnAdapter = lines.find(_looksLikeVpn) || null;
  const nowConnected = !!vpnAdapter;

  if (nowConnected !== _connected) {
    _connected = nowConnected;
    _adapter   = vpnAdapter;
    _since     = nowConnected ? Date.now() : null;
    state.set('vpn.connected', _connected);
    state.set('vpn.adapter',   _adapter);
    state.set('vpn.since',     _since);

    if (nowConnected) {
      companion.say(`VPN conectada: ${vpnAdapter} 🔒`, 'ok', false, 5000);
    } else {
      companion.say('VPN desconectada! 🔓', 'confuso', false, 5000);
    }
  }

  state.set('vpn.lastCheck', Date.now());
  return { connected: _connected, adapter: _adapter };
}

function _scheduleNext() {
  if (_timer) { clearTimeout(_timer); _timer = null; }
  if (!state.get('vpn.on', false)) return;
  _timer = setTimeout(() => {
    queue.enqueue('vpn-check', () => _doCheck(), { priority: 'low', dedupe: true });
    _scheduleNext();
  }, POLL_MS);
}

/* ---- Public API ---- */

function init() {
  _connected = state.get('vpn.connected', false);
  _adapter   = state.get('vpn.adapter', null);
  _since     = state.get('vpn.since', null);
  if (state.get('vpn.on', false)) _scheduleNext();
}

function shutdown() {
  if (_timer) { clearTimeout(_timer); _timer = null; }
}

/** @param {boolean} on */
function setOn(on) {
  state.set('vpn.on', !!on);
  if (on) { _scheduleNext(); }
  else    { shutdown(); }
}

/**
 * Manually trigger a VPN check.
 * @returns {Promise<{ connected: boolean, adapter: string|null }>}
 */
async function check() {
  return _doCheck();
}

/**
 * @returns {{ on: boolean, connected: boolean, adapter: string|null,
 *             since: number|null, lastCheck: number }}
 */
function status() {
  return {
    on:        state.get('vpn.on', false),
    connected: _connected,
    adapter:   _adapter,
    since:     _since,
    lastCheck: state.get('vpn.lastCheck', 0)
  };
}

module.exports = { init, shutdown, setOn, check, status };
