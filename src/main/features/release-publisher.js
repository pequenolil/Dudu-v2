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
  
  // Incrementa o patch
  partes[2] = String(parseInt(partes[2], 10) + 1);
  const versaoNova = partes.join('.');
  
  pkg.version = versaoNova;
  fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf8');
  
  return { versaoAntiga, versaoNova };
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

  const desc = descricao || 'Melhorias e correções gerais.';
  
  notas[versao] = {
    titulo: 'Du-Du ' + versao,
    resumo: desc,
    novidades: [desc]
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
      return {
        error: 'Testes falharam! Corrija os erros antes de publicar.\n' + linhasErro.join('\n'),
        humor: 'erro'
      };
    }
    
    notificar('Testes passaram! Fazendo commit e push…', 'feliz');
    
    // 5. Git add, commit, push
    const resultadoGit = executarGit(raiz, versaoNova);
    
    if (!resultadoGit.sucesso) {
      return {
        error: 'Erro no git: ' + resultadoGit.erro,
        humor: 'erro'
      };
    }
    
    notificar('Código enviado ao GitHub. Compilando instalador…', 'animado');
    
    // 6. Executar electron-builder em segundo plano
    executarBuilder(raiz, versaoNova, (resultado) => {
      if (resultado.sucesso) {
        notificar(`Atualização v${resultado.versao} publicada no GitHub!`, 'feliz');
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
  
  if (cmd.tipo === 'publicar') {
    return await publicar(cmd.descricao);
  }
  
  return null;
}

module.exports = {
  handleCommand,
  parseComando,
  isDevEnvironment,
  hasGithubToken
};
