# -*- coding: utf-8 -*-
"""Voz para a barra do Lembretes (100% local, faster-whisper).

1) Apertar e falar: segure a tecla (padrao F1), fale e solte.
2) Chamar pelo nome (opcional): diga "Zoe, abrir Bleach volume 3" ou so "Zoe" e depois o comando.

Opcoes no config.json (todas opcionais):
  "vozTecla": "f1"          UMA tecla (nome ou scan code, veja descobrir-tecla.bat). Combinacoes nao funcionam.
  "vozModo": "segurar"      "segurar" (fala enquanto aperta) ou "alternar" (aperta, fala, aperta de novo)
  "vozSuprimir": true       impede a tecla de fazer a funcao normal (ex.: mutar o volume). Padrao: true p/ teclas de midia
  "vozModelo": "small"      tiny | base | small | medium (precisao x velocidade)
  "vozDispositivo": "cpu"   "cpu" ou "cuda" (so para o modelo principal)
  "vozNomes": {"zoe": "", "dudu": "dudu"}
                            nomes que ativam por voz. O valor e o personagem que aparece na barra ("" = nao muda)
  "vozModeloEscuta": "base" modelo leve que fica ouvindo o nome (sempre em CPU)
  "vozOciosoMin": 10        minutos parado ate descarregar o modelo grande da memoria (0 = nunca descarrega). Ele recarrega sozinho quando voce falar
  "vozEscutaSempre": true   true: o modelo leve continua ouvindo o nome. false: depois do tempo parado o microfone e o modelo leve tambem dormem (so a tecla acorda)
  "vozSom": "bip" | "suave" | "sistema" | "nenhum"   e "vozSomInicio"/"vozSomFim"/"vozSomOk"/"vozSomErro": arquivos .wav
"""
import ctypes, difflib, gc, io, json, math, os, queue, re, struct, sys, threading, time, traceback, unicodedata, wave, zlib
from collections import deque

AQUI = os.path.dirname(os.path.abspath(__file__))
# edicao Amigos: o Du-Du passa a pasta de dados (DUDU_DADOS) e a pasta do .exe (DUDU_EXEDIR)
# se o script for aberto a mao (sem o Du-Du passar as pastas), usa as mesmas pastas que o Du-Du Amigos usa
_ad = os.path.join(os.environ.get('APPDATA') or '', 'Du-Du Amigos')
DADOS = os.environ.get('DUDU_DADOS') or (_ad if os.path.isdir(_ad) else AQUI)
_ex = os.path.normpath(os.path.join(AQUI, '..', '..'))
EXEDIR = os.environ.get('DUDU_EXEDIR') or (_ex if os.path.isfile(os.path.join(_ex, 'config.json')) else AQUI)
LOG = os.path.join(DADOS, 'voz.log')
ENTRADA = os.path.join(DADOS, 'voz-entrada.txt')

def log(*a):
    msg = time.strftime('%H:%M:%S ') + ' '.join(str(x) for x in a)
    try:
        if sys.stdout: print(msg, flush=True)
    except Exception: pass
    try:
        with open(LOG, 'a', encoding='utf-8') as f: f.write(msg + '\n')
    except Exception: pass

def cfg():
    out = {}
    for d in (AQUI, EXEDIR, DADOS):   # o ultimo vence, como no Du-Du
        try:
            with open(os.path.join(d, 'config.json'), encoding='utf-8-sig') as f: out.update(json.load(f))
        except Exception: pass
    return out

# uma copia so
_mx = ctypes.windll.kernel32.CreateMutexW(None, False, 'Global\\LembretesVoz')
if ctypes.windll.kernel32.GetLastError() == 183:
    log('Ja existe outro voz.py rodando (versao antiga?). Rode parar-voz.bat e abra de novo.')
    sys.exit(0)

try:
    import numpy as np
    import sounddevice as sd
    import keyboard
    import winsound
    from faster_whisper import WhisperModel
except Exception:
    log('Faltam pacotes. Rode instalar-voz.bat primeiro.\n' + traceback.format_exc())
    sys.exit(1)

