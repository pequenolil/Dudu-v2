/* ============================================================
 * companion/dudu3d.js — Du-Du em 3D, sem biblioteca nenhuma (WebGL puro).
 *
 * Lê o .glb (um por roupa, todos com o mesmo esqueleto e as mesmas 40 animações), toca as animações com
 * transição de 0,15 s, "pisca" e "falando" por cima de qualquer uma, rosto por blendshapes.
 * O esqueleto e os blendshapes são calculados na CPU (são ~7,5 mil vértices) e desenhados a 30 quadros/s;
 * para sozinho quando a janela está escondida.
 *
 *   Dudu3D.criar(canvas, urlGlb) -> Promise<player>
 *   player.estado(nome[, reserva])   estado do app ("ok", "sono", "pensando"…) -> animação certa
 *   player.toca(nome[, depois])      animação pelo nome do arquivo; as de "uma vez" voltam para `depois` (idle)
 *   player.falando(ms)               boca mexendo por cima (ms = quanto tempo)
 *   player.trocaModelo(url)          trocar de roupa (mesmo esqueleto: continua a animação onde estava)
 *   player.atual()                   nome da animação de corpo tocando agora
 *   player.foto(nome, t)             desenha um quadro parado (para gerar as figurinhas da barra)
 *   player.destroi()
 * ============================================================ */
