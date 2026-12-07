'use strict';

/**
 * Estilos (temas) da barra Du-Du
 * Cada tema define matiz (--h), saturação (--s), escuridão (--dk), opacidade (--au) e cursores.
 */

(function() {
  // Lista de todos os estilos disponíveis
  const ESTILOS = {
    // Temas originais (mantidos)
    cmin: { nome: 'Cyber Mínimo', h: 290, s: 85, dk: 0, au: 0.5 },
    cyber: { nome: 'Cyber', h: 290, s: 85, dk: 0, au: 0.65 },
    capri: { nome: 'Capri', h: 200, s: 60, dk: 0, au: 0.6 },
    gameboy: { nome: 'Game Boy', h: 110, s: 50, dk: 0, au: 0.65 },
    vhs: { nome: 'VHS', h: 10, s: 90, dk: 0, au: 0.7 },
  };


  // Aplica o tema escolhido aos CSS custom properties
  window.estiloApply = function(root, opt) {
    opt = opt || {};
    const st = opt.estilo ? ESTILOS[opt.estilo] : ESTILOS.cmin;
    if (!st) return;
    
    root.style.setProperty('--h', st.h || 210);
    root.style.setProperty('--s', st.s || 50);
    root.style.setProperty('--dk', st.dk || 0);
    root.style.setProperty('--au', st.au || 0.5);
    
    // Aplicar data-sty para identificar o tema ativo
    if (root && opt.estilo) {
      root.setAttribute('data-sty', opt.estilo);
    }
    
    // Cursores personalizados por estilo (opcional)
    const cursores = {
      'pointer': 'url(data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIyNCIgaGVpZ2h0PSIyNCIgdmlld0JveD0iMCAwIDI0IDI0Ij48cGF0aCBkPSJNMjAgNCBMIDQgMjAgbDYtMTAgaCA1eiIgZmlsbD0iIzAwMCIvPjwvc3ZnPikgNCA0LCBhdXRvIAovL0F1dG8gY3Vyc29y',
      'text': 'text',
      'default': 'default'
    };
    
    // Aplica cursores (opcional, remover se não houver SVG)
    root.style.setProperty('--cur-a', cursores.pointer || 'pointer');
    root.style.setProperty('--cur-t', cursores.text || 'text');
  };

  // Retorna a lista de estilos disponíveis
  window.estilosLista = function() {
    return Object.entries(ESTILOS).map(([key, val]) => ({
      id: key,
      nome: val.nome
    }));
  };

  // Inicializa aplicando o tema padrão
  if (document.documentElement) {
    window.estiloApply(document.documentElement, { estilo: 'cmin' });
  }
})();
