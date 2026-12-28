'use strict';
/**
 * @module release-publisher
 * @description Publica atualizações automaticamente no GitHub (pequenolil/Dudu-v2).
 * 
 * Comandos reconhecidos:
 *   - "upar atualização"
 *   - "publicar atualização"
 *   - "subir atualização"
 *   - Com descrição opcional: "upar atualização: melhorei a voz"
 * 
 * Pipeline:
 *   1. Verifica ambiente (git, GH_TOKEN, pasta do código-fonte)
 *   2. Incrementa versão no package.json (patch)
 *   3. Adiciona entrada em release-notes.json
 *   4. Executa npm test
 *   5. Faz commit e push
 *   6. Executa electron-builder em segundo plano
 *   7. Notifica quando terminar
 */

const fs = require('fs');
const path = require('path');
const { spawn, execSync } = require('child_process');
const { app } = require('electron');

const companion = require('./companion');

// Cache do status de desenvolvedor
let _isDev = null;
let _lastCheck = 0;

/**
 * Verifica se está rodando a partir da pasta do código-fonte (não é instalado/empacotado).
 * @returns {boolean}
 */
function isDevEnvironment() {
  const now = Date.now();
  if (_isDev !== null && now - _lastCheck < 30000) return _isDev;
  
  _lastCheck = now;
  
  // Verifica se está empacotado
  if (app.isPackaged) {
    _isDev = false;
    return false;
  }
  
  // Verifica se tem .git na raiz
  const raiz = path.join(__dirname, '..', '..', '..');
  const gitPath = path.join(raiz, '.git');
  
  try {
    _isDev = fs.existsSync(gitPath) && fs.statSync(gitPath).isDirectory();
    return _isDev;
  } catch (_) {
    _isDev = false;
    return false;
  }
}

/**
 * Lê o GH_TOKEN do Registro do Windows se não estiver no ambiente atual.
 * @returns {string|null}
 */
function getGithubToken() {
  // Primeiro tenta pegar do ambiente atual
  let token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
  if (token) return token;
  
  // Se vazio/desatualizado, lê direto do Registro do Windows
  try {
    const result = execSync('reg query "HKCU\\Environment" /v GH_TOKEN', { 
      encoding: 'utf8', 
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true 
    });
    
    // Formato: "    GH_TOKEN    REG_SZ    ghp_xxxxxxxxxxxxx"
    const match = result.match(/GH_TOKEN\s+REG_SZ\s+(.+)/i);
    if (match && match[1]) {
      token = match[1].trim();
      if (token) return token;
    }
  } catch (_) {
    // Chave não existe ou erro de leitura
  }
  
  return null;
}

/**
 * Verifica se o GH_TOKEN está configurado.
 * @returns {boolean}
 */
function hasGithubToken() {
  return !!getGithubToken();
}

/**
 * Incrementa a versão patch no package.json.
 * @param {string} raiz - Pasta raiz do projeto
 * @returns {{ versaoAntiga: string, versaoNova: string }}
 */
function incrementarVersao(raiz) {
  const pkgPath = path.join(raiz, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  
  const versaoAntiga = pkg.version;
  const partes = versaoAntiga.split('.');
  
  if (partes.length !== 3) {
    throw new Error('Versão no package.json está em formato inválido: ' + versaoAntiga);
  }
  
  // Incrementa o patch — a não ser que já exista nota escrita à mão para uma versão mais nova (ex.: "2.2.0"
  // numa atualização grande): aí publica direto essa (a maior delas; as notas das intermediárias também aparecem
  // para quem atualiza, porque o aviso junta todas as versões entre a antiga e a nova).
  partes[2] = String(parseInt(partes[2], 10) + 1);
  let versaoNova = partes.join('.');
  try {
    const notas = JSON.parse(fs.readFileSync(path.join(raiz, 'src', 'release-notes.json'), 'utf8'));
    const num = (v) => v.split('.').map((x) => parseInt(x, 10));
    const maior = (a, b) => { const pa = num(a), pb = num(b); for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] > pb[i]; return false; };
    for (const v of Object.keys(notas)) {
      const n = notas[v];
      if (!/^\d+\.\d+\.\d+$/.test(v) || !n || !n.resumo || !Array.isArray(n.novidades) || !n.novidades.length) continue;
      if (maior(v, versaoAntiga) && maior(v, versaoNova)) versaoNova = v;
    }
  } catch (_) { /* sem notas: segue no patch */ }
  
  pkg.version = versaoNova;
  fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf8');
  
  return { versaoAntiga, versaoNova };
}

