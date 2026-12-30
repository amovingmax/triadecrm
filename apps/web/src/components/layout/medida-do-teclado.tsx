'use client';

import { useEffect } from 'react';

import { areaComTeclado } from './teclado-regra';

/**
 * AS FOLHAS E AS JANELAS SOBEM COM O TECLADO (30/12/2026).
 *
 * No iPhone o teclado não encolhe a página: cobre. Uma folha presa embaixo ficava com o
 * Salvar atrás dele, e às vezes o próprio campo. Aqui a altura do teclado vira três medidas
 * no `<html>` (`--teclado`, `--acima-do-teclado`, `--topo-do-teclado`) e o `globals.css` põe
 * toda folha e toda janela na área que sobrou, com o campo à vista. Com o teclado fechado as
 * medidas não existem e nada muda.
 *
 * As telas de tela cheia (a conversa e o Assistente) têm o controle próprio, em
 * `conversas/area-visivel.ts`.
 */
export function MedidaDoTeclado() {
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const html = document.documentElement;

    // Quem está preso nas bordas tem a altura desta sonda, e não a de `innerHeight`, que no
    // iPhone acompanha o teclado.
    const sonda = document.createElement('div');
    sonda.setAttribute('aria-hidden', 'true');
    sonda.style.cssText =
      'position:fixed;top:0;bottom:0;left:0;width:0;visibility:hidden;pointer-events:none';
    document.body.append(sonda);

    let ultima = '';
    let depois = 0;
    const medir = () => {
      const area = areaComTeclado({
        tela: sonda.offsetHeight,
        altura: vv.height,
        topo: vv.offsetTop,
        escala: vv.scale,
      });
      const agora = area === null ? '' : `${area.cobre} ${area.acima} ${area.topo}`;
      if (agora === ultima) return;
      ultima = agora;
      if (area === null) {
        delete html.dataset.teclado;
        for (const medida of MEDIDAS) html.style.removeProperty(medida);
        return;
      }
      html.dataset.teclado = '';
      html.style.setProperty('--teclado', `${area.cobre}px`);
      html.style.setProperty('--acima-do-teclado', `${area.acima}px`);
      html.style.setProperty('--topo-do-teclado', `${area.topo}px`);
      // Agora e no fim da subida (`globals.css`), quando a folha já tem a altura nova.
      mostrarOCampo();
      window.clearTimeout(depois);
      depois = window.setTimeout(mostrarOCampo, SUBIDA_MS);
    };

    // Trocar de campo com o teclado aberto não muda a medida, mas o campo novo pode estar
    // abaixo da dobra da folha.
    const aoFocar = () => {
      if (html.dataset.teclado !== undefined) requestAnimationFrame(mostrarOCampo);
    };

    medir();
    vv.addEventListener('resize', medir);
    vv.addEventListener('scroll', medir);
    document.addEventListener('focusin', aoFocar);
    return () => {
      vv.removeEventListener('resize', medir);
      vv.removeEventListener('scroll', medir);
      document.removeEventListener('focusin', aoFocar);
      window.clearTimeout(depois);
      sonda.remove();
      delete html.dataset.teclado;
      for (const medida of MEDIDAS) html.style.removeProperty(medida);
    };
  }, []);

  return null;
}

const MEDIDAS = ['--teclado', '--acima-do-teclado', '--topo-do-teclado'];

/** Um pouco mais que a transição das folhas em `globals.css`. */
const SUBIDA_MS = 320;

const FOLHA = '[data-slot="sheet-content"], [data-slot="dialog-content"], [data-painel-do-topo]';

/** Rola a folha, e só ela, até o campo com foco aparecer inteiro. */
function mostrarOCampo(): void {
  const campo = document.activeElement;
  if (!(campo instanceof HTMLElement) || !campo.matches('input, textarea, select')) return;
  const folha = campo.closest<HTMLElement>(FOLHA);
  if (!folha) return;
  for (let caixa = campo.parentElement; caixa; caixa = caixa.parentElement) {
    if (caixa.scrollHeight > caixa.clientHeight + 1 && rola(caixa)) {
      const c = campo.getBoundingClientRect();
      const v = caixa.getBoundingClientRect();
      if (c.bottom > v.bottom - FOLGA) caixa.scrollTop += c.bottom - v.bottom + FOLGA;
      else if (c.top < v.top + FOLGA) caixa.scrollTop -= v.top + FOLGA - c.top;
    }
    if (caixa === folha) return;
  }
}

/** Espaço entre o campo e a borda da folha: cabe a linha de ajuda que fica embaixo dele. */
const FOLGA = 28;

function rola(el: HTMLElement): boolean {
  const y = getComputedStyle(el).overflowY;
  return y === 'auto' || y === 'scroll';
}
