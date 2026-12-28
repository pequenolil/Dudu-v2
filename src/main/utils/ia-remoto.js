'use strict';
/**
 * @module ia-remoto
 * @description Ponte para o ia-worker.js: os modelos de IA locais rodam numa linha de execução separada e o processo
 * principal (janelas, busca, mouse da galeria) nunca fica parado esperando um cálculo.
 *
 * Duas linhas, para uma não esperar a outra: 'wd' (WD Tagger, lotes pesados na placa) e 'ml' (o modelo de sentido
 * da busca e do Du-Du, cálculos curtos que precisam responder rápido).
 *
 *   ort('wd')            -> objeto com a mesma cara do onnxruntime-node (Tensor, InferenceSession.create, run, release)
 *   ml.carregar(opc, fn) / ml.embed(texto) / ml.soltar()
 *
 * Se a linha cair no meio, os pedidos em andamento falham com erro.morto = true; o próximo pedido abre outra.
 */
const path = require('path');
const { Worker } = require('worker_threads');

const ARQ = path.join(__dirname, 'ia-worker.js');
let _workerData = {};   // testes: { ortModulo, tfModulo } trocam os módulos por falsos

const _nota = (t) => { try { require('../features/galeria/lentidao').nota(t); } catch (_) {} };
const _morto = (nome, motivo) => Object.assign(new Error('a linha de IA "' + nome + '" parou' + (motivo ? ': ' + motivo : '')), { morto: true });

class Linha {
  constructor(nome, ociosoMs) { this.nome = nome; this.w = null; this.ger = 0; this.seq = 0; this.pend = new Map(); this.ociosoMs = ociosoMs || 0; this._tOcioso = null; }
  /* parada sem pedidos por ociosoMs: fecha a linha inteira e devolve a RAM dos modelos (o próximo pedido abre outra) */
  _armaOcioso() {
    if (!this.ociosoMs || this.pend.size || !this.w) return;
    clearTimeout(this._tOcioso);
    this._tOcioso = setTimeout(() => { if (!this.pend.size && this.w) { _nota('linha de IA "' + this.nome + '" fechada depois de ' + Math.round(this.ociosoMs / 60000) + ' min parada (libera a memória)'); this.encerrar(); this.dormiu = true; } }, this.ociosoMs);
    if (this._tOcioso.unref) this._tOcioso.unref();
  }
  _abre() {
    if (this.w) return this.w;
    const w = new Worker(ARQ, { workerData: _workerData });
    this.ger++;
    w.on('message', (m) => {
      if (!m || m.pronto) return;
      const p = this.pend.get(m.id);
      if (!p) return;
      if (m.progresso) { if (p.prog) { try { p.prog(m.progresso); } catch (_) {} } return; }
      this.pend.delete(m.id);
      if (m.ok) p.res(m.val); else p.rej(Object.assign(new Error(m.erro || 'erro na linha de IA'), { remoto: true }));
    });
    const morre = (motivo) => {
      if (this.w !== w) return;
      this.w = null;
      const e = _morto(this.nome, motivo);
      for (const p of this.pend.values()) p.rej(e);
      this.pend.clear();
    };
    w.on('error', (e) => { _nota('linha de IA "' + this.nome + '": ERRO ' + ((e && (e.stack || e.message)) || e)); morre(e && e.message); });
    w.on('exit', (c) => { if (this.w === w) _nota('linha de IA "' + this.nome + '" saiu (código ' + c + ')'); morre('saiu (' + c + ')'); });
    w.on('online', () => _nota('linha de IA "' + this.nome + '" aberta'));
    w.unref();   // não segura o Du-Du aberto ao fechar
    this.w = w;
    return w;
  }
  vivo() { return !!this.w; }
  pedir(msg, transferir, prog) {
    clearTimeout(this._tOcioso);
    const fim = (f) => (v) => { f(v); this._armaOcioso(); };
    return new Promise((res0, rej0) => {
      const res = fim(res0), rej = fim(rej0);
      let w;
      try { w = this._abre(); } catch (e) { rej(Object.assign(_morto(this.nome, e && e.message), { naoAbre: true })); return; }
      const id = ++this.seq;
      this.pend.set(id, { res, rej, prog });
      try { w.postMessage(Object.assign({}, msg, { id }), transferir || []); }
      catch (e) { this.pend.delete(id); rej(e); }
    });
  }
  encerrar() {
    clearTimeout(this._tOcioso);
    const w = this.w;
    if (!w) return;
    this.w = null;
    const e = _morto(this.nome, 'encerrada');
    for (const p of this.pend.values()) p.rej(e);
    this.pend.clear();
    try { w.terminate(); } catch (_) {}
  }
}

/* a busca por imagem (CLIP de visão e de texto, uns 300–400 MB) só fica na memória enquanto é usada: 3 min parada
 * e a linha fecha. Preparando a Galeria em segundo plano ela não para, porque cada imagem é um pedido.
 * O modelo de sentido ('ml', ~150–250 MB com a biblioteca) fecha depois de 15 min sem uso e carrega de novo sozinho
 * no próximo pedido (~1–2 s; quem chamou nem percebe). */