C = cfg()
TECLA = str(C.get('vozTecla') or 'f1').strip().lower()
MODO = 'alternar' if str(C.get('vozModo') or '').lower().startswith('altern') else 'segurar'
_sup = C.get('vozSuprimir')
SUPRIMIR = bool(_sup) if _sup is not None else bool(re.search(r'volume|media|track|mute', TECLA))
MODELO = str(C.get('vozModelo') or 'small')
DISP = str(C.get('vozDispositivo') or 'cpu')
MODELO_ESCUTA = str(C.get('vozModeloEscuta') or 'base')
try: OCIOSO_MIN = float(C.get('vozOciosoMin', 10))
except Exception: OCIOSO_MIN = 10.0
ESCUTA_SEMPRE = C.get('vozEscutaSempre') is not False
_n = C.get('vozNomes') or {}
if isinstance(_n, list): _n = {str(x): '' for x in _n}
def norm(s):
    s = unicodedata.normalize('NFD', str(s).lower())
    s = ''.join(c for c in s if unicodedata.category(c) != 'Mn')
    return re.sub(r'[^a-z0-9 ]', ' ', s).strip()
NOMES = {norm(k): str(v or '').strip().lower() for k, v in _n.items() if norm(k)}
ESCUTA = bool(NOMES)
SR = 16000
BL = 512                                   # bloco do microfone (~32 ms)
DICA = ('abrir Bleach volume 3, abrir One Piece volume 12, ler uma hora por dia, '
        'procurar Naruto no Stremio, tocar música no Spotify, abrir Nuvio, criar lembrete')
LIXO = ('amara.org', 'legendas pela comunidade', 'obrigado por assistir')
try:   # nomes dos seus jogos (gerado pelo Lembretes) ajudam o reconhecimento
    with open(os.path.join(DADOS, 'apps-conhecidos.txt'), encoding='utf-8') as _f:
        _ap = [l.strip() for l in _f if l.strip()][:12]
    if _ap: DICA += ', ' + ', '.join(_ap)
except Exception: pass

# ---------------- sons ----------------
SOM = str(C.get('vozSom') or 'bip').lower()
_cache = {}
def _tom(notas, vol=0.16):
    sr, pcm = 44100, bytearray()
    for f, ms in notas:
        n = int(sr * ms / 1000); fade = max(1, int(sr * 0.012))
        for i in range(n):
            env = min(1.0, i / fade, (n - i) / fade)
            pcm += struct.pack('<h', int(32767 * vol * env * math.sin(2 * math.pi * f * i / sr)))
    b = io.BytesIO()
    with wave.open(b, 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr); w.writeframes(bytes(pcm))
    return b.getvalue()
SUAVE = {'inicio': [(587, 55), (784, 70)], 'fim': [(659, 55), (494, 80)], 'ok': [(659, 80), (880, 110)], 'erro': [(247, 220)]}
SISTEMA = {'inicio': 'SystemDefault', 'ok': 'SystemAsterisk', 'erro': 'SystemHand'}
BIP = {'inicio': [(800, 40), (1100, 50)], 'fim': [(1000, 40), (700, 60)], 'ok': [(1200, 40), (1500, 70)], 'erro': [(300, 200)]}   # inicio sobe, fim desce
_avisou = set()
def _arq_suave(kind):
    # winsound nao toca da memoria em modo assincrono: grava o tom num .wav temporario
    import tempfile
    if kind not in _cache:
        p = os.path.join(tempfile.gettempdir(), 'lembretes-voz-' + kind + '.wav')
        with open(p, 'wb') as f: f.write(_tom(SUAVE[kind]))
        _cache[kind] = p
    return _cache[kind]
def som(kind):
    try:
        custom = C.get({'inicio': 'vozSomInicio', 'fim': 'vozSomFim', 'ok': 'vozSomOk', 'erro': 'vozSomErro'}[kind])
        if custom and str(custom).strip().lower() in ('nenhum', 'nao', 'off'): return
        if custom:
            p = custom if os.path.isabs(custom) else os.path.join(AQUI, custom)
            if os.path.exists(p):
                winsound.PlaySound(p, winsound.SND_FILENAME | winsound.SND_ASYNC); return
            if ('arq', kind) not in _avisou:
                _avisou.add(('arq', kind)); log('Som nao encontrado:', p)
        if SOM == 'nenhum': return
        if SOM == 'suave':
            winsound.PlaySound(_arq_suave(kind), winsound.SND_FILENAME | winsound.SND_ASYNC)
        elif SOM == 'sistema':
            if kind in SISTEMA: winsound.PlaySound(SISTEMA[kind], winsound.SND_ALIAS | winsound.SND_ASYNC)
        else:
            for f, ms in BIP[kind]: winsound.Beep(f, ms)
    except Exception as e:
        if kind not in _avisou:
            _avisou.add(kind); log('Falha ao tocar o som', kind, '-', repr(e))