/* Partes do app por caminho de arquivo (a primeira que bater vale). Testes, docs e a própria nota não contam. */
const _AREAS = [
  [/whisper|voz-entrada|wake|stt/i, 'Reconhecimento de voz'],
  [/tts|fish|fila-fala|voice/i, 'Voz do Du-Du'],
  [/notes\.html|lembrete/i, 'Lembretes'],
  [/pomodoro|timer/i, 'Pomodoro'],
  [/ytmusic|spotify|music|musica/i, 'Música'],
  [/rocket|game|jogo|lol|league|valorant/i, 'Modo jogo'],
  [/companion|companheiro/i, 'Modo companheiro'],
  [/screen-comments|espiar|watch-together/i, 'Comentários da tela'],
  [/ml-brain|ai-router|cloud-provider|[\\/]ai[\\/]|chat/i, 'Conversa com a IA'],
  [/feedback|logger/i, 'Relatório de bugs'],
  [/auto-updater|release-publisher/i, 'Atualizações'],
  [/onboarding|tutorial/i, 'Primeiros passos'],
  [/settings|config|liga-desliga/i, 'Configurações'],
  [/renderer[\\/]command|v1-command|extras/i, 'Barra de comandos'],
  [/^src[\\/]/i, 'Ajustes gerais']
];

const _juntaE = (l) => l.length <= 1 ? (l[0] || '') : l.slice(0, -1).join(', ') + ' e ' + l[l.length - 1];

/**
 * Partes do app com arquivos mudados desde a última publicação ("release: v…"), incluindo o que ainda não foi commitado.
 * @returns {string[]} nomes amigáveis, sem repetir ("Ajustes gerais" por último); [] se o git não responder
 */
function areasMudadas(raiz) {
  const git = (cmd) => { try { return execSync(cmd, { cwd: raiz, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }).toString(); } catch (_) { return ''; } };
  const arquivos = new Set();
  const ultimo = git('git log -1 --format=%H --grep="^release: v"').trim();
  if (/^[0-9a-f]{7,40}$/i.test(ultimo)) git('git diff --name-only ' + ultimo + ' HEAD').split(/\r?\n/).forEach((f) => f && arquivos.add(f.trim()));
  git('git status --porcelain -uall').split(/\r?\n/).forEach((l) => {
    let f = l.slice(3).trim();
    if (!f) return;
    if (f.includes(' -> ')) f = f.split(' -> ').pop();
    arquivos.add(f.replace(/^"|"$/g, ''));
  });
  const achadas = [];
  for (const f of arquivos) {
    if (!/^src[\\/]/i.test(f) || /release-notes\.json$/i.test(f)) continue;
    const a = _AREAS.find(([re]) => re.test(f));
    if (a && !achadas.includes(a[1])) achadas.push(a[1]);
  }
  const i = achadas.indexOf('Ajustes gerais');
  if (i >= 0 && achadas.length > 1) { achadas.splice(i, 1); achadas.push('Ajustes gerais'); }
  return achadas;
}

/**
 * Adiciona entrada no release-notes.json.
 * @param {string} raiz - Pasta raiz do projeto
 * @param {string} versao - Nova versão
 * @param {string} descricao - Descrição da atualização
 */
function adicionarNota(raiz, versao, descricao) {
  const notasPath = path.join(raiz, 'src', 'release-notes.json');
  let notas = {};
  
  try {
    notas = JSON.parse(fs.readFileSync(notasPath, 'utf8'));
  } catch (_) {
    // Se não existir, cria novo
  }
  
  // Nota já escrita à mão para esta versão (com a lista de novidades): sem descrição no comando, ela fica como está.
  const existente = notas[versao];
  if (!descricao && existente && existente.resumo && Array.isArray(existente.novidades) && existente.novidades.length) return;

  // Sem descrição: monta a nota pelas partes do app que mudaram desde a última publicação (antes era só
  // "Melhorias e correções gerais.", e o Du-Du anunciava a atualização sem dizer nada).
  const areas = descricao ? [] : areasMudadas(raiz);
  const desc = descricao || (areas.length ? 'Correções e melhorias em: ' + _juntaE(areas.map((a) => a.toLowerCase())) + '.' : 'Melhorias e correções gerais.');
  
  notas[versao] = {
    titulo: 'Du-Du ' + versao,
    resumo: desc,
    novidades: areas.length ? areas : [desc]
  };
  
  fs.writeFileSync(notasPath, JSON.stringify(notas, null, 2) + '\n', 'utf8');
}

