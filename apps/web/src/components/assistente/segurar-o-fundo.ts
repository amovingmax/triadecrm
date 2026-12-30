'use client';

import { useEffect, useRef, type RefObject } from 'react';

/**
 * O QUE ESTAVA LOGO ACIMA DO CAMPO CONTINUA LÁ (30/12/2026).
 *
 * No celular o teclado encolhe a conversa pela metade, e a última resposta do Assistente —
 * justamente a que a pessoa ia responder — sumia atrás dele. Agora, quando a caixa muda de
 * altura (o teclado, o campo que cresce com o texto), o que muda é o topo: a linha que
 * encostava no fundo fica no fundo, como no WhatsApp. Vale também para quem estava lendo no
 * meio, e fechar o teclado devolve a tela ao que era.
 *
 * O começo, sem nenhum pedido, fica onde está: lá se lê de cima.
 */
export function useSegurarOFundo(caixa: RefObject<HTMLDivElement | null>): () => void {
  /** Até onde do conteúdo se via, medido com `altura`. */
  const fundo = useRef(0);
  const altura = useRef(0);
  const noFim = useRef(false);

  const aoRolar = () => {
    const c = caixa.current;
    // No meio da subida do teclado o navegador também rola; essa posição não é da pessoa.
    if (!c || c.clientHeight !== altura.current) return;
    fundo.current = c.scrollTop + c.clientHeight;
    noFim.current = c.scrollHeight - fundo.current < 8;
  };

  useEffect(() => {
    const c = caixa.current;
    if (!c || typeof ResizeObserver === 'undefined') return;
    const observador = new ResizeObserver(() => {
      const h = c.clientHeight;
      if (h === 0 || h === altura.current) return;
      if (altura.current > 0 && c.querySelector('[data-pedido]')) {
        // Quem estava no fim continua no fim, mesmo que o fim tenha mudado de tamanho.
        c.scrollTop = noFim.current ? c.scrollHeight : fundo.current - h;
        mostrarOCampoDoCartao(c);
      }
      altura.current = h;
      fundo.current = c.scrollTop + h;
      noFim.current = c.scrollHeight - fundo.current < 8;
    });
    observador.observe(c);
    return () => observador.disconnect();
  }, [caixa]);

  return aoRolar;
}

/** Editando o texto de um cartão, o campo e os botões dele ficam à vista. */
function mostrarOCampoDoCartao(caixa: HTMLElement): void {
  const campo = document.activeElement;
  if (!(campo instanceof HTMLTextAreaElement) || !caixa.contains(campo)) return;
  const v = caixa.getBoundingClientRect();
  const fim = (campo.closest('section') ?? campo).getBoundingClientRect().bottom;
  const comeco = campo.getBoundingClientRect().top;
  const descer = fim - v.bottom + 12;
  // Sem esconder o começo do campo para mostrar os botões.
  if (descer > 0) caixa.scrollTop += Math.min(descer, Math.max(0, comeco - v.top - 12));
  else if (comeco < v.top + 12) caixa.scrollTop -= v.top + 12 - comeco;
}