# ---------------- modelos ----------------
# o modelo grande so fica na memoria enquanto voce usa: carrega quando voce fala (a tecla ou o nome) e descarrega depois de OCIOSO_MIN minutos parado
modelo = None
modelo_escuta = None
mlock = threading.RLock()
ult_uso = [time.time()]
dormindo = [False]

def garante_modelo():
    global modelo
    with mlock:
        ult_uso[0] = time.time()
        if modelo is None:
            log('Carregando modelo', MODELO, 'em', DISP, '(a primeira vez baixa o modelo)...')
            modelo = WhisperModel(MODELO, device=DISP, compute_type='float16' if DISP == 'cuda' else 'int8')
        return modelo

def garante_escuta():
    global modelo_escuta
    with mlock:
        if modelo_escuta is None:
            if MODELO_ESCUTA == MODELO and DISP == 'cpu': modelo_escuta = garante_modelo()
            else:
                log('Carregando modelo de escuta', MODELO_ESCUTA, '(CPU) para os nomes:', ', '.join(NOMES))
                modelo_escuta = WhisperModel(MODELO_ESCUTA, device='cpu', compute_type='int8')
        return modelo_escuta

def carrega_em_segundo_plano():
    def _f():
        try: garante_modelo()
        except Exception: log('Nao consegui carregar o modelo:\n' + traceback.format_exc())
    threading.Thread(target=_f, daemon=True).start()

try:
    if ESCUTA: garante_escuta()
    else: garante_modelo()
except Exception:
    log('Nao consegui carregar o modelo:\n' + traceback.format_exc()); sys.exit(1)
trans_lock = threading.Lock()

def lixo_whisper(texto, dica):
    """True se o texto parece alucinacao: laco repetitivo, enorme, ou eco da dica (lista de nomes de jogos)"""
    t = texto.strip()
    if not t: return True
    if len(t) > 160: return True
    b = t.encode('utf-8')
    if len(b) > 40 and len(zlib.compress(b)) / len(b) < 0.42: return True        # muito repetitivo
    pedacos = [norm(p) for p in re.split(r'[,;]', t) if norm(p)]
    nd = norm(dica)
    if len(pedacos) >= 3 and all(p in nd for p in pedacos): return True            # "Alan Wake, Cuphead, Hollow Knight…"
    nt = norm(t)
    if len(nt.split()) >= 6 and nt in nd: return True
    return False

def reconhece(m, audio, dica, palavras=False):
    """texto reconhecido; com palavras=True devolve (texto, [palavras com inicio/fim])"""
    # trecho curto quase mudo + prompt longo = o Whisper "recita" o prompt; so usa a dica em audio de verdade
    usa_dica = dica if len(audio) >= SR * 1.2 else None
    ult_uso[0] = time.time()
    with trans_lock:
        segs, _ = m.transcribe(audio, language='pt', beam_size=1, vad_filter=True, initial_prompt=usa_dica,
                               condition_on_previous_text=False, compression_ratio_threshold=2.0,
                               no_speech_threshold=0.6, word_timestamps=palavras)
        segs = [s for s in segs if not (getattr(s, 'no_speech_prob', 0) > 0.6 and getattr(s, 'avg_logprob', 0) < -1.0)]
        texto = ' '.join(s.text.strip() for s in segs).strip()
        pal = [w for s in segs for w in (getattr(s, 'words', None) or [])]
    ult_uso[0] = time.time()
    if lixo_whisper(texto, dica or ''):
        if texto: log('Descartei (parece alucinacao):', texto[:80])
        texto, pal = '', []
    return (texto, pal) if palavras else texto

# ---------------- nome ----------------
FILLER = {'ei', 'oi', 'ola', 'ok', 'hey', 'e', 'fala', 'opa'}
def acha_nome(texto):
    """'Zoe, abrir Bleach' -> ('zoe', 'abrir Bleach'); sem nome -> (None, texto)"""
    palavras = str(texto).split()
    if not palavras or not NOMES: return None, texto
    ini = 1 if len(palavras) > 1 and norm(palavras[0]) in FILLER else 0
    cand = []
    if ini < len(palavras): cand.append((norm(palavras[ini]).replace(' ', ''), ini + 1))
    if ini + 1 < len(palavras): cand.append((norm(palavras[ini]).replace(' ', '') + norm(palavras[ini + 1]).replace(' ', ''), ini + 2))
    melhor = None
    for n in NOMES:
        alvo = n.replace(' ', '')
        lim = 0.66 if len(alvo) <= 4 else 0.78
        for w, used in cand:
            r = difflib.SequenceMatcher(None, w, alvo).ratio()
            if r >= lim and (melhor is None or r > melhor[0]): melhor = (r, n, used)
    if not melhor: return None, texto
    return melhor[1], ' '.join(palavras[melhor[2]:]).strip(' ,.!?:;-')

