'use strict';
/**
 * @module reddit-checker
 * @description Reddit thread / post checker for Du-Du v2.
 *
 * Monitors a list of subreddits or threads and notifies the user of new
 * interesting posts via companion balloon.
 *
 * Uses Reddit's public JSON API (no auth required for public subreddits).
 * Endpoint: https://www.reddit.com/r/{sub}/new.json?limit=5
 *
 * Public surface:
 *   init()                              — load config, start polling
 *   shutdown()                          — stop polling
 *   addSub(sub)                         — add subreddit to watch list
 *   removeSub(sub)
 *   check()                             → Promise<void>  (manual trigger)
 *   status()                            → { on, subs, lastCheck, newPosts }
 *   setOn(on)
 */

const https     = require('https');
const state     = require('../state-store');
const config    = require('../config-store');
const companion = require('./companion');
const queue     = require('../scheduler/task-queue');

const POLL_INTERVAL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_POSTS_SHOWN  = 2;

let _timer    = null;
let _busy     = false;
let _newPosts = [];

/* ---- Helpers ---- */

function _subs() {
  return state.get('reddit.subs', config.get('reddit.subs', []));
}

function _seen() {
  return state.get('reddit.seen', []);
}

function _markSeen(ids) {
  const seen = _seen();
  const merged = Array.from(new Set([...seen, ...ids])).slice(-500);
  state.set('reddit.seen', merged);
}

/**
 * Fetch newest posts for a subreddit via HTTPS.
 * @param {string} sub
 * @returns {Promise<Array>}
 */
function _fetchSub(sub) {
  return new Promise((resolve, reject) => {
    const url = `https://www.reddit.com/r/${encodeURIComponent(sub)}/new.json?limit=5`;
    const opts = {
      headers: { 'User-Agent': 'DuDu-Desktop/2.0' }
    };
    https.get(url, opts, res => {
      let data = '';
      res.on('data', c => { data += c; });
      res.on('end', () => {
        try {
          const json = JSON.parse(data);
          const posts = (json.data && json.data.children) ? json.data.children.map(c => c.data) : [];
          resolve(posts);
        } catch (_) { resolve([]); }
      });
    }).on('error', reject);
  });
}

async function _doCheck() {
  if (_busy) return;
  if (!state.get('reddit.on', false)) return;

  const subs = _subs();
  if (!subs.length) return;

  _busy = true;
  const seen = _seen();
  const freshPosts = [];

  for (const sub of subs) {
    try {
      const posts = await _fetchSub(sub);
      for (const p of posts) {
        if (!seen.includes(p.id)) {
          freshPosts.push({ id: p.id, sub, title: p.title, url: `https://reddit.com${p.permalink}` });
        }
      }
    } catch (_) {}
  }

  if (freshPosts.length) {
    _markSeen(freshPosts.map(p => p.id));
    _newPosts = freshPosts.slice(0, 10);

    const shown = freshPosts.slice(0, MAX_POSTS_SHOWN);
    const msgLines = shown.map(p => `r/${p.sub}: ${p.title.slice(0, 80)}`);
    const extra = freshPosts.length > MAX_POSTS_SHOWN ? ` (+${freshPosts.length - MAX_POSTS_SHOWN} mais)` : '';
    companion.say(`Novidades no Reddit!${extra}\n${msgLines.join('\n')}`, 'animado', false, 10000);
  }

  state.set('reddit.lastCheck', Date.now());
  _busy = false;
}

function _scheduleNext() {
  if (_timer) { clearTimeout(_timer); _timer = null; }
  if (!state.get('reddit.on', false)) return;
  _timer = setTimeout(() => {
    queue.enqueue('reddit-check', () => _doCheck(), { priority: 'low', dedupe: true });
    _scheduleNext();
  }, POLL_INTERVAL_MS);
}

/* ---- Public API ---- */

function init() {
  if (state.get('reddit.on', false)) _scheduleNext();
}

function shutdown() {
  if (_timer) { clearTimeout(_timer); _timer = null; }
}

/** @param {string} sub */
function addSub(sub) {
  const subs = _subs();
  const lower = sub.toLowerCase().replace(/^r\//, '');
  if (!subs.includes(lower)) {
    subs.push(lower);
    state.set('reddit.subs', subs);
  }
}

/** @param {string} sub */
function removeSub(sub) {
  const lower = sub.toLowerCase().replace(/^r\//, '');
  const subs = _subs().filter(s => s !== lower);
  state.set('reddit.subs', subs);
}

/**
 * Manually trigger a Reddit check.
 * @returns {Promise<void>}
 */
async function check() {
  await queue.enqueue('reddit-manual', () => _doCheck(), { priority: 'high', dedupe: false });
}

/** @param {boolean} on */
function setOn(on) {
  state.set('reddit.on', !!on);
  if (on) { _scheduleNext(); }
  else     { shutdown(); }
}

/**
 * @returns {{ on: boolean, subs: string[], lastCheck: number, newPosts: Array }}
 */
function status() {
  return {
    on:        state.get('reddit.on', false),
    subs:      _subs(),
    lastCheck: state.get('reddit.lastCheck', 0),
    newPosts:  _newPosts.slice(0, 5)
  };
}

module.exports = { init, shutdown, addSub, removeSub, check, setOn, status };
