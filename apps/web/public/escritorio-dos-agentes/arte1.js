/* ============================================================
   ARTE, parte 1: pincel, paleta e bonecos.
   Tudo é desenhado pixel a pixel aqui; nenhuma imagem de fora.
   ============================================================ */
var ARTE = (function () {
  'use strict';
  var K = '#16211f';
  var C = {
    K: K,
    M0: '#f2cf9b', M1: '#dfb07a', M2: '#c48d55', M3: '#9a6538', M4: '#6f4526',
    T0: '#8ad6cd', T1: '#4fb3ab', T2: '#2d827d', T3: '#1f6a65', T4: '#164c49', T5: '#0d3230',
    O0: '#ffc893', O1: '#ffa450', O2: '#f38121', O3: '#c85f10', O4: '#8f400a',
    C0: '#fffaf0', C1: '#f7eedb', C2: '#e9dbbd', C3: '#cfbd97',
    G0: '#f3f7f7', G1: '#d9e3e5', G2: '#aebfc5', G3: '#768991', G4: '#485a64', G5: '#2b3a43', G6: '#1b262d',
    V0: '#a8dd7c', V1: '#6fbf5f', V2: '#459a52', V3: '#2c7145', V4: '#1b4c33',
    A0: '#c9f3f0', A1: '#86dfe2', A2: '#46bccd', A3: '#2a90b3', A4: '#1c6590',
    S1: '#f8e6b8', S2: '#e8cd8d', S3: '#c9a865',
    R1: '#f08a74', R2: '#d14b3c', R3: '#93291f',
    Y1: '#ffe08a', Y2: '#f2b93b',
    frio: '#5b8fc9', morno: '#d9a520', quente: '#d64533'
  };

  function cv(w, h) {
    var c = document.createElement('canvas');
    c.width = Math.max(1, w); c.height = Math.max(1, h);
    return c;
  }
  function hex(h) { return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]; }
  function mistura(a, b, k) {
    var x = hex(a), y = hex(b), s = '#';
    for (var i = 0; i < 3; i++) s += ('0' + Math.round(x[i] + (y[i] - x[i]) * k).toString(16)).slice(-2);
    return s;
  }
  function escuro(c, k) { return mistura(c, '#14202e', k === undefined ? 0.25 : k); }
  function claro(c, k) { return mistura(c, '#fff6dd', k === undefined ? 0.3 : k); }

  /* pincel com as formas que a arte usa */
  function pincel(c, dx, dy) {
    var g = c.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingEnabled = false;
    if (dx || dy) g.translate(dx || 0, dy || 0);
    var t = {
      g: g,
      r: function (x, y, w, h, cor) { g.fillStyle = cor; g.fillRect(x, y, w, h); return t; },
      p: function (x, y, cor) { g.fillStyle = cor; g.fillRect(x, y, 1, 1); return t; },
      f: function (lista, cor, oy) { /* faixas: [y, x0, x1] */
        g.fillStyle = cor;
        for (var i = 0; i < lista.length; i++) g.fillRect(lista[i][1], lista[i][0] + (oy || 0), lista[i][2] - lista[i][1] + 1, 1);
        return t;
      },
      rr: function (x, y, w, h, cor, n) { /* retângulo de cantos cortados */
        n = n || 1; g.fillStyle = cor;
        for (var i = 0; i < n; i++) { g.fillRect(x + n - i, y + i, w - 2 * (n - i), 1); g.fillRect(x + n - i, y + h - 1 - i, w - 2 * (n - i), 1); }
        g.fillRect(x, y + n, w, h - 2 * n);
        return t;
      },
      d: function (cx, cy, raio, cor) { /* disco */
        g.fillStyle = cor;
        for (var y = Math.floor(cy - raio); y <= Math.ceil(cy + raio); y++) {
          var q = raio * raio - (y - cy) * (y - cy);
          if (q < 0) continue;
          var m = Math.sqrt(q), a = Math.round(cx - m), b = Math.round(cx + m);
          g.fillRect(a, y, b - a + 1, 1);
        }
        return t;
      },
      l: function (x0, y0, x1, y1, cor, e) { /* linha */
        var n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
        g.fillStyle = cor; e = e || 1;
        for (var i = 0; i <= n; i++) g.fillRect(Math.round(x0 + (x1 - x0) * i / n), Math.round(y0 + (y1 - y0) * i / n), e, e);
        return t;
      },
      curva: function (x0, y0, cx, cy, x1, y1, cor, e) {
        g.fillStyle = cor; e = e || 1;
        for (var i = 0; i <= 28; i++) {
          var k = i / 28, u = 1 - k;
          g.fillRect(Math.round(u * u * x0 + 2 * u * k * cx + k * k * x1), Math.round(u * u * y0 + 2 * u * k * cy + k * k * y1), e, e);
        }
        return t;
      }
    };
    return t;
  }

  /* contorno de 1 px em volta de tudo que foi pintado */
  function contorno(c, cor) {
    var g = c.getContext('2d', { willReadFrequently: true });
    var w = c.width, h = c.height, a = g.getImageData(0, 0, w, h).data, pts = [];
    function cheio(x, y) { return x >= 0 && y >= 0 && x < w && y < h && a[(y * w + x) * 4 + 3] > 127; }
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
      if (!cheio(x, y) && (cheio(x - 1, y) || cheio(x + 1, y) || cheio(x, y - 1) || cheio(x, y + 1))) pts.push([x, y]);
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = cor || K;
    pts.forEach(function (p) { g.fillRect(p[0], p[1], 1, 1); });
    return c;
  }
  /* móvel: desenha em w x h e devolve a tela com 1 px de folga e contorno */
  function movel(w, h, fn, semContorno) {
    var c = cv(w + 2, h + 2);
    fn(pincel(c, 1, 1));
    if (!semContorno) contorno(c, K);
    return c;
  }
  function espelho(o) {
    var c = cv(o.width, o.height), g = c.getContext('2d');
    g.imageSmoothingEnabled = false;
    g.translate(o.width, 0); g.scale(-1, 1); g.drawImage(o, 0, 0);
    return c;
  }
  /* silhueta em uma cor só (para o realce de quem está selecionado) */
  function realce(o, cor) {
    var c = cv(o.width + 2, o.height + 2), g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(o, 1, 1);
    contorno(c, cor);
    g.globalCompositeOperation = 'destination-out';
    g.drawImage(o, 1, 1);
    return c;
  }

  /* ---------------- letras pequenas para placas ---------------- */
  var LETRAS = {
    A: ['.#.', '#.#', '###', '#.#', '#.#'], D: ['##.', '#.#', '#.#', '#.#', '##.'], E: ['###', '#..', '##.', '#..', '###'],
    G: ['.##', '#..', '#.#', '#.#', '.##'], I: ['#', '#', '#', '#', '#'], M: ['#...#', '##.##', '#.#.#', '#...#', '#...#'],
    N: ['#..#', '##.#', '#.##', '#..#', '#..#'], O: ['###', '#.#', '#.#', '#.#', '###'], P: ['##.', '#.#', '##.', '#..', '#..'],
    S: ['.##', '#..', '.#.', '..#', '##.'], V: ['#...#', '#...#', '.#.#.', '.#.#.', '..#..'], R: ['##.', '#.#', '##.', '#.#', '#.#'],
    L: ['#..', '#..', '#..', '#..', '###'], T: ['###', '.#.', '.#.', '.#.', '.#.'], C: ['.##', '#..', '#..', '#..', '.##'],
    U: ['#.#', '#.#', '#.#', '#.#', '###'], '-': ['..', '..', '##', '..', '..'], ' ': ['..', '..', '..', '..', '..']
  };
  function escrever(t, texto, x, y, cor, k) {
    k = k || 1;
    for (var i = 0; i < texto.length; i++) {
      var m = LETRAS[texto[i]] || LETRAS[' '];
      for (var ly = 0; ly < 5; ly++) for (var lx = 0; lx < m[ly].length; lx++) if (m[ly][lx] === '#') t.r(x + lx * k, y + ly * k, k, k, cor);
      x += (m[0].length + 1) * k;
    }
    return x;
  }

  /* ============================================================
     BONECOS: 20 x 30, pés na linha 26, centro em x = 10
     ============================================================ */
  var CAB = [[4, 6, 13], [5, 5, 14], [6, 4, 15], [7, 4, 15], [8, 4, 15], [9, 4, 15], [10, 4, 15], [11, 4, 15], [12, 4, 15], [13, 5, 14], [14, 6, 13]];
  var OLHO = '#1c2a35';

  function cabeloFrente(t, L, o) {
    var h = L.cabelo, H = claro(h, 0.28), D = escuro(h, 0.3);
    switch (L.estilo) {
      case 'curto':
        t.f([[2, 7, 13], [3, 5, 14], [4, 4, 15], [5, 4, 15], [6, 4, 15], [7, 4, 7], [7, 11, 15], [8, 4, 4], [8, 14, 15], [9, 4, 4], [9, 15, 15]], h, o);
        t.f([[3, 8, 12], [4, 7, 9], [5, 12, 13]], H, o); t.f([[6, 8, 10], [7, 7, 7]], D, o); break;
      case 'coque':
        t.d(9.5, 1.5 + o, 2.6, h); t.f([[0, 9, 10]], H, o);
        t.f([[3, 6, 13], [4, 5, 14], [5, 4, 15], [6, 4, 15], [7, 4, 8], [7, 12, 15], [8, 4, 6], [8, 14, 15], [9, 4, 4], [9, 15, 15], [10, 4, 4], [10, 15, 15]], h, o);
        t.f([[4, 7, 9], [5, 11, 13]], H, o); t.f([[3, 8, 11], [6, 9, 10]], D, o); break;
      case 'rabo':
        t.f([[2, 7, 12], [3, 5, 14], [4, 4, 15], [5, 3, 16], [6, 3, 16], [7, 3, 10], [7, 14, 16], [8, 3, 7], [8, 15, 16], [9, 3, 4], [9, 15, 16], [10, 3, 4], [10, 15, 16], [11, 3, 4], [11, 15, 16], [12, 3, 4], [12, 15, 16], [13, 3, 4], [13, 15, 16], [14, 3, 4], [14, 15, 16], [15, 3, 4], [15, 15, 16], [16, 4, 4], [16, 15, 15]], h, o);
        t.f([[3, 8, 11], [4, 6, 8], [5, 11, 14]], H, o); t.f([[7, 8, 10], [8, 6, 7], [13, 4, 4], [14, 15, 15]], D, o); break;
      case 'black':
        t.f([[-1, 7, 12], [0, 5, 14], [1, 3, 16], [2, 2, 17], [3, 2, 17], [4, 1, 18], [5, 1, 18], [6, 1, 18], [7, 1, 18], [8, 1, 4], [8, 15, 18], [9, 2, 3], [9, 16, 17], [10, 2, 3], [10, 16, 17], [11, 3, 3], [11, 16, 16]], h, o);
        [[5, 1], [9, 0], [13, 2], [3, 4], [7, 4], [11, 5], [15, 4], [5, 6], [16, 7], [9, 3]].forEach(function (p) { t.p(p[0], p[1] + o, H); });
        t.f([[7, 5, 6], [7, 9, 11], [7, 14, 14]], D, o); break;
      case 'chanel':
        t.f([[2, 7, 12], [3, 5, 14], [4, 4, 15], [5, 3, 16], [6, 3, 16], [7, 3, 16], [8, 3, 4], [8, 15, 16], [9, 3, 4], [9, 15, 16], [10, 3, 4], [10, 15, 16], [11, 3, 4], [11, 15, 16], [12, 3, 4], [12, 15, 16], [13, 3, 5], [13, 14, 16]], h, o);
        t.f([[3, 7, 11], [4, 6, 8], [5, 12, 14]], H, o); t.f([[7, 5, 6], [7, 9, 10], [7, 13, 14], [13, 3, 3], [13, 16, 16]], D, o); break;
      case 'bone':
        t.f([[8, 4, 4], [8, 15, 15], [9, 4, 4], [9, 15, 15], [10, 4, 4], [10, 15, 15]], h, o);
        t.f([[1, 7, 12], [2, 5, 14], [3, 4, 15], [4, 4, 15], [5, 4, 15], [6, 4, 15]], L.bone, o);
        t.f([[2, 7, 9], [3, 6, 7]], claro(L.bone), o); t.r(8, 3 + o, 4, 3, '#ffffff'); t.r(9, 4 + o, 2, 1, C.T3);
        t.f([[7, 3, 16]], escuro(L.bone, 0.35), o); t.f([[8, 5, 14]], escuro(L.pele, 0.28), o); break;
      case 'cacho':
        t.f([[1, 7, 12], [2, 5, 14], [3, 4, 15], [4, 3, 16], [5, 3, 16], [6, 3, 16], [7, 3, 6], [7, 9, 11], [7, 14, 16], [8, 3, 4], [8, 15, 16], [9, 3, 4], [9, 15, 16], [10, 3, 3], [10, 16, 16]], h, o);
        [[6, 2], [10, 1], [13, 3], [5, 5], [9, 4], [15, 5]].forEach(function (p) { t.p(p[0], p[1] + o, H); }); break;
      default:
        t.f([[5, 8, 10]], claro(L.pele, 0.35), o);
    }
  }
  function cabeloCostas(t, L, o) {
    var h = L.cabelo, H = claro(h, 0.28), D = escuro(h, 0.3);
    var base = [[2, 7, 12], [3, 5, 14], [4, 4, 15], [5, 4, 15], [6, 4, 15], [7, 4, 15], [8, 4, 15], [9, 4, 15], [10, 4, 15], [11, 4, 15], [12, 5, 14]];
    switch (L.estilo) {
      case 'curto': t.f(base, h, o); t.f([[3, 8, 12], [4, 6, 8], [6, 11, 13]], H, o); t.f([[11, 6, 13], [12, 5, 14]], D, o); break;
      case 'coque': t.f(base, h, o); t.f([[12, 6, 13]], D, o); t.d(9.5, 2.5 + o, 3.4, D); t.d(9.5, 2 + o, 2.6, h); t.f([[1, 8, 9], [6, 6, 7], [8, 12, 13]], H, o); break;
      case 'rabo': t.f(base.concat([[5, 3, 16], [6, 3, 16], [13, 5, 14]]), h, o); t.f([[4, 7, 10], [6, 12, 14]], H, o); t.f([[12, 5, 14], [13, 6, 13]], D, o);
        t.r(8, 8 + o, 4, 2, C.O2); t.f([[10, 7, 12], [11, 7, 12], [12, 7, 12], [13, 7, 12], [14, 7, 12], [15, 7, 12], [16, 8, 11], [17, 8, 11], [18, 9, 10]], h, o); t.f([[11, 8, 8], [12, 8, 8], [13, 8, 8], [14, 8, 8]], H, o); t.f([[12, 12, 12], [13, 12, 12], [14, 12, 12], [15, 12, 12]], D, o); break;
      case 'black': t.f([[-1, 7, 12], [0, 5, 14], [1, 3, 16], [2, 2, 17], [3, 2, 17], [4, 1, 18], [5, 1, 18], [6, 1, 18], [7, 1, 18], [8, 1, 18], [9, 2, 17], [10, 2, 17], [11, 3, 16], [12, 4, 15], [13, 6, 13]], h, o);
        [[5, 1], [9, 0], [13, 2], [3, 4], [7, 4], [11, 5], [15, 4], [5, 7], [16, 7], [9, 8], [13, 9], [7, 10]].forEach(function (p) { t.p(p[0], p[1] + o, H); }); t.f([[12, 6, 13], [13, 7, 12]], D, o); break;
      case 'chanel': t.f(base.concat([[5, 3, 16], [6, 3, 16], [7, 3, 16], [8, 3, 16], [9, 3, 16], [10, 3, 16], [11, 3, 16], [12, 3, 16], [13, 3, 16], [14, 4, 15]]), h, o); t.f([[4, 6, 9], [6, 11, 14], [9, 5, 6]], H, o); t.f([[13, 4, 15], [14, 4, 15]], D, o); break;
      case 'bone': t.f([[7, 4, 15], [8, 4, 15], [9, 4, 15], [10, 4, 15], [11, 4, 15], [12, 5, 14]], h, o); t.f([[12, 6, 13]], D, o);
        t.f([[1, 7, 12], [2, 5, 14], [3, 4, 15], [4, 4, 15], [5, 4, 15], [6, 4, 15]], L.bone, o); t.f([[2, 7, 9]], claro(L.bone), o); t.r(8, 6 + o, 4, 1, C.C1); t.f([[7, 4, 7], [7, 12, 15]], escuro(L.bone, 0.35), o); break;
      case 'cacho': t.f([[1, 7, 12], [2, 5, 14], [3, 4, 15], [4, 3, 16], [5, 3, 16], [6, 3, 16], [7, 3, 16], [8, 3, 16], [9, 3, 16], [10, 3, 16], [11, 4, 15], [12, 5, 14]], h, o);
        [[6, 2], [10, 3], [13, 4], [5, 6], [9, 7], [14, 8], [7, 10]].forEach(function (p) { t.p(p[0], p[1] + o, H); }); break;
      default: t.f([[5, 8, 10]], claro(L.pele, 0.35), o);
    }
  }
  function cabeloLado(t, L, o) { /* olhando para a direita */
    var h = L.cabelo, H = claro(h, 0.28), D = escuro(h, 0.3);
    switch (L.estilo) {
      case 'curto': t.f([[2, 7, 13], [3, 5, 14], [4, 4, 15], [5, 4, 15], [6, 4, 15], [7, 4, 9], [7, 13, 15], [8, 4, 7], [9, 4, 6], [10, 4, 6], [11, 4, 5], [12, 4, 5]], h, o); t.f([[3, 8, 12], [4, 6, 8]], H, o); t.f([[7, 8, 9], [11, 4, 4], [12, 4, 5]], D, o); break;
      case 'coque': t.d(4.5, 3 + o, 2.8, h); t.p(4, 1 + o, H); t.f([[3, 7, 13], [4, 5, 14], [5, 4, 15], [6, 4, 15], [7, 4, 10], [8, 4, 7], [9, 4, 6], [10, 4, 5], [11, 4, 5]], h, o); t.f([[4, 8, 11]], H, o); t.f([[7, 9, 10], [10, 4, 5]], D, o); break;
      case 'rabo': t.f([[2, 7, 12], [3, 5, 14], [4, 4, 15], [5, 3, 15], [6, 3, 15], [7, 3, 11], [8, 3, 8], [9, 3, 7], [10, 3, 6], [11, 3, 6], [12, 4, 6]], h, o); t.r(2, 8 + o, 2, 2, C.O2); t.f([[9, 0, 2], [10, -1, 2], [11, -1, 2], [12, -1, 2], [13, -1, 2], [14, -1, 1], [15, 0, 1], [16, 0, 0]], h, o); t.f([[3, 8, 11], [4, 6, 8]], H, o); t.f([[7, 10, 11], [13, -1, -1]], D, o); break;
      case 'black': t.f([[-1, 6, 12], [0, 4, 14], [1, 3, 15], [2, 2, 16], [3, 1, 16], [4, 1, 16], [5, 1, 16], [6, 1, 16], [7, 1, 12], [7, 14, 15], [8, 1, 8], [9, 1, 7], [10, 2, 6], [11, 2, 6], [12, 4, 5]], h, o); [[5, 1], [9, 0], [13, 2], [3, 4], [7, 4], [11, 5], [4, 8]].forEach(function (p) { t.p(p[0], p[1] + o, H); }); t.f([[7, 9, 11], [11, 3, 5]], D, o); break;
      case 'chanel': t.f([[2, 7, 12], [3, 5, 14], [4, 4, 15], [5, 3, 15], [6, 3, 15], [7, 3, 15], [8, 3, 9], [9, 3, 8], [10, 3, 8], [11, 3, 8], [12, 3, 8], [13, 3, 8], [14, 4, 7]], h, o); t.f([[3, 7, 11], [5, 5, 7]], H, o); t.f([[7, 13, 15], [13, 4, 8], [14, 4, 7]], D, o); break;
      case 'bone': t.f([[7, 4, 8], [8, 4, 7], [9, 4, 6], [10, 4, 6], [11, 4, 5], [12, 5, 5]], h, o); t.f([[1, 7, 12], [2, 5, 14], [3, 4, 15], [4, 4, 15], [5, 4, 15], [6, 4, 15]], L.bone, o); t.f([[2, 7, 9], [3, 6, 7]], claro(L.bone), o); t.f([[7, 11, 18], [6, 15, 17]], escuro(L.bone, 0.35), o); break;
      case 'cacho': t.f([[1, 7, 12], [2, 5, 14], [3, 4, 15], [4, 3, 16], [5, 3, 16], [6, 3, 15], [7, 3, 10], [8, 3, 8], [9, 3, 6], [10, 3, 6], [11, 4, 5]], h, o); [[6, 2], [10, 1], [13, 3], [5, 5], [9, 4]].forEach(function (p) { t.p(p[0], p[1] + o, H); }); break;
      default: t.f([[5, 8, 10]], claro(L.pele, 0.35), o);
    }
  }
  function cabecaFrente(t, L, o, olhos) {
    var s = L.pele, S = escuro(s, 0.2);
    t.f(CAB, s, o); t.f([[14, 6, 13], [13, 13, 14]], S, o);
    t.r(3, 9 + o, 1, 3, s).r(16, 9 + o, 1, 3, S);
    if (olhos === 'fechados') { t.r(6, 11 + o, 2, 1, OLHO).r(12, 11 + o, 2, 1, OLHO); }
    else { t.r(6, 9 + o, 2, 3, OLHO).r(12, 9 + o, 2, 3, OLHO); t.p(6, 9 + o, '#ffffff').p(12, 9 + o, '#ffffff'); }
    var rosa = mistura(s, '#e2604f', 0.36);
    t.r(5, 12 + o, 1, 1, rosa).r(14, 12 + o, 1, 1, rosa);
    t.r(9, 13 + o, 2, 1, mistura(s, '#6d2420', 0.6));
    if (L.barba) { t.f([[12, 4, 5], [12, 14, 15], [13, 5, 8], [13, 11, 14], [14, 6, 13]], L.barba, o); }
    cabeloFrente(t, L, o);
    if (L.oculos) {
      var q = L.oculos;
      t.r(5, 8 + o, 4, 1, q).r(5, 12 + o, 4, 1, q).r(5, 9 + o, 1, 3, q).r(8, 9 + o, 1, 3, q);
      t.r(11, 8 + o, 4, 1, q).r(11, 12 + o, 4, 1, q).r(11, 9 + o, 1, 3, q).r(14, 9 + o, 1, 3, q).r(9, 10 + o, 2, 1, q);
    }
    if (L.fone) { t.f([[1, 6, 13], [2, 5, 6], [2, 13, 14], [3, 4, 4], [3, 15, 15]], C.G5, o); t.r(2, 8 + o, 2, 4, C.G5).r(16, 8 + o, 2, 4, C.G5).p(2, 9 + o, C.O2).p(17, 9 + o, C.O2); t.p(3, 12 + o, C.G5).r(4, 13 + o, 2, 1, C.G5).r(6, 14 + o, 2, 1, C.O2); }
    if (L.brinco) { t.p(3, 12 + o, L.brinco).p(16, 12 + o, L.brinco); }
  }
  function cabecaCostas(t, L, o) {
    var s = L.pele, S = escuro(s, 0.2);
    t.f(CAB, s, o); t.f([[13, 5, 14], [14, 6, 13]], S, o); t.r(3, 9 + o, 1, 3, s).r(16, 9 + o, 1, 3, S);
    cabeloCostas(t, L, o);
    if (L.fone) { t.f([[1, 6, 13], [2, 5, 6], [2, 13, 14], [3, 4, 4], [3, 15, 15]], C.G5, o); t.r(2, 8 + o, 2, 4, C.G5).r(16, 8 + o, 2, 4, C.G5); }
  }
  function cabecaLado(t, L, o, olhos) {
    var s = L.pele, S = escuro(s, 0.2);
    t.f(CAB, s, o); t.f([[14, 6, 12]], S, o); t.p(16, 11 + o, s);
    if (olhos === 'fechados') t.r(12, 11 + o, 2, 1, OLHO); else { t.r(12, 9 + o, 2, 3, OLHO); t.p(13, 9 + o, '#ffffff'); }
    t.r(14, 12 + o, 1, 1, mistura(s, '#e2604f', 0.36)); t.r(13, 13 + o, 2, 1, mistura(s, '#6d2420', 0.6));
    if (L.barba) t.f([[12, 9, 11], [13, 8, 12], [14, 7, 12]], L.barba, o);
    cabeloLado(t, L, o);
    t.r(8, 10 + o, 2, 2, S);
    if (L.oculos) { t.r(11, 8 + o, 4, 1, L.oculos).r(11, 12 + o, 4, 1, L.oculos).r(11, 9 + o, 1, 3, L.oculos).r(14, 9 + o, 1, 3, L.oculos).r(8, 9 + o, 3, 1, L.oculos); }
    if (L.fone) { t.f([[1, 7, 11], [2, 6, 7], [2, 11, 12]], C.G5, o); t.r(8, 3 + o, 2, 6, C.G5).r(7, 9 + o, 4, 4, C.G5).r(8, 10 + o, 2, 2, C.O2).r(10, 13 + o, 3, 1, C.G5).r(13, 14 + o, 2, 1, C.O2); }
  }

  function troncoFrente(t, L, y) {
    var a = L.roupa, A = escuro(a, 0.22), b = L.roupa2 || '#ffffff';
    t.r(6, y, 8, 6, a).r(13, y, 1, 6, A).r(6, y + 5, 8, 1, A);
    t.r(8, y, 4, 1, escuro(L.pele, 0.2));
    switch (L.traje) {
      case 'blazer': t.r(8, y, 4, 5, b).r(8, y, 4, 1, escuro(L.pele, 0.2)).r(9, y + 1, 2, 4, C.O2).p(7, y + 1, A).p(12, y + 1, A); break;
      case 'jaleco': t.r(8, y, 4, 6, b).r(8, y, 4, 1, escuro(L.pele, 0.2)).r(7, y, 1, 6, C.G2).r(12, y, 1, 6, C.G2).p(6, y + 3, C.O2).p(13, y + 3, C.A3); break;
      case 'colete': t.r(6, y, 2, 6, b).r(12, y, 2, 6, b).r(9, y + 1, 2, 5, claro(a, 0.55)).p(6, y + 3, escuro(b)).p(13, y + 3, escuro(b)); break;
      case 'listra': t.r(6, y + 2, 8, 1, b).r(6, y + 4, 8, 1, b); break;
      case 'bolsos': t.r(7, y + 3, 2, 2, A).r(11, y + 3, 2, 2, A).r(9, y, 2, 2, b); break;
      case 'colar': t.p(8, y + 1, b).p(11, y + 1, b).r(9, y + 2, 2, 1, b); break;
      default: t.p(8, y + 1, A).p(11, y + 1, A);
    }
  }
  function pernas(t, L, le, ld) {
    var c = L.calca, D = escuro(c, 0.28);
    t.r(7, 20, 3, 5 - le, c).r(7, 25 - le, 3, 2, L.sapato);
    t.r(10, 20, 3, 5 - ld, c).r(10, 21, 1, 4 - ld, D).r(10, 25 - ld, 3, 2, L.sapato);
  }
  function frente(t, L, pose, f, olhos) {
    var anda = pose === 'andar' || pose === 'levar';
    var sentado = pose === 'sentado' || pose === 'digitar' || pose === 'lersentado';
    var o = anda && f % 2 === 1 ? -1 : ((pose === 'parado' || pose === 'sentado') && f === 1 ? 1 : 0);
    var m = L.roupa, M = escuro(m, 0.22), s = L.pele;
    if (L.manga) { m = L.manga; M = escuro(m, 0.22); }
    if (sentado) t.r(7, 20, 6, 3, L.calca).r(10, 21, 1, 2, escuro(L.calca, 0.28)).r(7, 23, 3, 2, L.sapato).r(10, 23, 3, 2, L.sapato);
    else pernas(t, L, anda && f === 2 ? 2 : 0, anda && f === 0 ? 2 : 0);
    if (pose === 'comemorar') t.r(3, 10 + (f ? 1 : 0), 2, 6, m).r(15, 10 + (f ? 1 : 0), 2, 6, M).r(3, 8 + (f ? 1 : 0), 2, 2, s).r(15, 8 + (f ? 1 : 0), 2, 2, s);
    troncoFrente(t, L, 15 + o);
    if (pose === 'parado' || pose === 'andar' || pose === 'sentado') {
      var e = pose === 'andar' ? (f === 0 ? 1 : f === 2 ? -1 : 0) : 0;
      t.r(4, 15 + o, 2, 4 + e, m).r(4, 19 + o + e, 2, 2, s).r(14, 15 + o, 2, 4 - e, M).r(14, 19 + o - e, 2, 2, s);
    } else if (pose === 'digitar') {
      t.r(4, 16, 2, 4, m).r(14, 16, 2, 4, M).r(6, 18, 2, 2, m).r(12, 18, 2, 2, M);
      t.r(8, 18 + (f ? 1 : 0), 2, 2, s).r(10, 18 + (f ? 0 : 1), 2, 2, s);
    } else if (pose === 'levar') {
      t.r(4, 15 + o, 2, 4, m).r(14, 15 + o, 2, 4, M).r(5, 18 + o, 2, 2, s).r(13, 18 + o, 2, 2, s);
    } else if (pose === 'ler' || pose === 'lersentado') {
      t.r(4, 16, 2, 4, m).r(14, 16, 2, 4, M);
      t.r(6, 16, 8, 6, C.C0).r(6, 21, 8, 1, C.C3).r(7, 17, 5 + (f ? 1 : 0), 1, C.T1).r(7, 19, 6 - (f ? 2 : 0), 1, C.G2);
      t.r(5, 19, 2, 2, s).r(13, 19, 2, 2, s);
    } else if (pose === 'alcancar') {
      t.r(4, 16, 2, 4, m).r(4, 20, 2, 1, s).r(15, 11 - f, 2, 6, M).r(15, 9 - f, 2, 2, s);
    }
    cabecaFrente(t, L, o, olhos);
  }
  function costas(t, L, pose, f) {
    var anda = pose === 'andar' || pose === 'levar';
    var sentado = pose === 'sentado' || pose === 'digitar' || pose === 'lersentado';
    var o = anda && f % 2 === 1 ? -1 : ((pose === 'parado' || pose === 'sentado') && f === 1 ? 1 : 0);
    var m = L.manga || L.roupa, M = escuro(m, 0.22), s = L.pele, a = L.roupa, A = escuro(a, 0.22);
    if (sentado) t.r(7, 20, 6, 4, L.calca); else pernas(t, L, anda && f === 2 ? 2 : 0, anda && f === 0 ? 2 : 0);
    t.r(6, 15 + o, 8, 6, a).r(13, 15 + o, 1, 6, A).r(6, 20 + o, 8, 1, A);
    if (L.traje === 'jaleco') t.r(9, 17 + o, 2, 1, C.G2).r(9, 20 + o, 1, 1, C.G2);
    if (L.traje === 'colete') t.r(6, 15 + o, 1, 6, L.roupa2).r(13, 15 + o, 1, 6, L.roupa2);
    if (L.traje === 'listra') t.r(6, 17 + o, 8, 1, L.roupa2).r(6, 19 + o, 8, 1, L.roupa2);
    if (pose === 'digitar') {
      t.r(4, 15, 2, 3 + (f ? 1 : 0), m).r(14, 15, 2, 4 - (f ? 1 : 0), M);
    } else if (pose === 'alcancar') {
      t.r(4, 15, 2, 4, m).r(4, 19, 2, 2, s).r(14, 10 - f, 2, 7, M).r(14, 8 - f, 2, 2, s);
    } else if (pose === 'ler' || pose === 'levar' || pose === 'lersentado') {
      t.r(4, 15 + o, 2, 4, m).r(14, 15 + o, 2, 4, M);
    } else {
      var e = pose === 'andar' ? (f === 0 ? 1 : f === 2 ? -1 : 0) : 0;
      t.r(4, 15 + o, 2, 4 + e, m).r(4, 19 + o + e, 2, 2, s).r(14, 15 + o, 2, 4 - e, M).r(14, 19 + o - e, 2, 2, s);
    }
    cabecaCostas(t, L, o);
    if (pose === 'alcancar') t.r(14, 10 - f, 2, 5, M).r(14, 8 - f, 2, 2, s);
  }
  function lado(t, L, pose, f, olhos) {
    var anda = pose === 'andar' || pose === 'levar';
    var sentado = pose === 'sentado' || pose === 'digitar' || pose === 'lersentado';
    var o = anda && f % 2 === 1 ? -1 : ((pose === 'parado' || pose === 'sentado') && f === 1 ? 1 : 0);
    var m = L.manga || L.roupa, M = escuro(m, 0.22), s = L.pele, c = L.calca, D = escuro(c, 0.28), a = L.roupa, A = escuro(a, 0.22);
    if (sentado) t.r(8, 20, 6, 3, c).r(12, 23, 2, 2, c).r(12, 25, 4, 1, L.sapato);
    else if (anda && f === 0) t.r(7, 20, 3, 3, D).r(5, 22, 3, 2, D).r(4, 24, 3, 2, escuro(L.sapato)).r(10, 20, 3, 3, c).r(11, 22, 3, 3, c).r(11, 25, 4, 2, L.sapato);
    else if (anda && f === 2) t.r(10, 20, 3, 3, D).r(11, 22, 3, 3, D).r(11, 25, 4, 2, escuro(L.sapato)).r(7, 20, 3, 3, c).r(5, 22, 3, 2, c).r(4, 24, 3, 2, L.sapato);
    else t.r(8, 20, 4, 5, c).r(8, 20, 1, 5, D).r(8, 25, 5, 2, L.sapato);
    t.r(7, 15 + o, 6, 6, a).r(7, 15 + o, 1, 6, A).r(7, 20 + o, 6, 1, A);
    if (L.traje === 'jaleco') t.r(11, 15 + o, 2, 6, L.roupa2).r(10, 15 + o, 1, 6, C.G2);
    if (L.traje === 'blazer') t.r(12, 15 + o, 1, 5, L.roupa2);
    if (L.traje === 'listra') t.r(7, 17 + o, 6, 1, L.roupa2).r(7, 19 + o, 6, 1, L.roupa2);
    if (L.traje === 'colete') t.r(8, 15 + o, 1, 6, L.roupa2);
    if (pose === 'andar' && f === 0) t.r(6, 16 + o, 3, 3, M).r(5, 18 + o, 2, 2, s);
    else if (pose === 'andar' && f === 2) t.r(10, 16 + o, 3, 3, M).r(12, 18 + o, 2, 2, s);
    else if (pose === 'levar' || pose === 'digitar' || pose === 'ler' || pose === 'lersentado') t.r(9, 16 + o, 4, 3, M).r(13, 17 + o + (pose === 'digitar' && f ? 1 : 0), 2, 2, s);
    else if (pose === 'alcancar') t.r(11, 12 - f, 3, 5, M).r(13, 10 - f, 2, 3, s);
    else if (pose === 'comemorar') t.r(10, 10 + f, 2, 6, M).r(10, 8 + f, 2, 2, s);
    else t.r(9, 16 + o, 2, 3, M).r(9, 19 + o, 2, 2, s);
    if (pose === 'ler' || pose === 'lersentado') t.r(15, 14, 2, 7, C.C0).r(15, 20, 2, 1, C.C3);
    cabecaLado(t, L, o, olhos);
  }

  var cacheB = {};
  function boneco(L, dir, pose, f, olhos) {
    olhos = olhos || 'abertos';
    var k = L.id + '|' + dir + '|' + pose + '|' + f + '|' + olhos;
    if (cacheB[k]) return cacheB[k];
    var c;
    if (dir === 'esq') c = espelho(boneco(L, 'dir', pose, f, olhos));
    else {
      c = cv(22, 32);
      var t = pincel(c, 1, 2);
      if (dir === 'baixo') frente(t, L, pose, f, olhos);
      else if (dir === 'cima') costas(t, L, pose, f);
      else lado(t, L, pose, f, olhos);
      contorno(c, K);
    }
    cacheB[k] = c;
    return c;
  }
  /* só a cabeça, para quem está deitado na rede e para os crachás */
  function rosto(L, olhos) {
    var k = 'rosto|' + L.id + '|' + olhos;
    if (cacheB[k]) return cacheB[k];
    var c = cv(22, 20), t = pincel(c, 1, 2);
    cabecaFrente(t, L, 0, olhos || 'abertos');
    contorno(c, K);
    return (cacheB[k] = c);
  }

  /* ---------------- o time ---------------- */
  var LOOK = {
    corretor: { id: 'corretor', pele: '#e3a678', cabelo: '#3a2419', estilo: 'curto', traje: 'blazer', roupa: '#1f6a65', roupa2: '#ffffff', calca: '#26343f', sapato: '#3b2418', fone: true },
    cientista: { id: 'cientista', pele: '#c98a5c', cabelo: '#24191b', estilo: 'coque', traje: 'jaleco', roupa: '#f4f7f7', roupa2: '#5aa9c9', calca: '#3f5168', sapato: '#2a2230', oculos: '#e8b04a' },
    oportunidades: { id: 'oportunidades', pele: '#f0c39a', cabelo: '#8a4a22', estilo: 'bone', bone: '#f38121', traje: 'colete', roupa: '#7c8f4c', roupa2: '#5b6d35', manga: '#f6efe0', calca: '#8a6b45', sapato: '#4a3220', barba: '#8a4a22' },
    prospeccao: { id: 'prospeccao', pele: '#f3c7a5', cabelo: '#b5482a', estilo: 'rabo', traje: 'listra', roupa: '#ffe2a6', roupa2: '#e8734f', calca: '#33507a', sapato: '#ffffff', brinco: '#f2b93b' },
    funil: { id: 'funil', pele: '#7d4a2d', cabelo: '#1d1413', estilo: 'black', traje: 'bolsos', roupa: '#d64533', roupa2: '#ffd27a', calca: '#2b3346', sapato: '#f2f2f2' },
    avaliadora: { id: 'avaliadora', pele: '#e8b48c', cabelo: '#b9c3cc', estilo: 'chanel', traje: 'colar', roupa: '#6b4a8c', roupa2: '#f2d98a', calca: '#352a4a', sapato: '#221a2d', oculos: '#7a2f2a' }
  };
  var PELES = ['#f3c7a5', '#e3a678', '#c98a5c', '#a56a42', '#7d4a2d'];
  var CABELOS = ['#24191b', '#4b2e1e', '#8a4a22', '#d8a24a', '#6d6f78'];
  var ROUPAS = ['#4c8fc4', '#c65b7c', '#e0b23f', '#5fa463', '#8a6bc0', '#e07a4a', '#f1ede0'];
  var nVis = 0;
  function visitante() {
    nVis++;
    function s(l, q) { return l[(nVis * q + Math.floor(nVis / 3)) % l.length]; }
    return {
      id: 'vis' + (nVis % 24), pele: s(PELES, 2), cabelo: s(CABELOS, 3), estilo: s(['curto', 'cacho', 'rabo', 'chanel', 'careca', 'coque'], 1),
      traje: s(['', 'listra', 'bolsos', 'colar'], 1), roupa: s(ROUPAS, 2), roupa2: '#ffffff', calca: s(['#34506b', '#6b5a45', '#2e3440', '#7a4650'], 1), sapato: s(['#3b2a20', '#f1f1f1'], 1)
    };
  }

  /* ---------------- o vira-lata caramelo ---------------- */
  var cacheC = {};
  function cachorro(pose, f, viraEsq) {
    var k = pose + f + (viraEsq ? 'e' : 'd');
    if (cacheC[k]) return cacheC[k];
    var c = movel(22, 15, function (t) {
      var a = '#d79a55', A = '#a86e33', b = '#f6dfb8';
      if (pose === 'dormir') {
        t.rr(1, 5 - (f ? 1 : 0), 14, 9 + (f ? 1 : 0), a, 3).r(3, 12, 10, 2, A).r(0, 10, 4, 3, A);
        t.rr(11, 7, 10, 7, '#e3ac69', 1).r(17, 10, 4, 4, b).r(20, 10, 1, 2, K).r(14, 10, 3, 1, K).r(11, 6, 3, 5, A).r(11, 13, 6, 1, C.T2);
        return;
      }
      var s = pose === 'andar' ? f : 0;
      if (pose === 'sentar') { t.rr(4, 5, 10, 9, a, 2).r(9, 9, 4, 5, b).r(5, 12, 9, 2, A).r(1 + (f ? 1 : 0), 6, 4, 2, A); }
      else {
        t.rr(3, 5, 13, 6, a, 1).r(5, 10, 9, 1, b);
        t.r(4 + (s ? 1 : 0), 11, 2, 3, A).r(7 - (s ? 1 : 0), 11, 2, 3, a).r(11 + (s ? 1 : 0), 11, 2, 3, A).r(14 - (s ? 1 : 0), 11, 2, 3, a);
        t.r(1, 3 + (f ? 1 : 0), 2, 4, a);
      }
      t.rr(12, 1, 8, 7, a, 1).r(17, 4, 4, 3, b).r(20, 4, 1, 1, K).r(16, 3, 1, 2, K).r(12, 1, 2, 5, A).r(12, 7, 5, 1, C.T2);
    });
    if (viraEsq) c = espelho(c);
    return (cacheC[k] = c);
  }

  return {
    K: K, C: C, cv: cv, pincel: pincel, contorno: contorno, movel: movel, espelho: espelho, realce: realce,
    mistura: mistura, escuro: escuro, claro: claro, escrever: escrever,
    boneco: boneco, rosto: rosto, LOOK: LOOK, visitante: visitante, cachorro: cachorro
  };
})();