def enviar(texto, nome=None):
    texto = (texto or '').strip()
    if not texto or any(l in texto.lower() for l in LIXO): som('erro'); return False
    pers = NOMES.get(nome or '', '')
    with open(ENTRADA, 'w', encoding='utf-8') as f: f.write(('@' + pers + '\n' if pers else '') + texto)
    som('ok'); return True

# ---------------- microfone ----------------
frames, gravando, stream = [], False, None
fila = queue.Queue()
ocupado = threading.Event()
lock = threading.Lock()
PISO = [0.005]                                   # ruido de fundo estimado

def cb(indata, n, t, status):
    x = indata[:, 0].copy()
    if gravando: frames.append(x)
    if ESCUTA and not dormindo[0]: fila.put(x)

def abre():
    global stream
    if stream is not None: return True
    try:
        stream = sd.InputStream(samplerate=SR, channels=1, dtype='float32', blocksize=BL, callback=cb)
        stream.start(); return True
    except Exception:
        stream = None
        log('Microfone indisponivel:\n' + traceback.format_exc()); return False

def fecha():
    global stream
    try:
        if stream is not None: stream.stop(); stream.close()
    except Exception: pass
    stream = None

# ---------------- apertar e falar ----------------
sessao = [0]
def comeca():
    global gravando, frames
    with lock:
        if gravando: return
        dormindo[0] = False; ult_uso[0] = time.time()
        if not abre(): som('erro'); return
        frames = []; gravando = True; sessao[0] += 1; s = sessao[0]
    carrega_em_segundo_plano()   # carrega o modelo grande enquanto voce fala
    som('inicio')
    if MODO == 'alternar':
        threading.Timer(25, lambda: termina(s)).start()      # seguranca: para sozinho em 25 s

def termina(s=None):
    global gravando
    with lock:
        if not gravando or (s is not None and s != sessao[0]): return
        gravando = False
        audio = np.concatenate(frames) if frames else np.zeros(0, dtype='float32')
        if not ESCUTA: fecha()
    som('fim')
    threading.Thread(target=transcreve_ptt, args=(audio,), daemon=True).start()

def transcreve_ptt(audio):
    ocupado.set()
    try:
        if len(audio) < SR * 0.4 or float(np.max(np.abs(audio))) < 0.01:
            log('Audio curto/mudo, ignorei.'); return
        t0 = time.time()
        texto = reconhece(garante_modelo(), audio, DICA)
        log('Ouvi (%.1fs): %s' % (time.time() - t0, texto))
        nome, resto = acha_nome(texto)
        enviar(resto if nome and resto else texto, nome)
    except Exception:
        log('Erro ao transcrever:\n' + traceback.format_exc()); som('erro')
    finally:
        ocupado.clear()

down = [False]
def on_press(_e):
    if down[0]: return                      # auto-repeat
    down[0] = True
    if MODO == 'alternar':
        if gravando: termina()
        else: comeca()
    else: comeca()
def on_release(_e):
    down[0] = False
    if MODO != 'alternar': termina()

# ---------------- chamar pelo nome ----------------
def limpa_fila():
    try:
        with fila.mutex: fila.queue.clear()
    except Exception: pass

def grava_comando(espera=5.0, max_s=10.0):
    """espera o usuario falar o comando depois do nome; None se ele nao falar"""
    t0 = time.time(); voz = []; falando = False; ativo = mudo = 0; pre = deque(maxlen=9)
    while True:
        if not falando and time.time() - t0 > espera: return None
        if falando and len(voz) * BL / SR > max_s: break
        try: x = fila.get(timeout=0.5)
        except queue.Empty: continue
        rms = float(np.sqrt(np.mean(x * x))); thr = max(PISO[0] * 3.0, 0.012)
        if not falando:
            pre.append(x); ativo = ativo + 1 if rms > thr else 0
            if ativo >= 3: falando = True; voz = list(pre)
        else:
            voz.append(x); mudo = mudo + 1 if rms < thr else 0
            if mudo >= int(0.9 * SR / BL): break
    return np.concatenate(voz) if voz else None

