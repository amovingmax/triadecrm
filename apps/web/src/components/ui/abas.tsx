'use client';

import { useEffect, useRef } from 'react';

import { cn } from '@/lib/utils';

/**
 * As duas barras de aba do CRM. Duas, e não mais.
 *
 * ---------------------------------------------------------------------------
 * POR QUE ESTE ARQUIVO SAIU DA ADMIN E VIROU COMPARTILHADO
 * ---------------------------------------------------------------------------
 * Até 09/09/2026 o mesmo controle — "escolha qual recorte você está vendo" —
 * tinha CINCO desenhos diferentes, um por módulo: segmentado sobre `muted` com
 * raio `lg` na Admin, pílula com contorno e raio total nas Conversas,
 * segmentado com raio `xl` nos Funis, sublinhado com borda embaixo nas Conversas, e
 * segmentado com contorno mais gradiente na Agenda. Três raios, dois
 * preenchimentos e um sublinhado para a mesma pergunta.
 *
 * O custo não é estético. Quem aprende que "a faixa cinza em cima troca a
 * seção" na Admin não reconhece o sublinhado das Conversas como a mesma coisa, e
 * procura a faixa cinza. E o desenho mais forte que existia — o gradiente da
 * Agenda, que é o da AÇÃO PRINCIPAL do produto — estava marcando a escolha
 * menos importante da tela.
 *
 * ---------------------------------------------------------------------------
 * QUAL USAR
 * ---------------------------------------------------------------------------
 * `SeletorDeAba`  poucos destinos que NÃO se parecem (Pessoas · Catálogos ·
 *                 LGPD; Dia · Semana · Rota; Fila · Fontes). Segmentado, com a
 *                 aba ativa em relevo sobre o fundo.
 *
 * `ChipsDeSecao`  muitos destinos PARECIDOS (as seis listas de catálogo, os
 *                 funis). Pílulas com a contagem ao lado do nome — é a
 *                 contagem que diferencia "Feriados" de "Modelos" antes do
 *                 clique.
 *
 * Nenhum dos dois usa cor: quem está ativo se diz por contraste de superfície e
 * peso, porque a única cromia do produto é a escala térmica, e escolher aba não
 * tem temperatura.
 *
 * Ambos são `<button>` de verdade dentro de um `role="tablist"`: navegam por
 * teclado, anunciam o estado e cumprem 44px de alvo no celular.
 */