/**
 * Executa npm test e retorna resultado.
 * @param {string} raiz - Pasta raiz do projeto
 * @returns {Promise<{ sucesso: boolean, saida: string }>}
 */
function executarTestes(raiz) {
  return new Promise((resolve) => {
    const processo = spawn('npm', ['test'], {
      cwd: raiz,
      shell: true,
      windowsHide: true
    });
    
    let saida = '';
    
    processo.stdout.on('data', (data) => {
      saida += data.toString();
    });
    
    processo.stderr.on('data', (data) => {
      saida += data.toString();
    });
    
    processo.on('close', (code) => {
      resolve({
        sucesso: code === 0,
        saida
      });
    });
    
    processo.on('error', (err) => {
      resolve({
        sucesso: false,
        saida: 'Erro ao executar testes: ' + err.message
      });
    });
  });
}

/**
 * Executa comandos git (add, commit, push).
 * @param {string} raiz - Pasta raiz do projeto
 * @param {string} versao - Nova versão
 */
function executarGit(raiz, versao) {
  try {
    // git add .
    execSync('git add .', { cwd: raiz, stdio: 'pipe' });
    /* 28/12 (push recusado: o Eizou portátil de 143 MB em dist-bancada entrou no commit): o GitHub não aceita
     * arquivo acima de 100 MB — tira do commit qualquer arquivo grande e avisa no log, em vez de travar o push */
    try {
      const novos = execSync('git diff --cached --name-only -z', { cwd: raiz, stdio: 'pipe' }).toString('utf8').split('\0').filter(Boolean);
      for (const f of novos) {
        let tam = 0; try { tam = fs.statSync(path.join(raiz, f)).size; } catch (_e) { continue; /* esperado: arquivo apagado no commit */ }
        if (tam > 95 * 1024 * 1024) { execSync('git rm --cached -q -- "' + f.replace(/"/g, '') + '"', { cwd: raiz, stdio: 'pipe' }); console.warn('[release] arquivo grande fora do commit (' + Math.round(tam / 1048576) + ' MB): ' + f); }
      }
    } catch (e) { require('../utils/aviso-erro').avisa('release-publisher:275', e); }
    
    // git commit
    execSync(`git commit -m "release: v${versao}"`, { cwd: raiz, stdio: 'pipe' });
    
    // git push
    execSync('git push origin main', { cwd: raiz, stdio: 'pipe' });
    
    return { sucesso: true };
  } catch (err) {
    return {
      sucesso: false,
      erro: err.message
    };
  }
}

/**
 * Executa electron-builder em segundo plano.
 * @param {string} raiz - Pasta raiz do projeto
 * @param {string} versao - Nova versão
 * @param {Function} onConclusao - Callback quando terminar
 */
/* em que pé está a publicação (comando "status atualização") */
let _est = { etapa: '', versao: '', inicio: 0, fim: 0, msg: '' };
function _etapa(etapa, extra) { _est = Object.assign({}, _est, { etapa }, extra || {}); if (etapa === 'pronto' || etapa === 'erro') _est.fim = Date.now(); }
const _ETAPAS = { preparando: 'preparando', testes: 'rodando os testes', git: 'fazendo commit e push', compilando: 'compilando o instalador', enviando: 'enviando o instalador para o GitHub' };
function statusTexto() {
  const e = _est; if (!e.etapa) return 'Nenhuma publicação desde que o Du-Du abriu.';
  const min = (ms) => { const m = Math.max(0, Math.round(ms / 60000)); return m < 1 ? 'menos de 1 min' : m + ' min'; };
  if (e.etapa === 'pronto') return 'A v' + e.versao + ' foi publicada no GitHub há ' + min(Date.now() - e.fim) + ' (levou ' + min(e.fim - e.inicio) + ').';
  if (e.etapa === 'erro') return 'A publicação' + (e.versao ? ' da v' + e.versao : '') + ' deu erro há ' + min(Date.now() - e.fim) + ': ' + (e.msg || 'sem detalhe') + '.';
  return 'Publicando' + (e.versao ? ' a v' + e.versao : '') + ': ' + (_ETAPAS[e.etapa] || e.etapa) + ' (começou há ' + min(Date.now() - e.inicio) + ').';
}

function executarBuilder(raiz, versao, onConclusao) {
  // Pega o token atualizado do Registro (se necessário)
  const token = getGithubToken();
  
  // Prepara o ambiente com o token atualizado
  const env = { ...process.env };
  if (token) {
    env.GH_TOKEN = token;
  }
  
  const processo = spawn('npx', ['electron-builder', '--win', '--publish', 'always'], {
    cwd: raiz,
    shell: true,
    windowsHide: true,
    detached: false,
    env
  });
  
  let saida = '';
  
  processo.stdout.on('data', (data) => {
    saida += data.toString();
    if (_est.etapa === 'compilando' && /uploading|publishing/i.test(String(data))) _etapa('enviando');
  });
  
  processo.stderr.on('data', (data) => {
    saida += data.toString();
  });
  
  processo.on('close', (code) => {
    const sucesso = code === 0;
    onConclusao({
      sucesso,
      versao,
      saida: sucesso ? saida : saida.slice(-500)
    });
  });
  
  processo.on('error', (err) => {
    onConclusao({
      sucesso: false,
      versao,
      erro: err.message
    });
  });
}

/**
 * Notifica o usuário por voz e balão.
 * Garante que o balão seja exibido ANTES de adicionar à fila de fala.
 * @param {string} mensagem - Mensagem para falar
 * @param {string} humor - Humor do mascote
 */
function notificar(mensagem, humor) {
  const humorFinal = humor || 'ok';
  
  // 1. Primeiro exibe o balão do companheiro (abre/mostra na tela)
  try {
    companion.say(mensagem, humorFinal, false, 8000);
  } catch (_) {
    // Se companheiro não estiver disponível, só ignora
  }
  
  // 2. Depois adiciona à fila de fala para sintetizar e reproduzir o áudio
  try {
    const fila = require('../tts/fila-fala');
    fila.falar(mensagem, { prioridade: 'alerta', balao: false, humor: humorFinal, origem: 'publisher' });
  } catch (_) {
    // Fallback silencioso
  }
}

/**
 * Pipeline completo de publicação.
 * @param {string} descricao - Descrição opcional da atualização
 * @returns {Promise<{ msg: string, humor: string, error?: string }>}
 */
async function publicar(descricao) {
  /* 28/12: rodando pela cópia estável (.estavel) não publica: ela é só a versão antiga para usar enquanto a nova quebra */
  try { if (require('./versao-estavel').rodandoEstavel()) return { error: 'Você está na versão publicada (estável). Volte para a versão nova antes de publicar.', humor: 'erro' }; } catch (e) { console.error('[publicar] estável:', e && e.message); }
  // 1. Verificar ambiente
  if (!isDevEnvironment()) {
    return {
      error: 'Este comando só funciona na pasta do código-fonte (modo desenvolvedor). Use o instalador normal para atualizações.',
      humor: 'erro'
    };
  }
  
  if (!hasGithubToken()) {
    return {
      error: 'GH_TOKEN não configurado. Configure com: setx GH_TOKEN "seu_token" (e reinicie o app).',
      humor: 'erro'
    };
  }
  
  const raiz = path.join(__dirname, '..', '..', '..');
  
  notificar('Preparando publicação…', 'animado');
  _est = { etapa: 'preparando', versao: '', inicio: Date.now(), fim: 0, msg: '' };

  // Cópia dos dois arquivos para desfazer se os testes falharem. Antes era "git checkout", que também apagava
  // mudanças ainda não commitadas (ex.: a nota de release escrita à mão).
  const pkgPath = path.join(raiz, 'package.json'), notasPath = path.join(raiz, 'src', 'release-notes.json');
  let copiaPkg = null, copiaNotas = null;
  try { copiaPkg = fs.readFileSync(pkgPath); } catch (_) {}
  try { copiaNotas = fs.readFileSync(notasPath); } catch (_) {}
  
  try {
    // 2. Incrementar versão
    const { versaoAntiga, versaoNova } = incrementarVersao(raiz);
    notificar(`Versão incrementada: ${versaoAntiga} → ${versaoNova}`, 'ok');
    _etapa('testes', { versao: versaoNova });
    
    // 3. Adicionar nota de release
    adicionarNota(raiz, versaoNova, descricao);
    
    // 4. Executar testes
    notificar('Executando testes…', 'pensando');
    const resultadoTestes = await executarTestes(raiz);
    
    if (!resultadoTestes.sucesso) {
      // Reverte mudanças se testes falharem
      try { if (copiaPkg) fs.writeFileSync(pkgPath, copiaPkg); } catch (_) {}
      try { if (copiaNotas) fs.writeFileSync(notasPath, copiaNotas); } catch (_) {}
      
      const linhasErro = resultadoTestes.saida.split('\n').filter(l => /FALHA|ERRO|Error/i.test(l)).slice(0, 3);
      _etapa('erro', { msg: 'os testes falharam' });
      return {
        error: 'Testes falharam! Corrija os erros antes de publicar.\n' + linhasErro.join('\n'),
        humor: 'erro'
      };
    }
    
    notificar('Testes passaram! Fazendo commit e push…', 'feliz');
    _etapa('git');
    
    // 5. Git add, commit, push
    const resultadoGit = executarGit(raiz, versaoNova);
    
    if (!resultadoGit.sucesso) {
      _etapa('erro', { msg: 'erro no git: ' + resultadoGit.erro });
      return {
        error: 'Erro no git: ' + resultadoGit.erro,
        humor: 'erro'
      };
    }
    
    notificar('Código enviado ao GitHub. Compilando instalador…', 'animado');
    _etapa('compilando');
    
    // 6. Executar electron-builder em segundo plano
    executarBuilder(raiz, versaoNova, (resultado) => {
      _etapa(resultado.sucesso ? 'pronto' : 'erro', { msg: resultado.sucesso ? '' : (resultado.erro || 'o instalador não compilou') });
      if (resultado.sucesso) {
        notificar(`Atualização v${resultado.versao} publicada no GitHub!`, 'feliz');
        try { require('./versao-estavel').guardar(); } catch (e) { console.error('[publicar] versão estável:', e && e.message); }   // a publicada vira a cópia estável
      } else {
        const erro = resultado.erro || 'Falha ao compilar o instalador';
        notificar(`Erro ao publicar v${resultado.versao}: ${erro}`, 'erro');
      }
    });
    
    return {
      msg: `Publicando v${versaoNova}… O instalador está sendo compilado em segundo plano. Você será avisado quando terminar.`,
      humor: 'animado'
    };
    
  } catch (err) {
    _etapa('erro', { msg: err.message });
    return {
      error: 'Erro ao publicar: ' + err.message,
      humor: 'erro'
    };
  }
}

/**
 * Reconhece comandos de publicação.
 * @param {string} texto - Comando digitado/falado
 * @returns {{ tipo: 'publicar', descricao: string } | null}
 */
function parseComando(texto) {
  const t = String(texto || '').trim().toLowerCase();
  if (!t) return null;
  
  // Remove pontuação final
  const limpo = t.replace(/[.!?,]+$/, '');
  if (/^(?:du ?du )?(?:status|estado|como (?:est[aá]|t[aá]))(?: d[ao]| a| o)? (?:atualiza[cç][aã]o|publica[cç][aã]o|update)$/.test(limpo)) return { tipo: 'status' };
  
  // Padrões: "upar atualização", "publicar atualização", "subir atualização"
  const match = limpo.match(/^(?:du ?du )?(?:upar|publicar|subir)(?: a)? atualiza[cç][aã]o(?:\s*:\s*(.+))?$/);
  
  if (match) {
    return {
      tipo: 'publicar',
      descricao: match[1] ? match[1].trim() : ''
    };
  }
  
  return null;
}

/**
 * Processa comando de publicação.
 * @param {string} texto - Comando digitado/falado
 * @returns {Promise<{ msg: string, humor: string, error?: string } | null>}
 */
async function handleCommand(texto) {
  const cmd = parseComando(texto);
  if (!cmd) return null;
  
  if (cmd.tipo === 'status') return { msg: statusTexto(), humor: 'ok', semUso: true };
  if (cmd.tipo === 'publicar') {
    return await publicar(cmd.descricao);
  }
  
  return null;
}

module.exports = {
  handleCommand,
  parseComando,
  statusTexto,
  isDevEnvironment,
  hasGithubToken,
  _incrementarVersao: incrementarVersao
};
