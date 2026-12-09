import { VigiaDeLeads } from '@/components/anuncios/leads/vigia-de-leads';
import { AvisosDesteComputador } from '@/components/avisos/avisos-deste-computador';
import { PilhaDeAvisos } from '@/components/avisos/pilha-de-avisos';
import { AdiantarDados } from '@/components/consultas/adiantar-dados';
import { ProvedorDeAvisos } from '@/components/avisos/provedor-avisos';
import { recebeAvisos } from '@/components/avisos/regra';
import { VigiaDeEspera } from '@/components/avisos/vigia-de-espera';
import { BottomNav } from '@/components/layout/bottom-nav';
import { Header } from '@/components/layout/header';
import { RetornoDoToque } from '@/components/layout/retorno-do-toque';
import { Sidebar } from '@/components/layout/sidebar';
import { AcompanhanteDeAvisos } from '@/components/ligacao/aviso-no-recibo';
import { podeLigar } from '@/components/ligacao/chamada-contexto';
import { ProvedorDoSoftphone } from '@/components/ligacao/voz-provedor';
import { ProvedorDaLigacaoWhatsapp } from '@/components/ligacao-whatsapp/provedor';
import { TransicaoPagina } from '@/components/movimento';
import { VigiaDeDecisoes } from '@/components/decisoes/vigia-de-decisoes';
import { VigiaDeVisitas } from '@/components/visitas/vigia-de-visitas';
import { JanelaComoTerminou } from '@/components/conversas/como-terminou';
import { type Sessao } from '@/lib/auth/session';
import { EMPRESA } from '@/lib/empresa';
import { type ContagemDasFilas } from '@/lib/filas-do-menu';
import { telasParaAdiantar } from '@/lib/navegacao';
import { cn } from '@/lib/utils';

/**
 * Casca da área autenticada, responsiva e mobile-first (PRD §8):
 * desktop = lateral estreita mais cabeçalho de 56px; celular = cabeçalho mais barra
 * inferior com os 4 módulos do dia e o menu "Mais". A barra inferior tem 64px, e não os
 * 56px do cabeçalho, de propósito: é o mínimo para empilhar ícone e rótulo dentro de um
 * alvo de toque de 44px (docs/design/sistema-visual.md, "Alvos de toque").
 *
 * A troca de rota entra por `TransicaoPagina` (opacidade mais 2px): confirma que a
 * navegação aconteceu quando uma lista dá lugar a outra lista parecida. Até a tela nova
 * entrar, o link tocado esmaece (`RetornoDoToque`); as telas do menu já vêm adiantadas
 * — a página e o código pelo `nav-link.tsx`, os dados por `AdiantarDados` — e entram
 * antes de o esmaecer começar.
 *
 * O espaço acima do conteúdo é o maior da pilha de propósito: é a única fronteira
 * entre dois níveis (casca e página). Com os 20px antigos ele empatava com os 16px
 * que separam irmãos dentro da própria página, e o bloco "Parceiros / 100 parceiros
 * na base" lia como uma segunda faixa do cabeçalho. Três degraus: 24px no celular e
 * 32px no desktop na fronteira, 16px entre irmãos, 8px dentro de um grupo.
 *
 * `ProvedorDeAvisos` envolve a casca inteira porque o aviso de resposta vale em
 * qualquer tela: é ele que mantém vivo o número ao lado de Conversas e que avisa
 * quem está no funil de que alguém respondeu (`components/avisos`). Os cartões
 * "Nova mensagem" saem por `PilhaDeAvisos`, no canto de cima.
 *
 * `VigiaDeLeads` (11/11/2026, só na Imova) é o mesmo para os leads dos portais:
 * o cartão "Novo lead do portal", o som e a notificação do sistema, e o número
 * ao lado de Anúncios (`components/anuncios/leads/vigia-de-leads.tsx`).
 *
 * `AvisosDesteComputador` (11/11/2026, só na Imova) conta ao banco se este
 * navegador avisa, para a gestão ver quem recebe, e mostra no alto do conteúdo a
 * faixa "Ligar avisos" (`components/avisos/avisos-deste-computador.tsx`).
 *
 * `VigiaDeEspera` (11/11/2026, só na Imova) é a espera em degraus: o cliente sem
 * resposta há 15 min de expediente avisa quem atende, e há 1 h, a gestão, com o
 * cartão, o som e a notificação do sistema, pela mesma regra do aviso no celular
 * (`components/avisos/vigia-de-espera.tsx`). Fica dentro de `ProvedorDeAvisos`
 * porque abre a conversa pelo mesmo caminho do clique no aviso de mensagem.
 *
 * `ProvedorDoSoftphone` também envolve tudo, pelo mesmo motivo: a ligação feita pelo
 * navegador tem de sobreviver à troca de tela, e o painel dela fica no canto de baixo
 * (`components/ligacao/voz-provedor.tsx`). Com a telefonia desligada ele não desenha nada.
 * Quem recebe o telefone é quem liga (`podeLigar`, espelho de `app.can_write()`, que
 * `voz_pode_ligar` confere). De 10/10 a 20/10/2026 a chave foi `podeCriarParceiro`,
 * que desde o pivô é só da gestão: o SDR, que é quem liga, ficava sem o telefone.
 */