(function (G) {
  'use strict';
  var JANELA = { x0: -0.75, x1: 0.75, y0: -0.10, y1: 1.60 };   // do LEIA-ME: mostra tudo menos entra/sai
  var FADE = 0.15, FPS = 30;
  /* animações que tocam uma vez só (o resto repete) */
  var UMA_VEZ = { pisca: 1, pousa: 1, aperta: 1, oi: 1, ok: 1, erro: 1, surpresa: 1, acorda: 1, entra: 1, sai: 1, chamando_atencao: 1, entra_esquerda: 1, sai_esquerda: 1 };
  /* estado do app -> animação (o que não está aqui usa o mesmo nome; se não existir, a reserva, senão idle) */
  var DO_APP = { sono: 'dormindo', 'tímido': 'timido', orgulhoso: 'feliz', idle: 'idle' };
  /* nessas o olho já está fechado ou em "^^": não pisca por cima */
  var SEM_PISCAR = { dormindo: 1, sonolento: 1, rindo: 1, feliz: 1, carinho: 1, acorda: 1, tonto: 1, pisca: 1 };

  /* ---------- matemática (mat4 coluna-maior, como o glTF) ---------- */
  function m4() { var m = new Float32Array(16); m[0] = m[5] = m[10] = m[15] = 1; return m; }
  function mul(o, a, b) {
    for (var c = 0; c < 4; c++) {
      var b0 = b[c * 4], b1 = b[c * 4 + 1], b2 = b[c * 4 + 2], b3 = b[c * 4 + 3];
      o[c * 4] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
      o[c * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
      o[c * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
      o[c * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
    }
    return o;
  }
  function trs(o, t, r, s) {
    var x = r[0], y = r[1], z = r[2], w = r[3], x2 = x + x, y2 = y + y, z2 = z + z;
    var xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2, wx = w * x2, wy = w * y2, wz = w * z2;
    o[0] = (1 - (yy + zz)) * s[0]; o[1] = (xy + wz) * s[0]; o[2] = (xz - wy) * s[0]; o[3] = 0;
    o[4] = (xy - wz) * s[1]; o[5] = (1 - (xx + zz)) * s[1]; o[6] = (yz + wx) * s[1]; o[7] = 0;
    o[8] = (xz + wy) * s[2]; o[9] = (yz - wx) * s[2]; o[10] = (1 - (xx + yy)) * s[2]; o[11] = 0;
    o[12] = t[0]; o[13] = t[1]; o[14] = t[2]; o[15] = 1;
    return o;
  }
  function nlerp(o, a, b, k) {   // quaternion: mistura curta e normaliza (para 0,15 s e quadros vizinhos é igual ao slerp)
    var d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3], s = d < 0 ? -1 : 1, l = 0;
    for (var i = 0; i < 4; i++) { o[i] = a[i] * (1 - k) + b[i] * s * k; l += o[i] * o[i]; }
    l = 1 / Math.sqrt(l || 1); for (i = 0; i < 4; i++) o[i] *= l;
    return o;
  }

  /* ---------- leitura do .glb ---------- */
  var TAM = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
  function parseGlb(buf) {
    var dv = new DataView(buf);
    if (dv.getUint32(0, true) !== 0x46546C67) throw new Error('não é um .glb');
    var off = 12, json = null, bin = null;
    while (off < buf.byteLength) {
      var len = dv.getUint32(off, true), tipo = dv.getUint32(off + 4, true);
      if (tipo === 0x4E4F534A) json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, off + 8, len)));
      else if (tipo === 0x004E4942) bin = buf.slice(off + 8, off + 8 + len);
      off += 8 + len;
    }
    if (!json || !bin) throw new Error('.glb incompleto');
    function acc(i) {
      var a = json.accessors[i], bv = json.bufferViews[a.bufferView], n = TAM[a.type], cnt = a.count * n;
      var base = (bv.byteOffset || 0) + (a.byteOffset || 0), ct = a.componentType;
      var C = ct === 5126 ? Float32Array : ct === 5125 ? Uint32Array : ct === 5123 ? Uint16Array : ct === 5122 ? Int16Array : ct === 5121 ? Uint8Array : Int8Array;
      var stride = bv.byteStride || 0, el = C.BYTES_PER_ELEMENT;
      var out;
      if (!stride || stride === n * el) out = new C(bin.slice(base, base + cnt * el));
      else { out = new C(cnt); var d = new DataView(bin); for (var k = 0; k < a.count; k++) for (var c = 0; c < n; c++) { var p = base + k * stride + c * el;
        out[k * n + c] = ct === 5126 ? d.getFloat32(p, true) : ct === 5125 ? d.getUint32(p, true) : ct === 5123 ? d.getUint16(p, true) : ct === 5121 ? d.getUint8(p) : ct === 5122 ? d.getInt16(p, true) : d.getInt8(p); } }
      if (a.normalized && C !== Float32Array) { var f = new Float32Array(cnt), mx = ct === 5121 ? 255 : ct === 5123 ? 65535 : ct === 5120 ? 127 : 32767; for (var q = 0; q < cnt; q++) f[q] = Math.max(out[q] / mx, -1); out = f; }
      return out;
    }
    return { json: json, bin: bin, acc: acc };
  }

  function carregaModelo(buf) {
    var g = parseGlb(buf), J = g.json;
    var nos = J.nodes.map(function (n, i) {
      return { i: i, nome: n.name || '', filhos: n.children || [], pai: -1,
        t0: n.translation || [0, 0, 0], r0: n.rotation || [0, 0, 0, 1], s0: n.scale || [1, 1, 1],
        t: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1], local: m4(), mundo: m4(), mesh: n.mesh, skin: n.skin };
    });
    nos.forEach(function (n) { n.filhos.forEach(function (c) { nos[c].pai = n.i; }); });
    var raizes = (J.scenes[J.scene || 0] || J.scenes[0]).nodes;
    var skins = (J.skins || []).map(function (s) {
      var ibm = g.acc(s.inverseBindMatrices), mats = [];
      for (var k = 0; k < s.joints.length; k++) mats.push(ibm.subarray(k * 16, k * 16 + 16));
      return { juntas: s.joints, ibm: mats, final: s.joints.map(function () { return m4(); }) };
    });
    var malhas = [];
    nos.forEach(function (n) {
      if (n.mesh == null) return;
      var me = J.meshes[n.mesh];
      me.primitives.forEach(function (p) {
        var at = p.attributes, pos = g.acc(at.POSITION), nv = pos.length / 3;
        var m = { no: n, nome: me.name || n.nome, pos: pos, nrm: at.NORMAL != null ? g.acc(at.NORMAL) : null, uv: at.TEXCOORD_0 != null ? g.acc(at.TEXCOORD_0) : null,
          idx: g.acc(p.indices), jnt: at.JOINTS_0 != null ? g.acc(at.JOINTS_0) : null, pes: at.WEIGHTS_0 != null ? g.acc(at.WEIGHTS_0) : null,
          alvos: (p.targets || []).map(function (t) { return t.POSITION != null ? g.acc(t.POSITION) : null; }),
          alvosN: (p.targets || []).map(function (t) { return t.NORMAL != null ? g.acc(t.NORMAL) : null; }),
          nomesAlvos: (me.extras && me.extras.targetNames) || [], pesos0: me.weights || (p.targets || []).map(function () { return 0; }),
          mat: J.materials[p.material] || {}, nv: nv, oPos: new Float32Array(nv * 3), oNrm: new Float32Array(nv * 3), mPos: new Float32Array(nv * 3), mNrm: new Float32Array(nv * 3) };
        m.pesos = m.pesos0.slice();
        var pbr = m.mat.pbrMetallicRoughness || {};
        m.cor = pbr.baseColorFactor || [1, 1, 1, 1];
        m.temTex = !!pbr.baseColorTexture;
        m.semLuz = !!(m.mat.extensions && m.mat.extensions.KHR_materials_unlit) || !m.nrm;
        m.contorno = /contorno/i.test(m.nome);
        malhas.push(m);
      });
    });
    var porNome = {}; nos.forEach(function (n) { if (n.nome) porNome[n.nome] = n; });
    var anims = {};
    (J.animations || []).forEach(function (a) {
      var canais = [], dur = 0;
      a.channels.forEach(function (c) {
        var sm = a.samplers[c.sampler], t = g.acc(sm.input), v = g.acc(sm.output), n = nos[c.target.node];
        dur = Math.max(dur, t[t.length - 1] || 0);
        canais.push({ no: n, cam: c.target.path, t: t, v: v, larg: c.target.path === 'rotation' ? 4 : c.target.path === 'weights' ? v.length / t.length : 3, step: sm.interpolation === 'STEP' });
      });
      anims[a.name] = { nome: a.name, canais: canais, dur: dur || 0.001 };
    });
    var img = null, tx = (J.textures || [])[0];
    if (tx && J.images && J.images[tx.source] && J.images[tx.source].bufferView != null) {
      var iv = J.images[tx.source], bv = J.bufferViews[iv.bufferView];
      img = new Blob([new Uint8Array(g.bin, bv.byteOffset || 0, bv.byteLength)], { type: iv.mimeType || 'image/png' });
    }
    return { nos: nos, raizes: raizes, skins: skins, malhas: malhas, anims: anims, porNome: porNome, imgBlob: img };
  }

  /* ---------- amostragem das animações ---------- */
  function amostra(canal, tempo, out) {
    var t = canal.t, n = t.length, L = canal.larg, v = canal.v, i = 0;
    if (tempo <= t[0] || n === 1) { for (var c = 0; c < L; c++) out[c] = v[c]; return out; }
    if (tempo >= t[n - 1]) { for (c = 0; c < L; c++) out[c] = v[(n - 1) * L + c]; return out; }
    var lo = 0, hi = n - 1; while (hi - lo > 1) { i = (lo + hi) >> 1; if (t[i] <= tempo) lo = i; else hi = i; }
    var k = canal.step ? 0 : (tempo - t[lo]) / (t[hi] - t[lo]);
    if (L === 4 && canal.cam === 'rotation') return nlerp(out, v.subarray(lo * 4, lo * 4 + 4), v.subarray(hi * 4, hi * 4 + 4), k);
    for (c = 0; c < L; c++) out[c] = v[lo * L + c] * (1 - k) + v[hi * L + c] * k;
    return out;
  }
  var TMP = new Float32Array(64), TMP2 = new Float32Array(4);
  /* aplica a animação `a` no tempo `tempo` com peso `k` (k = 1: substitui; k < 1: mistura com o que já está) */
  function aplica(mod, a, tempo, k) {
    for (var i = 0; i < a.canais.length; i++) {
      var c = a.canais[i], n = c.no, val = amostra(c, tempo, TMP);
      if (c.cam === 'weights') {
        var ms = mod.malhasDoNo[n.i]; if (!ms) continue;
        ms.forEach(function (m) { for (var w = 0; w < m.pesos.length; w++) m.pesos[w] = k >= 1 ? val[w] : m.pesos[w] * (1 - k) + val[w] * k; });
      } else if (c.cam === 'rotation') {
        if (k >= 1) { n.r[0] = val[0]; n.r[1] = val[1]; n.r[2] = val[2]; n.r[3] = val[3]; }
        else { TMP2[0] = val[0]; TMP2[1] = val[1]; TMP2[2] = val[2]; TMP2[3] = val[3]; nlerp(n.r, n.r, TMP2, k); }
      } else {
        var alvo = c.cam === 'translation' ? n.t : n.s;
        for (var q = 0; q < 3; q++) alvo[q] = k >= 1 ? val[q] : alvo[q] * (1 - k) + val[q] * k;
      }
    }
  }

  /* ---------- WebGL ---------- */
  var VS = 'attribute vec3 aP;attribute vec3 aN;attribute vec2 aU;uniform mat4 uVP;varying vec3 vN;varying vec2 vU;' +
    'void main(){vN=aN;vU=aU;gl_Position=uVP*vec4(aP,1.0);}';
  var FS = 'precision mediump float;varying vec3 vN;varying vec2 vU;uniform sampler2D uT;uniform vec4 uC;uniform float uTex;uniform float uLuz;' +
    'void main(){vec4 c=uC;if(uTex>0.5)c*=texture2D(uT,vU);' +
    'if(uLuz>0.5){vec3 n=normalize(vN);float d=max(dot(n,normalize(vec3(0.45,0.75,0.6))),0.0);' +
    'float l=0.66+0.42*smoothstep(0.0,0.9,d)+0.10*max(n.y,0.0);c.rgb*=l;}' +
    'gl_FragColor=vec4(c.rgb,1.0);}';

  function criarGL(canvas) {
    var gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: true, preserveDrawingBuffer: true });
    if (!gl) throw new Error('sem WebGL');
    function sh(t, s) { var o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; }
    var pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr));
    gl.useProgram(pr);
    return { gl: gl, pr: pr, aP: gl.getAttribLocation(pr, 'aP'), aN: gl.getAttribLocation(pr, 'aN'), aU: gl.getAttribLocation(pr, 'aU'),
      uVP: gl.getUniformLocation(pr, 'uVP'), uT: gl.getUniformLocation(pr, 'uT'), uC: gl.getUniformLocation(pr, 'uC'), uTex: gl.getUniformLocation(pr, 'uTex'), uLuz: gl.getUniformLocation(pr, 'uLuz') };
  }

  function preparaGPU(R, mod) {
    var gl = R.gl;
    mod.malhas.forEach(function (m) {
      m.bP = gl.createBuffer(); m.bN = gl.createBuffer(); m.bU = gl.createBuffer(); m.bI = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, m.bP); gl.bufferData(gl.ARRAY_BUFFER, m.oPos.byteLength, gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, m.bN); gl.bufferData(gl.ARRAY_BUFFER, m.oNrm.byteLength, gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, m.bU); gl.bufferData(gl.ARRAY_BUFFER, m.uv || new Float32Array(m.nv * 2), gl.STATIC_DRAW);
      var idx = m.idx instanceof Uint32Array ? new Uint16Array(m.idx) : m.idx;   // < 65 mil vértices por malha
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.bI); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
      m.nIdx = idx.length; m.tipoIdx = idx instanceof Uint8Array ? gl.UNSIGNED_BYTE : gl.UNSIGNED_SHORT;
    });
    mod.tex = null;
    if (!mod.imgBlob) return Promise.resolve();
    return createImageBitmap(mod.imgBlob).then(function (bmp) {
      var t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);   // paleta: sem borrar uma cor na outra
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bmp);
      mod.tex = t;
    });
  }

  /* pose -> vértices (blendshapes, depois esqueleto) */
  function calculaMundo(mod) {
    function anda(i, paiM) { var n = mod.nos[i]; trs(n.local, n.t, n.r, n.s); if (paiM) mul(n.mundo, paiM, n.local); else n.mundo.set(n.local); for (var c = 0; c < n.filhos.length; c++) anda(n.filhos[c], n.mundo); }
    mod.raizes.forEach(function (r) { anda(r, null); });
    mod.skins.forEach(function (s) { for (var j = 0; j < s.juntas.length; j++) mul(s.final[j], mod.nos[s.juntas[j]].mundo, s.ibm[j]); });
  }
  function deforma(mod, m) {
    var P = m.pos, N = m.nrm, nv = m.nv, mp = m.mPos, mn = m.mNrm, w, i, a;
    mp.set(P); if (N) mn.set(N);
    for (a = 0; a < m.alvos.length; a++) {
      w = m.pesos[a]; if (!w || !m.alvos[a]) continue;
      var D = m.alvos[a]; for (i = 0; i < nv * 3; i++) mp[i] += D[i] * w;
      var DN = m.alvosN[a]; if (DN && N) for (i = 0; i < nv * 3; i++) mn[i] += DN[i] * w;
    }
    var op = m.oPos, on = m.oNrm;
    if (m.no.skin != null && m.jnt) {
      var F = mod.skins[m.no.skin].final, J = m.jnt, W = m.pes;
      for (i = 0; i < nv; i++) {
        var x = mp[i * 3], y = mp[i * 3 + 1], z = mp[i * 3 + 2], nx = N ? mn[i * 3] : 0, ny = N ? mn[i * 3 + 1] : 0, nz = N ? mn[i * 3 + 2] : 0;
        var rx = 0, ry = 0, rz = 0, sx = 0, sy = 0, sz = 0;
        for (var k = 0; k < 4; k++) {
          w = W[i * 4 + k]; if (!w) continue; var M = F[J[i * 4 + k]];
          rx += w * (M[0] * x + M[4] * y + M[8] * z + M[12]); ry += w * (M[1] * x + M[5] * y + M[9] * z + M[13]); rz += w * (M[2] * x + M[6] * y + M[10] * z + M[14]);
          sx += w * (M[0] * nx + M[4] * ny + M[8] * nz); sy += w * (M[1] * nx + M[5] * ny + M[9] * nz); sz += w * (M[2] * nx + M[6] * ny + M[10] * nz);
        }
        op[i * 3] = rx; op[i * 3 + 1] = ry; op[i * 3 + 2] = rz; on[i * 3] = sx; on[i * 3 + 1] = sy; on[i * 3 + 2] = sz;
      }
    } else {
      var Mw = m.no.mundo;
      for (i = 0; i < nv; i++) {
        x = mp[i * 3]; y = mp[i * 3 + 1]; z = mp[i * 3 + 2];
        op[i * 3] = Mw[0] * x + Mw[4] * y + Mw[8] * z + Mw[12]; op[i * 3 + 1] = Mw[1] * x + Mw[5] * y + Mw[9] * z + Mw[13]; op[i * 3 + 2] = Mw[2] * x + Mw[6] * y + Mw[10] * z + Mw[14];
        if (N) { nx = mn[i * 3]; ny = mn[i * 3 + 1]; nz = mn[i * 3 + 2]; on[i * 3] = Mw[0] * nx + Mw[4] * ny + Mw[8] * nz; on[i * 3 + 1] = Mw[1] * nx + Mw[5] * ny + Mw[9] * nz; on[i * 3 + 2] = Mw[2] * nx + Mw[6] * ny + Mw[10] * nz; }
      }
    }
  }

  function desenha(R, mod, canvas) {
    var gl = R.gl, W = canvas.width, H = canvas.height;
    gl.viewport(0, 0, W, H); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK);
    /* câmera ortográfica de frente, na janela do LEIA-ME (a proporção do canvas é a mesma: 1,5 × 1,7) */
    var J = mod.janela || JANELA, sx = 2 / (J.x1 - J.x0), sy = 2 / (J.y1 - J.y0);
    var vp = new Float32Array([sx, 0, 0, 0, 0, sy, 0, 0, 0, 0, -0.2, 0, -(J.x1 + J.x0) * sx / 2, -(J.y1 + J.y0) * sy / 2, 0, 1]);
    gl.uniformMatrix4fv(R.uVP, false, vp);
    if (mod.tex) { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, mod.tex); gl.uniform1i(R.uT, 0); }
    for (var i = 0; i < mod.malhas.length; i++) {
      var m = mod.malhas[i];
      if (m.contorno && mod.semContorno) continue;
      if (m.no.mundo[0] * m.no.mundo[0] + m.no.mundo[1] * m.no.mundo[1] + m.no.mundo[2] * m.no.mundo[2] < 1e-5 && m.no.skin == null) continue;   // "zz" e "?" encolhidos (escondidos)
      gl.bindBuffer(gl.ARRAY_BUFFER, m.bP); gl.bufferSubData(gl.ARRAY_BUFFER, 0, m.oPos);
      gl.enableVertexAttribArray(R.aP); gl.vertexAttribPointer(R.aP, 3, gl.FLOAT, false, 0, 0);
      if (R.aN >= 0) { gl.bindBuffer(gl.ARRAY_BUFFER, m.bN); gl.bufferSubData(gl.ARRAY_BUFFER, 0, m.oNrm); gl.enableVertexAttribArray(R.aN); gl.vertexAttribPointer(R.aN, 3, gl.FLOAT, false, 0, 0); }
      if (R.aU >= 0) { gl.bindBuffer(gl.ARRAY_BUFFER, m.bU); gl.enableVertexAttribArray(R.aU); gl.vertexAttribPointer(R.aU, 2, gl.FLOAT, false, 0, 0); }
      gl.uniform4fv(R.uC, m.cor); gl.uniform1f(R.uTex, m.temTex && mod.tex ? 1 : 0); gl.uniform1f(R.uLuz, m.semLuz ? 0 : 1);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.bI); gl.drawElements(gl.TRIANGLES, m.nIdx, m.tipoIdx, 0);
    }
  }

  /* ---------- o player ---------- */
  function criar(canvas, url, opc) {
    opc = opc || {};
    var R = criarGL(canvas), mod = null, vivo = true, raf = 0, ultQ = 0, relogio = 0, fps = opc.fps || FPS;
    var repouso = opc.repouso || 'idle', umaVez = Object.assign({}, UMA_VEZ, opc.umaVez || {}), gancho = null;
    var semFade = opc.semFade || {};   // outros modelos (bola): outra animação de descanso e outras "uma vez"
    var corpo = null, anterior = null, fade = 1, depois = repouso;
    var fala = 0, falaT = 0, pisca = -1, proxPisca = 2 + Math.random() * 3;
    var olhoAlvo = [0, 0], olho = [0, 0], olhoAte = 0;   // seguir o mouse: -1..1 (x: direita da tela, y: para baixo)

    function baixa(u) { return fetch(u).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); }); }
    function monta(buf) {
      var novo = carregaModelo(buf);
      novo.malhasDoNo = {}; novo.malhas.forEach(function (m) { (novo.malhasDoNo[m.no.i] = novo.malhasDoNo[m.no.i] || []).push(m); });
      novo.semContorno = !!opc.semContorno; novo.janela = opc.janela || null;
      return preparaGPU(R, novo).then(function () {
        var velho = mod; mod = novo;
        /* troca de roupa no meio de uma animação: continua do mesmo ponto */
        if (corpo) corpo = { a: mod.anims[corpo.a.nome] || mod.anims[repouso], t: corpo.t };
        if (anterior) anterior = null;
        if (velho) liberaGPU(velho);
        if (!corpo) toca(repouso);
        return api;
      });
    }
    function liberaGPU(m) { var gl = R.gl; m.malhas.forEach(function (x) { [x.bP, x.bN, x.bU, x.bI].forEach(function (b) { try { gl.deleteBuffer(b); } catch (e) {} }); }); if (m.tex) try { gl.deleteTexture(m.tex); } catch (e) {} }

    function nomeDe(s, reserva) {
      s = String(s || 'idle').toLowerCase();
      var n = DO_APP[s] || s;
      if (mod && mod.anims[n]) return n;
      var r = reserva && (DO_APP[reserva] || reserva);
      return mod && r && mod.anims[r] ? r : 'idle';
    }
    function toca(nome, dps, desde) {
      if (!mod) return;
      var a = mod.anims[nome] || mod.anims[repouso]; if (!a) return;
      if (corpo && corpo.a === a && !umaVez[nome]) return;   // já está nessa (repete sozinha): não recomeça
      anterior = corpo && !semFade[nome] ? { a: corpo.a, t: corpo.t } : null; fade = anterior ? 0 : 1;   // semFade: batidas entram na hora (o amasso é nos primeiros quadros)
      corpo = { a: a, t: Math.max(0, +desde || 0) }; depois = dps || repouso;
    }
    function estado(s, reserva) { toca(nomeDe(s, reserva)); }

    function passo(dt) {
      if (!mod) return;
      relogio += dt;
      /* corpo */
      if (corpo) {
        corpo.t += dt;
        if (corpo.t >= corpo.a.dur) {
          if (umaVez[corpo.a.nome]) { corpo.t = corpo.a.dur; if (depois !== corpo.a.nome) toca(depois); }   // depois = ela mesma: fica parada no último quadro
          else corpo.t %= corpo.a.dur;
        }
      }
      if (anterior) { anterior.t = Math.min(anterior.t + dt, anterior.a.dur); fade = Math.min(1, fade + dt / FADE); if (fade >= 1) anterior = null; }
      /* volta tudo para a pose de descanso e aplica por cima */
      mod.nos.forEach(function (n) { n.t[0] = n.t0[0]; n.t[1] = n.t0[1]; n.t[2] = n.t0[2]; n.r[0] = n.r0[0]; n.r[1] = n.r0[1]; n.r[2] = n.r0[2]; n.r[3] = n.r0[3]; n.s[0] = n.s0[0]; n.s[1] = n.s0[1]; n.s[2] = n.s0[2]; });
      mod.malhas.forEach(function (m) { for (var w = 0; w < m.pesos.length; w++) m.pesos[w] = m.pesos0[w] || 0; });
      if (anterior) { aplica(mod, anterior.a, anterior.t, 1); aplica(mod, corpo.a, corpo.t, fade); }
      else if (corpo) aplica(mod, corpo.a, corpo.t, 1);
      /* piscar de vez em quando (por cima de tudo, menos onde o olho já está fechado) */
      var pa = mod.anims.pisca;
      if (pa) {
        if (pisca < 0) { proxPisca -= dt; if (proxPisca <= 0) { if (!corpo || !SEM_PISCAR[corpo.a.nome]) pisca = 0; proxPisca = 2.5 + Math.random() * 3.5; } }
        else { pisca += dt; if (pisca >= pa.dur) pisca = -1; else aplica(mod, pa, pisca, 1); }
      }
      /* falando: boca mexendo por cima enquanto houver fala */
      var fa = mod.anims.falando;
      if (fa && fala > 0) { fala -= dt; falaT = (falaT + dt) % fa.dur; aplica(mod, fa, falaT, 1); }
      olhaMouse(dt);
      if (gancho) try { gancho(dt, ajuda); } catch (e) {}   // quem usa o player mexe em nós depois das animações (bola: direção e giro)
      calculaMundo(mod);
      for (var i = 0; i < mod.malhas.length; i++) deforma(mod, mod.malhas[i]);
    }

    /* olhos (blendshapes olhar_*) e um pouco a cabeça na direção do mouse. Sem mouse mexendo há 6 s, volta ao meio.
     * Não mexe onde o olho está fechado (dormindo, rindo…) nem espiando/arrastado (a animação manda na cabeça). */
    var QV = [0, 0, 0, 1];
    function olhaMouse(dt) {
      var ativo = relogio < olhoAte && corpo && !SEM_PISCAR[corpo.a.nome] && !/^(espiando|arrastado|cai|entra|sai)/.test(corpo.a.nome);
      var ax = ativo ? olhoAlvo[0] : 0, ay = ativo ? olhoAlvo[1] : 0, k = 1 - Math.exp(-dt * 7);
      olho[0] += (ax - olho[0]) * k; olho[1] += (ay - olho[1]) * k;
      var x = olho[0], y = olho[1];
      if (Math.abs(x) < 0.01 && Math.abs(y) < 0.01) return;
      (mod.malhas || []).forEach(function (m) {
        if (m.nome !== 'olhos') return;
        var soma = function (nome, w) { var i = m.nomesAlvos.indexOf(nome); if (i >= 0 && w > 0) m.pesos[i] = Math.min(1, m.pesos[i] + w); };
        soma('olhar_esquerda', x); soma('olhar_direita', -x); soma('olhar_baixo', y * 0.8); soma('olhar_cima', -y * 0.8);   // esquerda dele = direita da tela
      });
      var cab = mod.porNome.cabeca;
      if (cab) {   // vira a cabeça de leve: até ~14° para o lado e ~7° para cima/baixo
        var a = x * 0.25, b = y * 0.12, ca = Math.cos(a / 2), sa = Math.sin(a / 2), cb = Math.cos(b / 2), sb = Math.sin(b / 2);
        QV[0] = sb * ca; QV[1] = cb * sa; QV[2] = -sb * sa; QV[3] = cb * ca;   // yaw (Y) depois pitch (X)
        var r = cab.r, x1 = r[0], y1 = r[1], z1 = r[2], w1 = r[3], x2 = QV[0], y2 = QV[1], z2 = QV[2], w2 = QV[3];
        r[0] = w1 * x2 + x1 * w2 + y1 * z2 - z1 * y2; r[1] = w1 * y2 - x1 * z2 + y1 * w2 + z1 * x2; r[2] = w1 * z2 + x1 * y2 - y1 * x2 + z1 * w2; r[3] = w1 * w2 - x1 * x2 - y1 * y2 - z1 * z2;
      }
    }

    function quadro(ts) {
      raf = 0; if (!vivo) return;
      if (document.hidden) { ultQ = 0; agenda(); return; }
      var dt = ultQ ? (ts - ultQ) / 1000 : 0;
      if (ultQ && dt < 1 / fps - 0.004) { agenda(); return; }
      ultQ = ts; dt = Math.min(dt, 0.1);
      ajustaTamanho();
      if (mod) { passo(dt); desenha(R, mod, canvas); }
      agenda();
    }
    function agenda() { if (vivo && !raf) raf = requestAnimationFrame(quadro); }
    function ajustaTamanho() {
      var dpr = Math.min(2, window.devicePixelRatio || 1), w = Math.round((canvas.clientWidth || 120) * dpr), h = Math.round((canvas.clientHeight || 136) * dpr);
      if (w > 0 && h > 0 && (canvas.width !== w || canvas.height !== h)) { canvas.width = w; canvas.height = h; }
    }
    document.addEventListener('visibilitychange', function () { if (!document.hidden) agenda(); });

    /* ajuda do gancho: nó pelo nome (t, r, s mexíveis) e misturar uma animação num tempo com peso k */
    var ajuda = {
      no: function (n) { return mod && mod.porNome[n]; },
      mistura: function (n, t, k) { var a = mod && mod.anims[n]; if (a && k > 0.001) aplica(mod, a, ((t % a.dur) + a.dur) % a.dur, Math.min(1, k)); },
      duracao: function (n) { return mod && mod.anims[n] ? mod.anims[n].dur : 0; }
    };
    var api = {
      estado: estado,
      toca: function (n, d, desde) { toca(mod && mod.anims[n] ? n : nomeDe(n), d, desde); },
      /* modo manual (opc.parado): quem usa avança o tempo e desenha (vários modelos no mesmo relógio: a partida de vôlei) */
      avanca: function (dt) { if (!mod) return; ajustaTamanho(); passo(Math.max(0, Math.min(0.1, +dt || 0))); desenha(R, mod, canvas); },
      falando: function (ms) { fala = Math.max(fala, (+ms || 0) / 1000); },
      cala: function () { fala = 0; },
      gancho: function (fn) { gancho = typeof fn === 'function' ? fn : null; },
      /* mouse em relação à cabeça, em px de tela: o boneco olha para lá (some sozinho 6 s depois do último aviso) */
      olhar: function (dx, dy) {
        var alc = 260;   // a partir de ~260 px de distância já olha "todo" para o lado
        olhoAlvo[0] = Math.max(-1, Math.min(1, dx / alc)); olhoAlvo[1] = Math.max(-1, Math.min(1, dy / alc));
        olhoAte = relogio + 6;
      },
      fps: function (n) { fps = Math.max(10, Math.min(60, +n || FPS)); },
      atual: function () { return corpo ? corpo.a.nome : ''; },
      tempo: function () { return corpo ? corpo.t : 0; },
      tem: function (n) { n = String(n || '').toLowerCase(); return !!(mod && mod.anims[DO_APP[n] || n]); },
      animacoes: function () { return mod ? Object.keys(mod.anims) : []; },
      duracao: function (n) { return mod && mod.anims[n] ? mod.anims[n].dur : 0; },
      trocaModelo: function (u) { return baixa(u).then(monta); },
      contorno: function (on) { if (mod) mod.semContorno = !on; opc.semContorno = !on; },
      /* figurinha parada: a animação `nome` no tempo t (segundos), sem piscar nem falar */
      foto: function (nome, t, extra) {
        if (!mod) return; var a = mod.anims[nome] || mod.anims.idle; extra = extra || {};
        corpo = { a: a, t: Math.min(t || 0, a.dur) }; anterior = null; fade = 1; proxPisca = 1e9;
        pisca = extra.pisca != null ? extra.pisca : -1; fala = extra.fala != null ? 1 : 0; falaT = extra.fala || 0;   // pisca/falando parados num tempo
        var guarda = umaVez[a.nome]; if (guarda) umaVez[a.nome] = 0; passo(0); if (guarda) umaVez[a.nome] = guarda;
        ajustaTamanho(); desenha(R, mod, canvas);
      },
      parar: function () { vivo = false; if (raf) cancelAnimationFrame(raf); raf = 0; },
      destroi: function () { api.parar(); if (mod) liberaGPU(mod); mod = null; }
    };
    return baixa(url).then(monta).then(function () { if (!opc.parado) agenda(); return api; });
  }

  G.Dudu3D = { criar: criar, JANELA: JANELA, _parseGlb: parseGlb, _carregaModelo: carregaModelo };
})(typeof window !== 'undefined' ? window : globalThis);
