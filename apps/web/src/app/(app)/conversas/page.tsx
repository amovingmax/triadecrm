import type { Metadata, Viewport } from 'next';

import { requireRole } from '@/lib/auth/session';
import { PAPEIS_DO_CRM } from '@/lib/navegacao';
import { carregarCatalogos } from '@/components/conversas/catalogos';
import { ProvedorDoPerfil } from '@/components/conversas/perfil-da-conversa';
import { TelaConversas } from '@/components/conversas/tela-conversas';
import { ProvedorDoTextoDigitado } from '@/components/conversas/texto-digitado';
import { escopoInicialDe, estadoDaUrl } from '@/components/conversas/tipos';

export const metadata: Metadata = { title: 'Conversas' };

/**
 * No Android, a janela encolhe com o teclado, como no WhatsApp (04/11/2026): a
 * caixa de escrever sobe colada nele e as mensagens encolhem junto. O padrão do
 * Chrome é o teclado passar POR CIMA da página. O iPhone não lê este pedido; lá
 * quem acompanha o teclado é `components/conversas/area-visivel.ts`. O resto
 * vem do layout raiz (o Next junta os dois).
 */
export const viewport: Viewport = { interactiveWidget: 'resizes-content' };

/**
 * Conversas (RF-CON-03 a RF-CON-06, RF-CON-22; anexos R04 e R08).
 *
 * O inbox de WhatsApp: a conversa nos dois sentidos, o estado de entrega de cada
 * mensagem, o relógio da janela de 24 h — que é o que decide se dá para responder
 * livremente ou só por modelo aprovado — e a fila de aprovação do ADR-05, onde o
 * rascunho da IA espera uma pessoa antes de virar mensagem.
 *
 * O que NÃO existe ainda fica escrito na própria tela, com números lidos do banco:
 * o número "Heloísa · Komune" espera a verificação do CNPJ no Meta Business, os
 * modelos esperam aprovação (RF-CON-02) e o worker que entrega já existe mas está
 * parado, sem número nem token. Mensagem entra; mensagem ainda não sai. O que a
 * pessoa aprova aqui fica na fila até lá.
 *
 * O servidor faz duas coisas: lê os catálogos (o time, as etapas dos funis e os 34
 * desfechos do catálogo de interações) e traduz a query string no estado inicial, para
 * um link com `?org=` abrir já na conversa certa e `?aba=aprovar` cair na fila. Todo o
 * resto roda no cliente, sob a mesma RLS.
 */
export default async function Pagina({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [sessao, catalogos, params] = await Promise.all([
    // Admin, gestor e SDR (de 06/10 a 20/10/2026 foi só a gestão). Os papéis antigos ficam fora.
    requireRole(...PAPEIS_DO_CRM),
    carregarCatalogos(),
    searchParams,
  ]);

  // Quem atende abre em "Minhas"; leitura e financeiro, em "Todas".
  const escopoInicial = escopoInicialDe(sessao.papel);
  const { filtros, organizacaoId, aba, clienteId, conversaDaFichaId } = estadoDaUrl(
    params,
    escopoInicial,
  );

  return (
    // Quem está digitando: o texto por enviar de cada conversa fica guardado no
    // navegador com a chave desta pessoa (`texto-digitado.ts`).
    <ProvedorDoTextoDigitado dono={sessao.id}>
      {/* Clientes e Parceiros (Imova, 23/11/2026): o diálogo de "Mudar para
          Parceiro", aberto pela faixa da conversa e pela setinha da linha. */}
      <ProvedorDoPerfil>
        <TelaConversas
          catalogos={catalogos}
          filtrosIniciais={filtros}
          escopoInicial={escopoInicial}
          organizacaoInicial={organizacaoId}
          clienteInicial={clienteId}
          conversaDaFichaInicial={conversaDaFichaId}
          abaInicial={aba}
          directInicial={typeof params.direct === 'string' ? params.direct : null}
        />
      </ProvedorDoPerfil>
    </ProvedorDoTextoDigitado>
  );
}