export function AppShell({
  sessao,
  filas,
  children,
}: {
  sessao: Sessao;
  /** Quanto trabalho está parado em cada fila que o menu conta (`lib/filas-do-menu.ts`). */
  filas: ContagemDasFilas;
  children: React.ReactNode;
}) {
  return (
    <ProvedorDeAvisos usuarioId={sessao.id} papel={sessao.papel}>
      <VigiaDeLeads
        usuarioId={sessao.id}
        ligado={EMPRESA.modulos.anuncios && recebeAvisos(sessao.papel)}
      >
        <ProvedorDoSoftphone podeLigar={podeLigar(sessao.papel)}>
          <ProvedorDaLigacaoWhatsapp podeLigar={podeLigar(sessao.papel)}>
            {/* Com uma conversa aberta em tela cheia no celular (`data-area-visivel`), o
            fundo é o da caixa de escrever: qualquer fresta entre ela e o teclado
            subindo fica da cor dela, nunca preta (04/11/2026). */}
            <div className="flex min-h-dvh bg-background has-[[data-area-visivel]]:bg-wpp-painel2">
              <Sidebar papel={sessao.papel} filas={filas} />

              <div className="flex min-w-0 flex-1 flex-col">
                <Header sessao={sessao} />

                <main
                  id="conteudo"
                  className={cn(
                    'flex-1 px-4 pt-4 pb-[calc(var(--altura-barra-inferior)+var(--area-segura-inferior)+1rem)] md:px-5 md:pt-3 md:pb-8',
                    // A tela de Conversas vai de ponta a ponta, como o WhatsApp
                    // (03/11/2026): sem a margem do conteúdo no celular e com 12px no
                    // computador, e sem o teto de 1400px. Ela se anuncia com
                    // `data-tela-cheia`; as outras telas ficam como eram.
                    'has-[[data-tela-cheia]]:px-0 has-[[data-tela-cheia]]:pt-0 has-[[data-tela-cheia]]:pb-[calc(var(--altura-barra-inferior)+var(--area-segura-inferior))]',
                    'md:has-[[data-tela-cheia]]:px-3 md:has-[[data-tela-cheia]]:pb-3',
                  )}
                >
                  {/* Coluna centralizada com teto: cada tela ainda escolhe a própria medida de
              leitura, mas nenhuma fica grudada na barra lateral com um terço de vazio
              à direita, e nenhuma tabela se estica por 2500px num monitor ultrawide. */}
                  {/* 1400px e não 1440 (Tríade Design System): o sistema desenha num
              quadro de 1440 com 20px de margem de cada lado, e o conteúdo que
              sobra é exatamente 1400. */}
                  <div className="mx-auto w-full max-w-[1400px] has-[[data-tela-cheia]]:max-w-none">
                    {/* Fora da transição: a faixa não reaparece animada a cada tela. */}
                    <AvisosDesteComputador usuarioId={sessao.id} />
                    <TransicaoPagina>{children}</TransicaoPagina>
                  </div>
                </main>
              </div>

              <BottomNav papel={sessao.papel} filas={filas} />
              <PilhaDeAvisos />
              <VigiaDeEspera
                usuarioId={sessao.id}
                ligado={EMPRESA.modulos.esperaEmDegraus && recebeAvisos(sessao.papel)}
              />
              {/* Os cartões dos admins, empilhados no canto de baixo: a decisão que a IA
          pede (25/11/2026) em cima, o pedido de visita (24/11/2026) embaixo. */}
              <div className="pointer-events-none fixed inset-x-3 bottom-[calc(var(--altura-barra-inferior)+var(--area-segura-inferior)+0.75rem)] z-40 flex flex-col gap-2 md:inset-x-auto md:right-5 md:bottom-5 md:w-[25rem]">
                <VigiaDeDecisoes
                  usuarioId={sessao.id}
                  ligado={EMPRESA.modulos.avisoDeDecisao && sessao.papel === 'admin'}
                />
                <VigiaDeVisitas
                  usuarioId={sessao.id}
                  usuarioNome={sessao.nome}
                  ligado={EMPRESA.modulos.visitaPedida && sessao.papel === 'admin'}
                />
              </div>
              {/* O aviso no WhatsApp de quem não atendeu sai até um minuto depois do
          recibo; quem ligou já está em outro contato (ou outra tela). */}
              {/* "Como ficou?" ao concluir a conversa de um cliente (09/12/2026, só na
          Imova): uma janela só, porque o Concluir mora em três lugares. */}
              <JanelaComoTerminou />
              <AcompanhanteDeAvisos />
              {/* O link tocado esmaece até a tela nova entrar, em qualquer tela. */}
              <RetornoDoToque />
              {/* Com o aparelho ocioso, as telas do menu buscam os dados antes do toque. */}
              <AdiantarDados papel={sessao.papel} telas={telasParaAdiantar(sessao.papel)} />
            </div>
          </ProvedorDaLigacaoWhatsapp>
        </ProvedorDoSoftphone>
      </VigiaDeLeads>
    </ProvedorDeAvisos>
  );
}