export function SeletorDeAba<T extends string>({
  itens,
  ativo,
  aoTrocar,
  rotulo,
  rolavel = false,
}: {
  itens: readonly {
    id: T;
    rotulo: string;
    /**
     * O nome no celular, quando o inteiro não cabe na terça parte de 390px ao lado da
     * contagem ("Próximos dias 4" quebrava em duas linhas). Do `md` para cima vale o
     * `rotulo`.
     */
    rotuloCurto?: string;
    contagem?: number | null;
    sufixo?: string;
  }[];
  ativo: T;
  aoTrocar: (id: T) => void;
  rotulo: string;
  /**
   * Para quando os rótulos não cabem: a faixa rola de lado em vez de empilhar.
   * É o caso dos funis, cujos nomes vêm do banco e passam de 390px — empilhar
   * empurraria o quadro para baixo da dobra no celular.
   */
  rolavel?: boolean;
}) {
  // A ABA ESCOLHIDA FICA À VISTA (16/11/2026). A faixa rola de lado quando os nomes
  // não cabem, e no celular de 375px Ajustes mostrava "Pessoas … WhatsA" com a aba
  // ativa (Ligações, Catálogos, LGPD) escondida à direita: a pessoa não via onde
  // estava. Ao montar e a cada troca, a faixa rola só o necessário para mostrar a
  // aba ativa. Não é `scrollIntoView`, que também rolaria a PÁGINA na vertical
  // quando a faixa está fora da dobra.
  // As contagens chegam depois e alargam as abas: elas também contam como mudança (30/12/2026).
  const faixa = useRef<HTMLDivElement>(null);
  const larguras = itens.map((i) => `${i.id}${i.contagem ?? ''}`).join('|');
  useEffect(() => {
    const trilho = faixa.current;
    const aba = trilho?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!trilho || !aba || trilho.scrollWidth <= trilho.clientWidth) return;
    const t = trilho.getBoundingClientRect();
    const a = aba.getBoundingClientRect();
    const folga = 8;
    if (a.left < t.left) trilho.scrollLeft -= t.left - a.left + folga;
    else if (a.right > t.right) trilho.scrollLeft += a.right - t.right + folga;
  }, [ativo, larguras]);

  return (
    <div
      ref={faixa}
      role="tablist"
      aria-label={rotulo}
      className={cn(
        'flex gap-1 rounded-full bg-card p-1 sombra-base md:w-fit',
        // A faixa que divide a largura também rola quando os nomes não cabem: sem
        // isso eles empurravam a PÁGINA inteira para o lado (a Admin estourava
        // 110px num celular de 320, 20/10/2026). Quando cabem, nada muda.
        rolavel ? '-mx-1 overflow-x-auto md:mx-0' : 'w-full overflow-x-auto',
      )}
    >
      {itens.map((item) => {
        const selecionado = item.id === ativo;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={selecionado}
            onClick={() => aoTrocar(item.id)}
            className={cn(
              'toque h-11 rounded-full text-sm font-medium whitespace-nowrap transition-colors md:h-8',
              // Aba que divide a largura por igual já centraliza o nome: no celular o
              // respiro lateral só roubava a largura de que o nome e a contagem
              // precisam para caber numa linha.
              rolavel ? 'shrink-0 px-4' : 'flex-1 px-2 md:flex-none md:px-4',
              'focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
              // A ABA ATIVA É MENTA (29/09/2026). Rafael: "quero mais presença
              // do verde no CRM em geral". A aba ativa é o lugar certo para isso:
              // aparece em quase toda tela, é UMA por grupo, e diz "você está
              // aqui" — que é exatamente o papel de um acento. Era um branco
              // sobre cinza a 1,1:1, que se via pelo sombreado e mais nada.
              // Tinta sobre menta: 14,6:1.
              selecionado
                ? 'bg-menta text-menta-tinta'
                : 'text-muted-foreground hover:bg-muted hover:text-foreground',
            )}
          >
            {item.rotuloCurto ? (
              <>
                <span className="md:hidden">{item.rotuloCurto}</span>
                <span className="hidden md:inline">{item.rotulo}</span>
              </>
            ) : (
              item.rotulo
            )}
            {/* Anotação em voz baixa ao lado do nome — hoje só o "(v1)" dos funis
                que ainda não têm quadro. Fica esmaecida porque não é o nome. */}
            {item.sufixo ? (
              <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                {item.sufixo}
              </span>
            ) : null}
            {/* A contagem entra DENTRO da aba, e não como badge solto ao lado:
                "Aprovar 3" é uma coisa só que se lê de uma vez. Some quando é
                zero — um zero permanente vira ruído que ninguém enxerga mais. */}
            {item.contagem ? (
              <span
                className={cn(
                  'numerico ml-1.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[11px] md:text-[10px]',
                  selecionado ? 'bg-foreground text-background' : 'bg-muted text-muted-foreground',
                )}
              >
                {item.contagem}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

export function ChipsDeSecao<T extends string>({
  itens,
  ativo,
  aoTrocar,
  rotulo,
}: {
  itens: readonly { id: T; rotulo: string; contagem?: number }[];
  ativo: T;
  aoTrocar: (id: T) => void;
  rotulo: string;
}) {
  return (
    <div role="tablist" aria-label={rotulo} className="flex flex-wrap gap-2">
      {itens.map((item) => {
        const selecionado = item.id === ativo;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={selecionado}
            onClick={() => aoTrocar(item.id)}
            className={cn(
              'toque flex h-11 items-center gap-1.5 rounded-full border px-3.5 text-sm transition-colors md:h-8',
              'focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
              selecionado
                ? 'border-transparent bg-foreground text-background'
                : 'border-hairline text-muted-foreground hover:text-foreground',
            )}
          >
            {item.rotulo}
            {item.contagem === undefined ? null : (
              <span className={cn('numerico text-xs', !selecionado && 'text-muted-foreground')}>
                {item.contagem}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
