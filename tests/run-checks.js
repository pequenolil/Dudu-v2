'use strict';
/**
 * npm test — verificações rápidas, sem Electron e sem rede:
 *   1. node --check em todos os .js de src/ e tests/ (e assets/voz, se houver .js)
 *   2. package.json × release-notes.json (a versão atual tem nota?)
 *   3. electron-builder.yml (onnxruntime-web fora; binários nativos fora do asar)
 *   4. regras puras: tipo de relatório do feedback, comando "atualize-se", detecção de jogo por pasta
 *   5. chat aberto da barra: tests/chat-simulado.js (CMD_RUN real, IA simulada)
 *      + ordem dos comandos: tests/ordem-comandos.js (quem responde cada tipo de frase)
 *      + lembranças de partidas: tests/lembrancas-jogos.js ("3 a 7": sem repetir, derrota raramente, esquecer)
 *      + abrir programas e janelas abertas: tests/launcher-janelas.js (Clip Studio Paint, reserva sem C#)
 *      + ajudantes grátis da Galeria: tests/ajudantes-galeria.js (Gemini do dia em lote, NVIDIA)
 *      + IAs grátis no chat/cérebro: tests/ia-livre.js (Groq, Cerebras, NVIDIA na frente; "Testar" das chaves)
 *      + extensão de arrastar: tests/extensao-arrastar.js
 *      + arrastar de qualquer programa: tests/arrastar-universal.js
 *      + Galeria sozinha (programa só da Galeria): tests/galeria-sozinha.js
 *      + achar arquivos no PC: tests/busca-arquivos.js
 *      + botão de mudo: tests/mudo.js
 *      + detector de hardware / teto de RAM: tests/hardware.js
 *      + avisos do Claude: tests/avisos-claude.js
 *      + quieto enquanto desenho: tests/desenho-quieto.js
 *      + registro dos canais sem duplicados: tests/ipc-registro.js
 *      + linha de IA dorme e acorda: tests/ia-dorme.js
 *      + lembretes em arquivo (fase 0): tests/lembretes-arquivo.js
 *      + Du-Du vivo na tela: tests/companion-vivo.js
 *      + arrastar o mascote (o main segue o mouse): tests/arraste-mascote.js
 *      + cursores: os 17 do Windows em todos os estilos e os de dentro das janelas: tests/cursores-tema.js
 *      + barra limpa (sem enfeites empilhados; água no Aqua): tests/barra-limpa.js
 *      + atalho no modo companheiro abre o chat do mascote: tests/atalho-companheiro.js
 *      + voz mais rápida (1ª frase antes, interromper, enchimento): tests/voz-rapida.js
 *      + Du-Du 3D (player próprio, 40 animações, figurinhas, mascote): tests/dudu3d.js
 *      + modo companheiro abre a barra de verdade colada no mascote: tests/barra-no-mascote.js
 *      + bolinha de tênis anti-estresse: tests/bola.js
 *      + janelas como plataformas para o mascote: tests/janelas-plataforma.js
 *      + dado D20 solto na tela: tests/dado.js
 *      + partida de tênis entre dois Du-Dus: tests/tenis.js
 *      + partida de vôlei, dupla contra dupla: tests/volei.js
 *      + marcar pastas novas sozinho (1x por dia, PC parado, teto pequeno): tests/marcar-sozinho.js
 *      + Animatrix: "abrir animatrix" acha o .exe e a coluna ao lado da barra tem o ícone: tests/animatrix-coluna.js
 *      + Galeria: 1º clique escolhe, 2º abre; setas do teclado; a imagem aberta vai inteira para o PureRef: tests/galeria-1clique.js
 *      + animações dos arrastes (Galeria, lista da barra, painel do arrastar universal): tests/animacoes-arraste.js
 *      + avisos dos lembretes (quadro fechado, barra + notificação, aviso único repete e some): tests/avisos-lembretes.js
 *      + fase E: Configurações, boas-vindas, Lembretes, Mixer e Diário na mesma estrutura: tests/faseE-janelas.js
 *      + quadros de vídeo (baixador + ffmpeg): tests/quadros-video.js
 *   6. todos os .json de src/ e das extensões abrem (JSON válido)
 *   7. scripts dentro dos .html das janelas compilam (erro de sintaxe ali quebrava a janela sem ninguém ver)
 *   8. todo require('./…') de src/ aponta para um arquivo que existe
 *   9. todo canal que o preload chama existe no processo principal (botão "morto" = falha)
 *  10. tests/test-release-publisher.js (comandos de publicação)
 *  11. .gitignore deixa de fora os backups de código (o publicador faz "git add .")
 *  12. utils/aviso-erro: erro antes engolido vai para o log (arquivo:linha: mensagem), 1 vez + contagem das repetições
 *  13. torneira: catches silenciosos não podem passar do limite (tests/catches-silenciosos.js) + falha provocada
 *      em voz, cérebro e atualização chega ao log de verdade (tests/erros-no-log.js)
 * É o que o "upar atualização" roda antes de publicar: se algo falhar, nada é publicado.
 * Não roda ml-calibrar.js / harness-electron.js (precisam de modelo/Electron): rode-os à mão.
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const Module = require('module');

const RAIZ = path.join(__dirname, '..');
let falhas = 0, ok = 0;
const passa = (nome) => { ok++; console.log('  ok   ' + nome); };
const falha = (nome, det) => { falhas++; console.log('  FALHA ' + nome + (det ? ' — ' + det : '')); };
const checa = (nome, cond, det) => (cond ? passa(nome) : falha(nome, det));

function listaJs(dir, acc) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === '_tmp' || e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) listaJs(p, acc); else if (/\.js$/.test(e.name)) acc.push(p);
  }
  return acc;
}

console.log('1) Sintaxe (node --check)');
const arquivos = [];
['src', 'tests'].forEach((d) => { const p = path.join(RAIZ, d); if (fs.existsSync(p)) listaJs(p, arquivos); });
let ruins = 0;
for (const f of arquivos) {
  const r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });
  if (r.status !== 0) { ruins++; falha(path.relative(RAIZ, f), (r.stderr || '').split('\n').slice(0, 3).join(' | ')); }
}
if (!ruins) passa(arquivos.length + ' arquivos .js sem erro de sintaxe');

console.log('2) Versão e notas de release');
const pkg = JSON.parse(fs.readFileSync(path.join(RAIZ, 'package.json'), 'utf8'));
let notas = {};
try { notas = JSON.parse(fs.readFileSync(path.join(RAIZ, 'src', 'release-notes.json'), 'utf8')); passa('release-notes.json é JSON válido'); }
catch (e) { falha('release-notes.json', e.message); }
checa('há nota para a versão ' + pkg.version, !!notas[pkg.version], 'crie a entrada "' + pkg.version + '" em src/release-notes.json');
checa('nota tem resumo e novidades', !!(notas[pkg.version] && notas[pkg.version].resumo && (notas[pkg.version].novidades || []).length));

console.log('3) electron-builder.yml');
const yml = fs.readFileSync(path.join(RAIZ, 'electron-builder.yml'), 'utf8');
checa('onnxruntime-web fora do pacote', /"!node_modules\/onnxruntime-web\/\*\*"/.test(yml));
checa('onnxruntime-node fora do asar (asarUnpack)', /asarUnpack:[\s\S]*onnxruntime-node/.test(yml));
checa('plataformas não-Windows excluídas', /onnxruntime-node\/bin\/napi-v\*\/linux/.test(yml) && /onnxruntime-node\/bin\/napi-v\*\/darwin/.test(yml));

console.log('4) Regras puras');
const orig = Module._load;
Module._load = function (req, ...a) {
  if (/^electron$/.test(req)) return { app: { getVersion: () => pkg.version, isPackaged: false, getPath: () => RAIZ }, dialog: {}, BrowserWindow: function () {} };
  if (/config-store$|state-store$|task-queue$|window-detect$|powershell-pool$/.test(req)) return { get: (k, d) => d, set() {}, pause() {}, resume() {}, exec: async () => '' };
  return orig.call(this, req, ...a);
};
try {
  const fb = require('../src/main/features/feedback-webhook');
  const t = fb.infoTipo;
  checa('feedback: bug → 🐛 Relatório de bug', t('bug').title === '🐛 Relatório de bug');
  checa('feedback: reclamar → 😤 Reclamação', t('reclamar').title === '😤 Reclamação' && t('complaint').title === '😤 Reclamação');
  checa('feedback: feedback → 💡 Sugestão / Feedback', t('feedback').title === '💡 Sugestão / Feedback' && t('sugestão').title === '💡 Sugestão / Feedback');
  checa('feedback: cores diferentes', new Set([t('bug').color, t('reclamar').color, t('feedback').color]).size === 3);
} catch (e) { falha('feedback-webhook', e.message); }
try {
  const au = require('../src/main/utils/auto-updater');
  checa('atualize-se reconhecido', ['atualize-se', 'Atualize-se.', 'verificar atualização', 'checar atualizações'].every(au.ehComandoAtualizar));
  checa('"abrir diário" não é atualização', !au.ehComandoAtualizar('abrir diário'));
} catch (e) { falha('auto-updater', e.message); }
try {
  const th = require('../src/main/scheduler/game-throttle');
  if (th.refreshPatterns) th.refreshPatterns();
  const fg = { processName: 'Hades', title: 'x', exePath: 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Hades\\Hades.exe', fullscreen: true, exclusive: false };
  checa('jogo em steamapps\\common (tela cheia) é detectado', th._detecta && th._detecta(fg) === 'pasta-jogo');
  checa('launcher da Riot não é jogo', th._detecta && th._detecta({ processName: 'RiotClientServices', title: '', exePath: 'D:\\Riot Games\\Riot Client\\RiotClientServices.exe', fullscreen: true }) === null);
  checa('cliente do LoL (lobby) não é jogo', th._detecta && th._detecta({ processName: 'LeagueClientUx', title: 'League of Legends', exePath: 'D:\\Riot Games\\League of Legends\\LeagueClientUx.exe', fullscreen: true }) === null);
  checa('partida do LoL é jogo', th._detecta && th._detecta({ processName: 'League of Legends', title: 'League of Legends (TM) Client', exePath: 'D:\\Riot Games\\League of Legends\\Game\\League of Legends.exe', fullscreen: true }) === 'processo');
} catch (e) { falha('game-throttle', e.message); }
Module._load = orig;

console.log('5) Chat aberto da barra (simulado)');
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'chat-simulado.js')], { encoding: 'utf8', cwd: RAIZ });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('"Quem é você?" e "O que acha da Lily?" chegam no ai-router e voltam com resposta');
  else falha('chat-simulado.js', saida.split('\n').filter((l) => /FALHA|ERRO/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'ordem-comandos.js')], { encoding: 'utf8', cwd: RAIZ });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('ordem dos comandos da barra (gatilhos, atalhos, cérebro, ML, skills, IA) — tests/ordem-comandos.js');
  else falha('ordem-comandos.js', saida.split('\n').filter((l) => /FALHA|ERRO/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'lembrancas-jogos.js')], { encoding: 'utf8', cwd: RAIZ });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('lembranças de partidas: sem repetir, derrota raramente, "esquece essa partida" — tests/lembrancas-jogos.js');
  else falha('lembrancas-jogos.js', saida.split('\n').filter((l) => /FALHA|ERRO/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'launcher-janelas.js')], { encoding: 'utf8', cwd: RAIZ });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('"abrir clip studio" abre o Paint; lista de janelas com reserva sem C# — tests/launcher-janelas.js');
  else falha('launcher-janelas.js', saida.split('\n').filter((l) => /FALHA|ERRO/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'ajudantes-galeria.js')], { encoding: 'utf8', cwd: RAIZ });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('ajudantes grátis da Galeria (Gemini do dia em lote, NVIDIA) — tests/ajudantes-galeria.js');
  else falha('ajudantes-galeria.js', saida.split('\n').filter((l) => /FALHA|ERRO/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'ia-livre.js')], { encoding: 'utf8', cwd: RAIZ });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('IAs grátis na frente da cadeia (Groq, Cerebras, NVIDIA) e "Testar" das chaves — tests/ia-livre.js');
  else falha('ia-livre.js', saida.split('\n').filter((l) => /FALHA|ERRO/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'extensao-arrastar.js')], { encoding: 'utf8', cwd: RAIZ });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('extensão de arrastar (versões maiores, Referer, imagem preguiçosa, sem lag) — tests/extensao-arrastar.js');
  else falha('extensao-arrastar.js', saida.split('\n').filter((l) => /FALHA|ERRO/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'arrastar-universal.js')], { encoding: 'utf8', cwd: RAIZ });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('arrastar de qualquer programa (borda, mascote, salvar arquivo/bytes/endereço) — tests/arrastar-universal.js');
  else falha('arrastar-universal.js', saida.split('\n').filter((l) => /FALHA|ERRO/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'galeria-sozinha.js')], { encoding: 'utf8', cwd: RAIZ });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('Galeria sozinha (dados separados, portátil, só a Galeria liga) — tests/galeria-sozinha.js');
  else falha('galeria-sozinha.js', saida.split('\n').filter((l) => /FALHA|ERRO/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'busca-arquivos.js')], { encoding: 'utf8', cwd: RAIZ });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('achar arquivos no PC (índice compacto, frase → filtros, processo separado, comando) — tests/busca-arquivos.js');
  else falha('busca-arquivos.js', saida.split('\n').filter((l) => /FALHA|ERRO/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'mudo.js')], { encoding: 'utf8', cwd: RAIZ });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('botão de mudo / "cala a boca" (sem voz e sem comentários sozinho) — tests/mudo.js');
  else falha('mudo.js', saida.split('\n').filter((l) => /FALHA|ERRO/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'hardware.js')], { encoding: 'utf8', cwd: RAIZ });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('detector de hardware e teto de RAM (modo economia volta sozinho) — tests/hardware.js');
  else falha('hardware.js', saida.split('\n').filter((l) => /FALHA|ERRO/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'avisos-claude.js')], { encoding: 'utf8', cwd: RAIZ });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('Du-Du avisa quando o Claude termina algo (.avisos-claude) — tests/avisos-claude.js');
  else falha('avisos-claude.js', saida.split('\n').filter((l) => /FALHA|ERRO/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'desenho-quieto.js')], { encoding: 'utf8', cwd: RAIZ });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('quieto enquanto desenho (tela cheia/maximizado) — tests/desenho-quieto.js');
  else falha('desenho-quieto.js', saida.split('\n').filter((l) => /FALHA|ERRO/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'ipc-registro.js')], { encoding: 'utf8', cwd: RAIZ });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('registro dos canais: nenhum registrado duas vezes (ipc-registry + ipc/barra + ipc/janelas-v1) — tests/ipc-registro.js');
  else falha('ipc-registro.js', saida.split('\n').filter((l) => /FALHA|ERRO/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'ia-dorme.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 60000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('modelo de sentido dorme parado e acorda sozinho; busca por imagem só carrega na vez — tests/ia-dorme.js');
  else falha('ia-dorme.js', saida.split('\n').filter((l) => /FALHA|ERRO/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'quadros-video.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 120000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('quadros de vídeo: baixa pelo baixador do amigo e separa com o ffmpeg — tests/quadros-video.js');
  else falha('quadros-video.js', saida.split('\n').filter((l) => /FALHA|ERRO/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'companion-vivo.js')], { encoding: 'utf8', cwd: RAIZ });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('Du-Du vivo: jogar (cai e quica), andar pelo chão, carinho, desliga — tests/companion-vivo.js');
  else falha('companion-vivo.js', saida.split('\n').filter((l) => /FALHA|ERRO/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'arraste-mascote.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 30000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('arrastar o mascote: gruda no mouse sem atraso e arremessa com a velocidade certa — tests/arraste-mascote.js');
  else falha('arraste-mascote.js', saida.split('\n').filter((l) => /FALHA|ERRO/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'cursores-tema.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 60000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('cursores: os 17 do Windows em todos os estilos e um cursor do estilo para cada ação nas janelas — tests/cursores-tema.js');
  else falha('cursores-tema.js', saida.split('\n').filter((l) => /FALHA|ERRO/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'barra-limpa.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 30000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('barra limpa: sem enfeites empilhados por padrão, japonês e glitches mantidos, água no Aqua — tests/barra-limpa.js');
  else falha('barra-limpa.js', saida.split('\n').filter((l) => /FALHA|ERRO/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'atalho-companheiro.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 30000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('atalho no modo companheiro: abre o chat do mascote (e a barra, se não der) — tests/atalho-companheiro.js');
  else falha('atalho-companheiro.js', saida.split('\n').filter((l) => /FALHA|ERRO/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'voz-rapida.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 30000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('voz mais rápida: 1ª frase antes, F1/Dudu interrompe, enchimento — tests/voz-rapida.js');
  else falha('voz-rapida.js', saida.split('\n').filter((l) => /FALHA|ERRO/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'dudu3d.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 60000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('Du-Du 3D: 4 roupas abrem com as 40 animações, loops fecham, figurinhas da barra, mascote ligado — tests/dudu3d.js');
  else falha('dudu3d.js', saida.split('\n').filter((l) => /FALHA|ERRO/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'barra-no-mascote.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 30000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('modo companheiro: barra de verdade colada no mascote, sem Du-Du duplo — tests/barra-no-mascote.js');
  else falha('barra-no-mascote.js', saida.split('\n').filter((l) => /FALHA|ERRO/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'bola.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 30000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('bolinha de tênis: cai, quica, para na barra de tarefas, pega/solta, barra e bandeja — tests/bola.js');
  else falha('bola.js', saida.split('\n').filter((l) => /FALHA|ERRO/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'janelas-plataforma.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 30000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('janelas como plataformas: pousa no topo, cai fora, anda só em cima — tests/janelas-plataforma.js');
  else falha('janelas-plataforma.js', saida.split('\n').filter((l) => /FALHA|ERRO/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'dado.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 30000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('dado D20: rola, cai no número sorteado, barra e bandeja — tests/dado.js');
  else falha('dado.js', saida.split('\n').filter((l) => /FALHA|ERRO/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'tenis.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 30000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('partida de tênis: dois Du-Dus, bola em arco exato até a raquete — tests/tenis.js');
  else falha('tenis.js', saida.split('\n').filter((l) => /FALHA|ERRO/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'atalhos.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 60000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('Configurações → Atalhos: barra, Lembretes, voz e roda — tests/atalhos.js');
  else falha('atalhos.js', saida.split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'pureref.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 60000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('varal + PureRef: abrir, prévia, trazer e mandar imagens pela linha de comando do PureRef — tests/pureref.js');
  else falha('pureref.js', saida.split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'mural.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 60000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('mural: grava limpo, copia arquivos, diário, Tarefas e barra — tests/mural.js');
  else falha('mural.js', saida.split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'roda.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 60000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('roda de programas: atalho, fatias pela direção do mouse, páginas, fecha com Esc — tests/roda.js');
  else falha('roda.js', saida.split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'gravar-tela.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 60000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('gravar a tela → GIF no Eizou (gdigrab, tamanho par, rodela e barra) — tests/gravar-tela.js');
  else falha('gravar-tela.js', saida.split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'eizou-corpo.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 60000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('Eizou › Rastrear o corpo: VitPose numa linha separada, esqueleto no GIF ref e na camada Corpo — tests/eizou-corpo.js');
  else falha('eizou-corpo.js', saida.split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'icones-tela.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 60000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('tela Ícones: trocar, voltar, pacote .zip, SVG limpo e botões da barra nos estilos novos — tests/icones-tela.js');
  else falha('icones-tela.js', saida.split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'galeria-videos.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 60000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('galeria: vídeos (miniatura pelo ffmpeg, aba, player) e pasta do Pinterest pelo link — tests/galeria-videos.js');
  else falha('galeria-videos.js', saida.split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'mural-extras.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 60000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('mural: desenho, vídeo/áudio, comentários, minimapa, páginas, tabelas e PDF — tests/mural-extras.js');
  else falha('mural-extras.js', saida.split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'eizou-camera.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 60000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('câmera do Eizou: chaves, ritmo, teclas, giro e exportar pela câmera — tests/eizou-camera.js');
  else falha('eizou-camera.js', saida.split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
  const rmc = spawnSync(process.execPath, [path.join(__dirname, 'mural-colar.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 60000 });
  if (rmc.status === 0) passa('mural: Galeria manda para o mural aberto, Ctrl+V/arrastar imagem sem a Galeria, título arrasta — tests/mural-colar.js');
  else falha('mural-colar.js', ((rmc.stdout || '') + (rmc.stderr || '')).split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
  const rdt = spawnSync(process.execPath, [path.join(__dirname, 'diario-titulos.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 90000 });
  if (rdt.status === 0) passa('diário: o Du-Du dá nome às entradas sem título (sem trocar o seu) — tests/diario-titulos.js');
  else falha('diario-titulos.js', ((rdt.stdout || '') + (rdt.stderr || '')).split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
  const rog = spawnSync(process.execPath, [path.join(__dirname, 'obsidian-grafo.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 60000 });
  if (rog.status === 0) passa('obsidian: grafo do Mural (Mural → murais → tópicos como notas ligadas) — tests/obsidian-grafo.js');
  else falha('obsidian-grafo.js', ((rog.stdout || '') + (rog.stderr || '')).split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
  const rve = spawnSync(process.execPath, [path.join(__dirname, 'versao-estavel.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 90000 });
  if (rve.status === 0) passa('versão estável: voltar para a última publicada (cópia .estavel + Du-Du.bat) — tests/versao-estavel.js');
  else falha('versao-estavel.js', ((rve.stdout || '') + (rve.stderr || '')).split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
  const rmn = spawnSync(process.execPath, [path.join(__dirname, 'mural-notion.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 60000 });
  if (rmn.status === 0) passa('mural: funções do Notion num módulo à parte (propriedades, visões, [[links]], menu /) — tests/mural-notion.js');
  else falha('mural-notion.js', ((rmn.stdout || '') + (rmn.stderr || '')).split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
  const rea = spawnSync(process.execPath, [path.join(__dirname, 'eizou-animacao.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 60000 });
  if (rea.status === 0) passa('Eizou: chave/quebra/intermediário, cebola só chaves, régua de espaçamento — tests/eizou-animacao.js');
  else falha('eizou-animacao.js', ((rea.stdout || '') + (rea.stderr || '')).split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
  const red = spawnSync(process.execPath, [path.join(__dirname, 'eizou-dicas.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 60000 });
  if (red.status === 0) passa('Eizou: dicas de animação dos livros (texto próprio, página certa) — tests/eizou-dicas.js');
  else falha('eizou-dicas.js', ((red.stdout || '') + (red.stderr || '')).split('\n').filter((l) => /FALHOU|Error/.test(l)).slice(0, 3).join(' | '));
  const rmg = spawnSync(process.execPath, [path.join(__dirname, 'mural-grafo.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 60000 });
  if (rmg.status === 0) passa('mural: grafo como o do Obsidian (Mural → murais → cartões) — tests/mural-grafo.js');
  else falha('mural-grafo.js', ((rmg.stdout || '') + (rmg.stderr || '')).split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
  const rvl = spawnSync(process.execPath, [path.join(__dirname, 'voz-local.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 60000 });
  if (rvl.status === 0) passa('voz local: exportar sem chaves, importar no XTTS de outro PC — tests/voz-local.js');
  else falha('voz-local.js', ((rvl.stdout || '') + (rvl.stderr || '')).split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
  const rpd = spawnSync(process.execPath, [path.join(__dirname, 'eizou-persp-detectar.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 60000 });
  if (rpd.status === 0) passa('detectar perspectiva: pontos de fuga, lente, horizonte, giro e 3º ponto — tests/eizou-persp-detectar.js');
  else falha('eizou-persp-detectar.js', ((rpd.stdout || '') + (rpd.stderr || '')).split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
  const rpo = spawnSync(process.execPath, [path.join(__dirname, 'eizou-persp-objetos.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 60000 });
  if (rpo.status === 0) passa('objetos de perspectiva: câmera normal/olho de peixe/isométrica, chão, pontos de fuga — tests/eizou-persp-objetos.js');
  else falha('eizou-persp-objetos.js', ((rpo.stdout || '') + (rpo.stderr || '')).split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
  const rvi = spawnSync(process.execPath, [path.join(__dirname, 'eizou-vista.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 60000 });
  if (rvi.status === 0) passa('Eizou: réguas, perspectiva, objetos 3D e detecção acompanham zoom, arrasto, giro e espelho — tests/eizou-vista.js');
  else falha('eizou-vista.js', ((rvi.stdout || '') + (rvi.stderr || '')).split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'roda-pontos.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 60000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('Eizou e réguas: pontos de fuga arrastáveis direto, sub-arco Réguas / Layout na roda e detecção sem caixa 3D — tests/roda-pontos.js');
  else falha('roda-pontos.js', saida.split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'icones-kit-2000.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 60000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('ícones dos programas para Autômato e Anos 2000: todo estilo, todo programa — tests/icones-kit-2000.js');
  else falha('icones-kit-2000.js', saida.split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'reguas-elipse.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 60000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('régua de elipse: largura e altura no próprio eixo, losango gira, Shift círculo — tests/reguas-elipse.js');
  else falha('reguas-elipse.js', saida.split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'reguas-rastreio.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 60000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('réguas: tracking (T, realinhar, acompanhamento no Clip e worker) — tests/reguas-rastreio.js');
  else falha('reguas-rastreio.js', saida.split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'eizou-extras.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 60000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('Eizou › extras em módulos (câmera, guias, perspectiva): só desenham por cima, desligam sozinhos se derem erro — tests/eizou-extras.js');
  else falha('eizou-extras.js', saida.split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'rastro.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 60000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('rastro de queda: diz o que o Du-Du fazia quando caiu, sem nome de usuário — tests/rastro.js');
  else falha('rastro.js', saida.split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'eizou-video.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 60000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('Eizou: vídeo → GIF (metadados do ffmpeg, cenas, recorte) — tests/eizou-video.js');
  else falha('eizou-video.js', saida.split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'busca-web.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 60000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('busca de imagens e GIFs na internet (Openverse, Wikimedia, Safebooru, Sakugabooru; só SFW) — tests/busca-web.js');
  else falha('busca-web.js', saida.split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'capa-cor.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 60000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('Cor da música: a barra usa a cor da capa do Spotify — tests/capa-cor.js');
  else falha('capa-cor.js', saida.split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'galeria-pinterest.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 60000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('Galeria no estilo Pinterest: modo pin, abas de pastas e vista Pastas com capas — tests/galeria-pinterest.js');
  else falha('galeria-pinterest.js', saida.split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'sons-ui.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 60000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('sons dos programas, engrenagem, bandeja e subdivisões da roda — tests/sons-ui.js');
  else falha('sons-ui.js', saida.split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'obsidian.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 60000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('Obsidian: Nebulosa ↔ quadro (.canvas), diário e tarefas em notas, escolher o vault — tests/obsidian.js');
  else falha('obsidian.js', saida.split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'galeria-organiza.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 60000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('Galeria: Organizar sozinha (grupos de parecidas com nome pelas tags) — tests/galeria-organiza.js');
  else falha('galeria-organiza.js', saida.split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'bancada-pinceis.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 60000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('Bancada: pincéis (motor, sub-ferramentas, importar do Clip Studio), Editar e linha do tempo por camada — tests/bancada-pinceis.js');
  else falha('bancada-pinceis.js', saida.split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'estilo-asfalto.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 60000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('estilo de barra Asfalto completo (barra, roda, Aparência, ícones, leitor, cursores) — tests/estilo-asfalto.js');
  else falha('estilo-asfalto.js', saida.split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'bancada.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 60000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('bancada refeita: projeto, salvar, exportar, GIF ref, dentro do Du-Du e sozinha — tests/bancada.js');
  else falha('bancada.js', saida.split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'dados-historico.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 60000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('fase 0 parte 3: histórico de mudanças e voltar versão — tests/dados-historico.js');
  else falha('dados-historico.js', saida.split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'leitor-folio.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 60000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('leitor estilo Folio: estante 3D, página virando e anotações por livro — tests/leitor-folio.js');
  else falha('leitor-folio.js', saida.split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'editor-barra.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 60000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('editor da barra: trocas por cima do estilo, meus estilos, exportar/importar — tests/editor-barra.js');
  else falha('editor-barra.js', saida.split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'galeria-estilos.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 60000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('galeria: categoria Estilo pelo CLIP, correção à mão e estilos próprios — tests/galeria-estilos.js');
  else falha('galeria-estilos.js', saida.split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'projetos-fase3.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 60000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('projetos: marcos, página do projeto, Hoje, Ano, resumo da manhã e comandos da barra — tests/projetos-fase3.js');
  else falha('projetos-fase3.js', saida.split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'ponte.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 60000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('"Mandar para…": Galeria, Tarefas, Nebulosa e Diário mandando itens uns para os outros — tests/ponte.js');
  else falha('ponte.js', saida.split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'tts-hits.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 60000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('cache de voz: a poda limpa também o contador de frases — tests/tts-hits.js');
  else falha('tts-hits.js', saida.split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'projetos-fase1.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 60000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('Projetos fase 1: quadro, estado, prazo, prioridade, subtarefas e registro no diário — tests/projetos-fase1.js');
  else falha('projetos-fase1.js', saida.split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'tema-aleatorio-voz.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 60000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('tema aleatório ao abrir a barra funciona; voz das respostas em Configurações — tests/tema-aleatorio-voz.js');
  else falha('tema-aleatorio-voz.js', saida.split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'voz-fish-lenta.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 60000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('voz: Fish lento não derruba tudo para a voz reserva (limite adaptável, cache, troca de modelo) — tests/voz-fish-lenta.js');
  else falha('voz-fish-lenta.js', saida.split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
  const rp = spawnSync(process.execPath, [path.join(__dirname, 'voz-fish-prosodia.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 60000 });
  if (rp.status === 0) passa('voz: modelo grátis do Fish sem prosody.volume, e sem prosódia quando o Fish recusa — tests/voz-fish-prosodia.js');
  else falha('voz-fish-prosodia.js', ((rp.stdout || '') + (rp.stderr || '')).split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'galeria-ocultar.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 60000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('Galeria: ocultar imagens, ignorar subpastas e pastas ocultas do Windows — tests/galeria-ocultar.js');
  else falha('galeria-ocultar.js', saida.split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'estilo-liquido.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 30000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('estilo de barra Vidro Líquido (foto, lente, tom da letra) — tests/estilo-liquido.js');
  else falha('estilo-liquido.js', saida.split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'estilo-lamina.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 30000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('estilo de barra Lâmina Verde completo (barra, Aparência, ícones, leitor) — tests/estilo-lamina.js');
  else falha('estilo-lamina.js', saida.split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'galeria-leitura-leve.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 60000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('Galeria lê as pastas em ritmo leve, com faixa e pausa — tests/galeria-leitura-leve.js');
  else falha('galeria-leitura-leve.js', saida.split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'vigia-problemas.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 30000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('algo deu errado: o Du-Du sugere o relatório (com limites) — tests/vigia-problemas.js');
  else falha('vigia-problemas.js', saida.split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'diagnostico-relatorio.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 30000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('bug reportado leva o diagnóstico (Galeria, travadas, placa, memória), limpo — tests/diagnostico-relatorio.js');
  else falha('diagnostico-relatorio.js', saida.split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'microfone.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 30000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('microfone escolhido nas Configurações vale no F1 e na escuta — tests/microfone.js');
  else falha('microfone.js', saida.split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'calendario.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 30000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('calendário: datas especiais (Feliz Natal na véspera), uma vez por dia — tests/calendario.js');
  else falha('calendario.js', saida.split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'dados.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 60000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('camada de dados (Fase 0): gravação atômica com .bak, arquivo estragado não apaga nada — tests/dados.js');
  else falha('dados.js', saida.split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'galeria-duplicadas.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 120000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('Galeria → Duplicadas: mesmos grupos, sem travar com muitas fotos — tests/galeria-duplicadas.js');
  else falha('galeria-duplicadas.js', saida.split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'volei.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 60000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('partida de vôlei: dupla × dupla, bola na mão no contato e por cima da rede — tests/volei.js');
  else falha('volei.js', saida.split('\n').filter((l) => /FALHA|ERRO|Error/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'marcar-sozinho.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 30000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0 && !/sem gancho/.test(saida)) passa('marcar sozinho: 1x por dia, PC parado e fora de jogo, só o novo, teto de US$ 0,05 — tests/marcar-sozinho.js');
  else falha('marcar-sozinho.js', saida.split('\n').filter((l) => /FALHA|ERRO|sem gancho/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'animatrix-coluna.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 30000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('Animatrix: "abrir animatrix" acha o .exe; ícone na coluna ao lado da barra só se ele existir — tests/animatrix-coluna.js');
  else falha('animatrix-coluna.js', saida.split('\n').filter((l) => /FALHA|ERRO/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'galeria-1clique.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 30000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('Galeria: 1 clique abre a imagem; puxar a imagem aberta leva o arquivo inteiro (PureRef) — tests/galeria-1clique.js');
  else falha('galeria-1clique.js', saida.split('\n').filter((l) => /FALHA|ERRO/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'animacoes-arraste.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 30000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('animações dos arrastes: levanta e pousa (Galeria, barra), painel em cascata e pasta que engole — tests/animacoes-arraste.js');
  else falha('animacoes-arraste.js', saida.split('\n').filter((l) => /FALHA|ERRO/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'avisos-lembretes.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 30000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('avisos dos lembretes: tocam com o quadro fechado, aparecem na barra e no Windows, aviso único repete e some — tests/avisos-lembretes.js');
  else falha('avisos-lembretes.js', saida.split('\n').filter((l) => /FALHA|ERRO/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'faseE-janelas.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 30000 });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('fase E: Configurações com busca e "Mais usados", boas-vindas que cabem, Lembretes com campo rápido, Mixer enxuto — tests/faseE-janelas.js');
  else falha('faseE-janelas.js', saida.split('\n').filter((l) => /FALHA|ERRO/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'lembretes-arquivo.js')], { encoding: 'utf8', cwd: RAIZ });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('lembretes em arquivo, com .bak e migração sem apagar o localStorage — tests/lembretes-arquivo.js');
  else falha('lembretes-arquivo.js', saida.split('\n').filter((l) => /FALHA|ERRO/.test(l)).slice(0, 3).join(' | '));
}
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'aprender.js')], { encoding: 'utf8', cwd: RAIZ });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('lições passo a passo (aprender.html, "Tentar" na barra) — tests/aprender.js');
  else falha('aprender.js', saida.split('\n').filter((l) => /FALHA|ERRO/.test(l)).slice(0, 3).join(' | '));
}

function lista(dir, re, acc) {
  if (!fs.existsSync(dir)) return acc;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === '_tmp' || e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) lista(p, re, acc); else if (re.test(e.name)) acc.push(p);
  }
  return acc;
}
const rel = (f) => path.relative(RAIZ, f).replace(/\\/g, '/');

console.log('6) Arquivos .json');
{
  const jsons = [path.join(RAIZ, 'package.json')];
  ['src', 'extensao-pinterest', 'extensao-arrastar'].forEach((d) => lista(path.join(RAIZ, d), /\.json$/, jsons));
  let ruinsJ = 0;
  for (const f of jsons) {
    try { JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '')); } catch (e) { ruinsJ++; falha(rel(f), e.message); }
  }
  if (!ruinsJ) passa(jsons.length + ' arquivos .json válidos');
}

console.log('7) Scripts dentro das janelas (.html)');
{
  const vm = require('vm');
  let n = 0, ruinsH = 0;
  for (const f of lista(path.join(RAIZ, 'src', 'renderer'), /\.html$/, [])) {
    const html = fs.readFileSync(f, 'utf8');
    const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
    let m;
    while ((m = re.exec(html))) {
      const attrs = m[1];
      if (/\bsrc\s*=/i.test(attrs) || !m[2].trim()) continue;
      const tipo = (attrs.match(/type\s*=\s*["']?([^"'\s>]+)/i) || [])[1];
      if (tipo && !/^(text|application)\/javascript$/i.test(tipo)) continue;   // módulos e dados ficam de fora
      n++;
      try { new vm.Script(m[2], { filename: rel(f) }); } catch (e) { ruinsH++; falha(rel(f), e.message); }
    }
  }
  if (!ruinsH) passa(n + ' scripts de janelas compilam');
}

console.log('8) require() entre arquivos');
{
  let n = 0, ruinsR = 0;
  for (const f of lista(path.join(RAIZ, 'src'), /\.js$/, [])) {
    const src = fs.readFileSync(f, 'utf8');
    const re = /require\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)/g;
    let m;
    while ((m = re.exec(src))) {
      n++;
      const alvo = path.resolve(path.dirname(f), m[1]);
      const existe = [alvo, alvo + '.js', alvo + '.json', path.join(alvo, 'index.js')].some((x) => { try { return fs.statSync(x).isFile(); } catch (_) { return false; } });
      if (!existe) { ruinsR++; falha(rel(f), 'require("' + m[1] + '") não existe'); }
    }
  }
  if (!ruinsR) passa(n + ' require() apontam para arquivos que existem');
}

console.log('9) Canais entre janelas e o processo principal');
{
  const principal = lista(path.join(RAIZ, 'src', 'main'), /\.js$/, []).map((f) => fs.readFileSync(f, 'utf8')).join('\n');
  const canais = fs.readFileSync(path.join(RAIZ, 'src', 'preload', 'channels.js'), 'utf8');
  const preload = fs.readFileSync(path.join(RAIZ, 'src', 'preload', 'preload.js'), 'utf8');
  const usados = new Set();
  const re = /ipcRenderer\.(?:invoke|send|sendSync)\(\s*['"]([^'"]+)['"]/g;
  let m;
  while ((m = re.exec(preload))) usados.add(m[1]);
  const aparece = (c) => ["'", '"', '`'].some((q) => principal.includes(q + c + q)) || canais.includes("'" + c + "'") || canais.includes('"' + c + '"');
  const mortos = [...usados].filter((c) => !aparece(c));
  checa(usados.size + ' canais do preload existem no processo principal', !mortos.length, 'sem quem responda: ' + mortos.join(', '));
}

console.log('10) Publicação (comandos)');
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'test-release-publisher.js')], { encoding: 'utf8', cwd: RAIZ });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0 && !/✗|FALHOU|falhou:/i.test(saida)) passa('test-release-publisher.js');
  else falha('test-release-publisher.js', saida.split('\n').filter((l) => /✗|FALH|Erro/i.test(l)).slice(0, 3).join(' | '));
}

console.log('11) .gitignore');
{
  let gi = '';
  try { gi = fs.readFileSync(path.join(RAIZ, '.gitignore'), 'utf8'); } catch (_) {}
  checa('backups de código fora do git (backups-codigo/)', /^backups-codigo\/?\s*$/m.test(gi), 'adicione "backups-codigo/" ao .gitignore');
}

console.log('12) erros que antes sumiam vão para o log (utils/aviso-erro)');
{
  const A = require(path.join(RAIZ, 'src', 'main', 'utils', 'aviso-erro'));
  const avisos = []; const orig = console.warn; console.warn = (m) => avisos.push(String(m));
  try { A._teste.limpa(); for (let i = 0; i < 250; i++) A.avisa('teste:1', new Error('boom')); A.avisa('teste:2', 'outro'); A.avisa(null, undefined); A.gravaResumo(); }
  finally { console.warn = orig; A._teste.limpa(); }
  /* teste:1 → 1ª, 10 e 100 vezes, e o resumo com 250; teste:2 e o null → 1 cada */
  checa('grava a 1ª vez e conta as repetições (não enche o log)', avisos.length === 6 && /teste:1: boom$/.test(avisos[0]) && /\(100 vezes\)/.test(avisos[2] || '') && avisos.some((a) => /teste:1: boom \(250 vezes\)/.test(a)), avisos.length + ' avisos: ' + avisos.join(' | '));
  checa('nunca joga erro, nem com entrada estranha', true);
  const errados = [];
  for (const f of lista(path.join(RAIZ, 'src'), /\.js$/, [])) {
    if (/aviso-erro\.js$/.test(f)) continue;   // o próprio módulo só tem o exemplo no comentário
    fs.readFileSync(f, 'utf8').split(/\r?\n/).forEach((l, i) => {
      for (const m of l.matchAll(/_avisaErro\('[^':]+:([^']+)'/g)) if (m[1] !== String(i + 1)) errados.push(rel(f) + ':' + (i + 1) + ' diz ' + m[1]);
    });
  }
  checa('o "arquivo:linha" de cada aviso aponta a linha certa', !errados.length, errados.slice(0, 3).join(', ') + ' (rode: node tests/renumera-avisos.js)');
}

console.log('13) torneira dos erros em silêncio');
{
  const C = require(path.join(__dirname, 'catches-silenciosos.js'));
  const r = C.contar(RAIZ);
  checa('catches silenciosos: ' + r.total + ' (limite ' + C.LIMITE + ')', r.total <= C.LIMITE,
    'subiu ' + (r.total - C.LIMITE) + '. Registre com _avisaErro(\'arquivo:linha\', e) ou marque /* esperado: motivo */ — veja: node tests/catches-silenciosos.js --todos');
  if (r.total < C.LIMITE) console.log('       (dá para baixar o LIMITE em tests/catches-silenciosos.js para ' + r.total + ')');
  const s = spawnSync(process.execPath, [path.join(__dirname, 'erros-no-log.js')], { encoding: 'utf8', cwd: RAIZ, timeout: 60000 });
  const saida = (s.stdout || '') + (s.stderr || '');
  checa('falha provocada em voz, cérebro e atualização aparece no log — tests/erros-no-log.js', s.status === 0, saida.split('\n').filter((l) => /FALHA|Error/.test(l)).slice(0, 3).join(' | '));
}

console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
process.exit(falhas ? 1 : 0);