def processa_escuta(audio):
    dica = '. '.join(n.capitalize() for n in NOMES) + '.'
    texto, pal = reconhece(garante_escuta(), audio, dica, True)
    toks = [(w.word.strip(), w.start, w.end) for w in pal if w.word.strip()][:4]      # o nome vem logo no comeco
    nome, resto = acha_nome(' '.join(t[0] for t in toks) if toks else texto)
    if not nome: return
    log('Nome ouvido:', nome, '| resto:', resto)
    carrega_em_segundo_plano()
    ocupado.set()
    try:
        som('inicio')
        cmd = ''
        if toks and resto:
            # corta o audio logo depois do nome e reconhece so o que veio depois, com o modelo mais preciso
            usadas = max(1, min(len(toks), len(toks) - len(resto.split())))
            sobra = audio[int((toks[usadas - 1][2] + 0.03) * SR):]
            if len(sobra) >= SR * 0.7 and float(np.max(np.abs(sobra))) > 0.02: cmd = reconhece(garante_modelo(), sobra, DICA)
        if not cmd:
            time.sleep(0.35); limpa_fila()
            aud = grava_comando()
            if aud is None: log('Ninguem falou depois do nome.'); som('erro'); return
            som('fim')
            cmd = reconhece(garante_modelo(), aud, DICA)
            n2, r2 = acha_nome(cmd)
            if n2: cmd = r2
        log('Comando:', cmd)
        if len(cmd.split()) < 2: log('Comando curto demais, ignorei.'); som('erro'); return
        enviar(cmd, nome)
    except Exception:
        log('Erro no comando por nome:\n' + traceback.format_exc()); som('erro')
    finally:
        time.sleep(0.3); limpa_fila(); ocupado.clear()

def escuta():
    pre = deque(maxlen=9); voz = []; falando = False; ativo = mudo = 0
    while True:
        x = fila.get()
        if ocupado.is_set() or gravando:
            pre.clear(); voz = []; falando = False; ativo = mudo = 0; continue
        rms = float(np.sqrt(np.mean(x * x))); thr = max(PISO[0] * 3.0, 0.012)
        if not falando:
            pre.append(x)
            if rms > thr: ativo += 1
            else:
                ativo = 0; PISO[0] = max(0.002, 0.98 * PISO[0] + 0.02 * rms)
            if ativo >= 3: falando = True; voz = list(pre); mudo = 0
        else:
            voz.append(x); mudo = mudo + 1 if rms < thr else 0
            dur = len(voz) * BL / SR
            if mudo >= int(0.7 * SR / BL) or dur > 6:
                audio = np.concatenate(voz); falando = False; ativo = 0; voz = []; pre.clear()
                if dur >= 0.4:
                    try: processa_escuta(audio)
                    except Exception: log('Erro na escuta:\n' + traceback.format_exc())
                    limpa_fila()


# ---------------- descarregar quando parado ----------------
def vigia_ocioso():
    global modelo, modelo_escuta
    while True:
        time.sleep(30)
        try:
            if OCIOSO_MIN <= 0: continue
            if gravando or ocupado.is_set(): ult_uso[0] = time.time(); continue
            if time.time() - ult_uso[0] < OCIOSO_MIN * 60: continue
            with mlock:
                if modelo is not None:
                    if modelo_escuta is modelo: modelo_escuta = None
                    modelo = None; gc.collect()
                    log('Modelo descarregado (%d min sem uso). Carrega de novo quando voce falar.' % int(OCIOSO_MIN))
                if ESCUTA and not ESCUTA_SEMPRE and not dormindo[0]:
                    dormindo[0] = True; limpa_fila()
                    with lock:
                        if not gravando: fecha()
                    modelo_escuta = None; gc.collect()
                    log('Escuta do nome em repouso. Aperte a tecla para acordar.')
        except Exception:
            log('Erro ao descarregar:\n' + traceback.format_exc())
threading.Thread(target=vigia_ocioso, daemon=True).start()

# ---------------- liga tudo ----------------
try:
    alvo = int(TECLA) if TECLA.isdigit() else TECLA
    keyboard.on_press_key(alvo, on_press, suppress=SUPRIMIR)
    keyboard.on_release_key(alvo, on_release, suppress=SUPRIMIR)
except Exception:
    log('Tecla invalida "%s". Use descobrir-tecla.bat para ver o nome certo.\n' % TECLA + traceback.format_exc()); sys.exit(1)
if ESCUTA:
    if abre(): threading.Thread(target=escuta, daemon=True).start()
log('Pronto. %s %s%s.%s' % ('Segure' if MODO == 'segurar' else 'Aperte (liga/desliga)', TECLA,
    ' (tecla bloqueada para o Windows)' if SUPRIMIR else '',
    ' Ou chame: ' + ', '.join(NOMES) if ESCUTA else ''))
som('ok')
keyboard.wait()