const OCIOSO = { img: 3 * 60 * 1000, ml: 15 * 60 * 1000, pose: 2 * 60 * 1000 };   // pose: o corpo (Eizou), só enquanto rastreia
const _linhas = new Map();
function linha(nome) { if (!_linhas.has(nome)) _linhas.set(nome, new Linha(nome, OCIOSO[nome])); return _linhas.get(nome); }

/* dados que dá para passar sem copiar (só se o vetor ocupa a memória inteira dele) */
function _paraEnviar(data, tr) {
  if (ArrayBuffer.isView(data) && data.byteOffset === 0 && data.byteLength === data.buffer.byteLength) {
    if (!tr.includes(data.buffer)) tr.push(data.buffer);
    return data;
  }
  return ArrayBuffer.isView(data) ? new data.constructor(data) : data;
}

/** Imitação do onnxruntime-node que calcula na linha `nome`. */
function ort(nome) {
  const L = linha(nome);
  class Tensor { constructor(type, data, dims) { this.type = type; this.data = data; this.dims = dims; } }
  return {
    remoto: true,
    Tensor,
    InferenceSession: {
      async create(arq, opc) {
        const r = await L.pedir({ tipo: 'ortCriar', arq, opc });
        const ger = L.ger;
        const viva = () => L.vivo() && L.ger === ger;
        return {
          inputNames: r.inputNames, outputNames: r.outputNames, inputMetadata: r.inputMetadata || [],
          async run(feeds) {
            if (!viva()) throw _morto(nome, 'sessão perdida');
            const f = {}, tr = [];
            for (const [k, t] of Object.entries(feeds || {})) f[k] = { type: t.type, dims: t.dims, data: _paraEnviar(t.data, tr) };
            return L.pedir({ tipo: 'ortRodar', sid: r.sid, feeds: f }, tr);
          },
          async release() { if (viva()) await L.pedir({ tipo: 'ortSoltar', sid: r.sid }).catch(() => {}); }
        };
      }
    }
  };
}

let _mlOpc = null, _mlAcordando = null;   // última carga do modelo de sentido: para recarregar depois que a linha dormiu
const ml = {
  carregar: (opc, prog) => { _mlOpc = { modelo: opc.modelo, cacheDir: opc.cacheDir }; linha('ml').dormiu = false; return linha('ml').pedir({ tipo: 'mlCarregar', modelo: opc.modelo, cacheDir: opc.cacheDir }, [], prog); },
  embed: async (texto) => {
    const L = linha('ml');
    if (!L.vivo() && L.dormiu && _mlOpc) {   // fechou por estar parada: carrega de novo e segue
      if (!_mlAcordando) _mlAcordando = L.pedir({ tipo: 'mlCarregar', modelo: _mlOpc.modelo, cacheDir: _mlOpc.cacheDir }).then(() => { L.dormiu = false; _nota('modelo de sentido: carregado de novo depois de dormir'); }).finally(() => { _mlAcordando = null; });
      await _mlAcordando;
    }
    return L.pedir({ tipo: 'mlEmbed', texto });
  },
  soltar: () => { _mlOpc = null; linha('ml').dormiu = false; return linha('ml').vivo() ? linha('ml').pedir({ tipo: 'mlSoltar' }).catch(() => {}) : Promise.resolve(); }   // desligou ou economia: não recarrega sozinho
};

const img = {
  carregar: (opc, prog) => linha('img').pedir({ tipo: 'imgCarregar', modelo: opc.modelo, cacheDir: opc.cacheDir, threads: opc.threads }, [], prog),
  embed: (arq) => linha('img').pedir({ tipo: 'imgEmbed', arq }),
  texto: (textos, opc, prog) => linha('img').pedir({ tipo: 'imgTexto', textos, modelo: opc.modelo, cacheDir: opc.cacheDir, threads: opc.threads }, [], prog),   // CLIP: frases → vetores
  soltar: () => (linha('img').vivo() ? linha('img').pedir({ tipo: 'imgSoltar' }).catch(() => {}) : Promise.resolve())
};

/* VitPose (28/12, Eizou › Rastrear o corpo): linha própria, fecha 2 min depois do último quadro */
const pose = {
  carregar: (opc, prog) => linha('pose').pedir({ tipo: 'poseCarregar', modelo: opc.modelo, cacheDir: opc.cacheDir, threads: opc.threads }, [], prog),
  rodar: (arq, caixa) => linha('pose').pedir({ tipo: 'poseRodar', arq, caixa }),
  soltar: () => (linha('pose').vivo() ? linha('pose').pedir({ tipo: 'poseSoltar' }).catch(() => { /* esperado: linha fechando */ }) : Promise.resolve())
};

function encerrarTodas() { for (const l of _linhas.values()) l.encerrar(); }

module.exports = { ort, ml, img, pose, linha, encerrarTodas, _teste: { setWorkerData: (d) => { _workerData = d || {}; encerrarTodas(); }, setOcioso: (nome, ms) => { OCIOSO[nome] = ms; const l = _linhas.get(nome); if (l) l.ociosoMs = ms; } } };
