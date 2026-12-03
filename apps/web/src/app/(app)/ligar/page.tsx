import type { Metadata } from 'next';

import { requireRole } from '@/lib/auth/session';
import { EMPRESA } from '@/lib/empresa';
import { PAPEIS_DO_CRM } from '@/lib/navegacao';
import { carregarCatalogos } from '@/components/conversas/catalogos';
import { TelaLotesDeClientes } from '@/components/lotes-de-clientes/tela-lotes';
import { temPoderDeGestao } from '@/lib/navegacao';
import { PAPEIS_QUE_LIGAM } from '@/components/ligacao/chamada-contexto';
import { TelaDeLotes } from '@/components/ligacao/lote-tela';

export const metadata: Metadata = { title: 'Lotes' };

/**
 * Prospecção ativa por ligação (R13) — a metade em que se MONTA o lote.
 *
 * A rota existe por uma restrição de calendário e uma de contrato: o WhatsApp não abre
 * conversa antes de a Meta liberar o número (duas a três semanas), e não existe
 * discador contratado. Ligar não espera nada disso: dos 100 parceiros reais da base,
 * 66 têm telefone.
 *
 * Aqui se monta o lote e se acompanham os que estão de pé. Quem liga trabalha em
 * `/ligar/[id]`, e a separação é o desenho: montar é uma vez por turno e é onde se
 * pensa; ligar é o dia inteiro e é onde não se escolhe mais para quem ligar (R13 §3.1).
 *
 * `?montar=1` abre a folha de montagem já aberta, para o atalho de outra tela cair
 * direto no trabalho.
 *
 * `requireRole` no lugar de `requireSession` desde 09/09/2026. A rota não tinha
 * guarda de servidor nenhuma: `leitura` e `financeiro` viam o item no menu,
 * entravam, montavam um lote inteiro e só descobriam a recusa quando a
 * `registrar_contato` devolvia `sem_permissao` — depois de o trabalho estar feito.
 * `PAPEIS_QUE_LIGAM` já era este conjunto no cliente; o que faltava era o servidor
 * dizer a mesma coisa. O item de menu agora declara os mesmos papéis, então
 * ninguém é ejetado para `/sem-permissao` por um link que o CRM ofereceu.
 */
export default async function Pagina({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // Lotes de clientes (Imova, 03/12/2026): a aba deixa de ser a fila de ligação e
  // vira grupos de clientes com as mesmas características. A KOMUNE continua igual.
  // `?montar=1` abre a montagem e `?lote=<id>` abre o lote: são os atalhos de
  // Conversas › Lotes.
  if (EMPRESA.modulos.lotesDeClientes) {
    const [sessao, catalogos, params] = await Promise.all([
      requireRole(...PAPEIS_DO_CRM),
      carregarCatalogos(),
      searchParams,
    ]);
    return (
      <TelaLotesDeClientes
        catalogos={catalogos}
        dono={sessao.id}
        abrirMontagem={params.montar === '1'}
        loteInicial={typeof params.lote === 'string' ? params.lote : null}
      />
    );
  }

  const [sessao, params] = await Promise.all([requireRole(...PAPEIS_QUE_LIGAM), searchParams]);
  // Quem monta o lote, para si ou para outra pessoa: admin, gestor e, desde
  // 21/10/2026, o SDR (no pivô de 06/10 ele só encontrava aqui os lotes que
  // montavam para ele). O embaixador, papel antigo, continua só ligando.
  const podeMontar = temPoderDeGestao(sessao.papel);

  return <TelaDeLotes podeMontar={podeMontar} abrirMontagem={params.montar === '1'} />;
}
