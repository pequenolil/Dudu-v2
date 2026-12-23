'use strict';
/**
 * Diagnóstico que vai junto com o bug (features/diagnostico-relatorio.js + feedback-webhook): resumo da Galeria,
 * das travadas, da placa de vídeo, da memória e dos avisos — sem buscas digitadas, nomes de arquivo, chaves nem o nome
 * do usuário, e cabendo no embed do Discord.   node tests/diagnostico-relatorio.js
 */
const path = require('path');
const fs = require('fs');
const os = require('os');
const Module = require('module');
const RAIZ = path.resolve(__dirname, '..');
let ok = 0, falhas = 0;
const checa = (nome, c, det) => { if (c) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome + (det ? ' — ' + det : '')); } };
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'dudu-diag-'));
const original = Module._load;
Module._load = function (req, parent, ...r) {
  if (req === 'electron') return { app: { getPath: () => TMP, getGPUInfo: async () => ({ gpuDevice: [{ vendorId: 0x10de, deviceId: 1, active: true }, { vendorId: 0x8086, deviceId: 2, active: false }] }), getGPUFeatureStatus: () => ({ gpu_compositing: 'enabled' }), getAppMetrics: () => [], getVersion: () => '0' } };
  if (/uso-memoria$/.test(req)) return { texto: async () => 'Memória do Du-Du agora: 1,9 GB no total.\n• Galeria: 900 MB\n• placa de vídeo: 700 MB' };
  if (/utils[\\/]logger$/.test(req) || /\.\.\/utils\/logger$/.test(req)) return { ultimasLinhas: () => ['[2026-12-23T10:00:00Z] WARN  [erro ignorado] x:1: ENOENT unlink \'C:\\Users\\Otaene\\AppData\\a.png\'', '[2026-12-23T10:00:01Z] ERROR falhou com gsk_abcdefghijklmnop1234'] };
  return original.call(this, req, parent, ...r);
};
const D = require(path.join(RAIZ, 'src/main/features/diagnostico-relatorio.js'));
(async () => {
  fs.mkdirSync(path.join(TMP, 'galeria'));
  fs.writeFileSync(path.join(TMP, 'galeria', 'lentidao.log'), [
    '10:00:00 TRAVOU 900ms · velho', '10:00:01 --- Du-Du aberto ---',
    '10:00:02 TRAVOU 400ms · busca: pontuar 52179 389ms | busca "minha namorada pelada" 448ms',
    '10:00:03 TRAVOU 1200ms · miniatura 1100ms', '10:00:04 TRAVOU 300ms · miniatura 280ms', '10:00:05 TRAVOU 200ms · sem tarefa marcada',
    '10:00:06 janela TRAVOU 2500ms · com busca "segredo" · tudo · 300 na grade', '10:00:07 janela: busca "outra coisa" → 50ms até aparecer'
  ].join('\n'));
  const t = D.travadas();
  checa('travadas: só a última sessão, conta e a maior', /parado: 4x \(maior 1200 ms, 1 sem tarefa marcada\)/.test(t), t);
  checa('travadas: o que mais aparece', /miniatura \(2x\)/.test(t), t);
  checa('travadas: as da janela', /janela da Galeria travou: 1x \(maior 2500 ms\)/.test(t), t);
  checa('travadas: nenhuma busca digitada vai junto', !/namorada|segredo|outra coisa/.test(t), t);
  checa('Galeria não aberta: não carrega o banco só para o relatório', /não foi aberta/.test(D.galeria()));
  const fake = path.join(TMP, 'galeria', 'banco.js');
  fs.writeFileSync(fake, "module.exports = { todos: () => [{ fonte: 'pasta', semMini: true, w: 5000, h: 4000 }, { fonte: 'eagle', ia: {} }, { fonte: 'pasta' }] };");
  require(fake);
  const g = D.galeria();
  checa('Galeria: total, sem miniatura, Eagle e imagens enormes', /3 imagens \(2 de pastas, 1 do Eagle\) · sem miniatura: 1 · maiores que 12 MP: 1 · marcadas pela IA: 1/.test(g), g);
  const l = await D.coletar();
  const tudo = l.map((x) => x[1]).join('\n');
  checa('coletar: 5 partes, cada uma com até 800 letras', l.length === 5 && l.every(([k, v]) => k && v.length <= 800));
  checa('placa de vídeo: fabricante e aceleração', /NVIDIA \(em uso\), Intel · aceleração: enabled/.test(l[2][1]), l[2][1]);
  checa('sem chave e sem o nome do usuário do Windows', !/gsk_|Otaene/.test(tudo), tudo);
  const fw = fs.readFileSync(path.join(RAIZ, 'src/main/features/feedback-webhook.js'), 'utf8');
  checa('o bug leva o diagnóstico, que aparece na confirmação e no Discord', /require\('\.\/diagnostico-relatorio'\)\.coletar\(\)/.test(fw) && /\]\.concat\(diag\)\);/.test(fw) && /\.concat\(diag\.map\(/.test(fw));
  Module._load = original;
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (_) { /* esperado: o Windows às vezes segura a pasta temporária */ }
  console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
  process.exit(falhas ? 1 : 0);
})();
