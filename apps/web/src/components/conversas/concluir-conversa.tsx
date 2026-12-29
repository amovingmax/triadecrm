'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CircleCheck, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';

import { useAcoesDosAvisos } from '@/components/avisos/provedor-avisos';
import { EMPRESA } from '@/lib/empresa';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';

import {
  concluirComDesfecho,
  concluirConversa,
  desfazerDesfecho,
  negocioDoDesfecho,
  type TarefasDaConclusao,
} from './acoes';
import { DESFECHO_NA_EMPRESA, perguntarComoTerminou } from './como-terminou';
import { CHAVE_CONVERSAS, mensagemDoErro } from './dados';
import { fraseDasTarefas, rotuloDoDia } from './formatos';

/**
 * CONCLUIR A CONVERSA (03/11/2026), nas duas empresas desde 04/11/2026.
 *
 * Pedido: "colocar uma conversa como 'Concluída' e fazer com que ela saia das
 * conversas, mas não devemos perder o histórico [...] Assim que formos conversar
 * novamente com esse cliente devemos ter o histórico da conversa com ele". A
 * lista enchia de conversas de meses atrás.
 *
 * Concluir É o arquivar de 29/09/2026: as mesmas colunas e a mesma RPC
 * (`conversa_arquivar`), e nada é apagado. O arquivar já existia, mas era um
 * ícone de caixa sem nome, que ninguém lia como "terminei aqui". O que a Imova
 * ganha:
 *   - o botão com nome, "Concluir" (e "Reabrir" na concluída);
 *   - "Concluídas" no alto da lista: a gaveta onde se acha a conversa antiga;
 *   - a faixa na conversa concluída, dizendo quando, quem e como ela volta;
 *   - a volta também quando alguém do time escreve, e a saída do Meu dia
 *     (as duas no banco, `app.concluir_ligado`).
 *
 * Nasceu só na Imova ("ficando bom e sendo aprovado por mim, a gente coloca na
 * Komune") e foi para a KOMUNE em 04/11/2026, junto com a tela no jeito do
 * WhatsApp. Ele fica no cabeçalho, no menu ⋯ e na setinha de cada linha da lista;
 * com o módulo desligado, volta o ícone de arquivar.
 *
 * SEM CONFIRMAÇÃO, como o arquivar: nada é destruído, o aviso traz "Desfazer" e o
 * próprio botão vira "Reabrir".
 */
export const CONCLUIR_NA_EMPRESA: boolean = EMPRESA.modulos.concluirConversa;

/**
 * Quem concluiu, na faixa: a pessoa do botão ou, na Imova, o Corretor (07/12/2026: a IA
 * conclui uma hora depois de o cliente só encerrar, sem nada pendente; a conclusão dela não
 * tem pessoa). Na KOMUNE não há IA que atende, e conclusão sem pessoa fica sem nome.
 */
export function quemConcluiu(pessoa: string | null, semPessoa: boolean): string {
  if (pessoa) return ` por ${pessoa}`;
  return semPessoa && EMPRESA.modulos.iaQueAtende ? ' pelo Corretor' : '';
}

/** Como a conversa concluída volta: o aviso e a faixa dizem a mesma frase. */
const COMO_VOLTA =
  'Ela volta para a lista quando a pessoa escrever ou quando alguém do time mandar mensagem.';

/**
 * "Concluir", ou "Reabrir" na concluída. No cabeçalho do computador é um botão
 * do tamanho dos vizinhos ("Transferir", "Registrar contato"); na folha do
 * celular, quem chama passa a classe do bloco de ação.
 */
/**
 * Concluir e reabrir, com o aviso e o "Desfazer". É a mesma ação no botão do
 * cabeçalho, no menu ⋯ da conversa e no menu da linha da lista.
 */
/**
 * O que o Concluir fez: concluiu (com a etapa nova, quando a pessoa respondeu "Como
 * ficou?"), reabriu, ou nada (fechou a janela sem escolher).
 */
type Feito =
  | { tipo: 'concluiu'; tarefas: TarefasDaConclusao; etapa: string | null }
  | { tipo: 'reabriu'; tarefas: TarefasDaConclusao }
  | { tipo: 'nada' };

/**
 * Concluir com a pergunta (09/12/2026, só na Imova): cliente com negócio aberto no
 * funil Clientes responde "Como ficou?" antes (`como-terminou.tsx`). Sem negócio,
 * ou se a pergunta falhar, conclui direto, como sempre.
 */
async function concluirOuPerguntar(fioId: string): Promise<Feito> {
  if (DESFECHO_NA_EMPRESA) {
    const negocio = await negocioDoDesfecho(fioId).catch(() => null);
    if (negocio) {
      const resposta = await perguntarComoTerminou(negocio);
      if (!resposta) return { tipo: 'nada' };
      if (resposta.desfecho !== 'so_concluir') {
        const r = await concluirComDesfecho(fioId, resposta.desfecho, resposta.motivo);
        return { tipo: 'concluiu', tarefas: r, etapa: r.etapa };
      }
    }
  }
  return { tipo: 'concluiu', tarefas: await concluirConversa(fioId, true), etapa: null };
}

export function useConcluirConversa(fioId: string) {
  const clientes = useQueryClient();
  const { reconferir } = useAcoesDosAvisos();

  function atualizarTelas(mudouEtapa: boolean) {
    void clientes.invalidateQueries({ queryKey: CHAVE_CONVERSAS });
    // Desde 17/11/2026 concluir fecha as tarefas do cliente (e reabrir as
    // devolve): o Meu dia e a Agenda mudam junto, e quem volta para lá não
    // pode ver o cliente que acabou de concluir.
    void clientes.invalidateQueries({ queryKey: ['meu-dia'] });
    void clientes.invalidateQueries({ queryKey: ['agenda'] });
    // A etapa mudou: o cabeçalho da conversa e o quadro do Funis também.
    if (mudouEtapa) {
      void clientes.invalidateQueries({ queryKey: ['conversas'] });
      void clientes.invalidateQueries({ queryKey: ['funil-quadro'] });
    }
    // A concluída sai do número do menu: a casca reconfere na hora, em vez de
    // esperar o próximo minuto.
    reconferir();
  }

  function avisarReaberta(tarefas: TarefasDaConclusao) {
    const voltaram = fraseDasTarefas(tarefas.devolvidas, false);
    toast.success(
      'Conversa reaberta: de volta na lista.',
      voltaram ? { description: voltaram.trim() } : undefined,
    );
  }

  // O "Desfazer" de uma conclusão que mudou a etapa: volta as duas coisas.
  const desfazer = useMutation({
    mutationFn: () => desfazerDesfecho(fioId),
    onSuccess: (tarefas) => {
      atualizarTelas(true);
      avisarReaberta(tarefas);
    },
    onError: (e) => toast.error(mensagemDoErro(e)),
  });

  const acao = useMutation({
    mutationFn: async (concluir: boolean): Promise<Feito> =>
      concluir
        ? concluirOuPerguntar(fioId)
        : { tipo: 'reabriu', tarefas: await concluirConversa(fioId, false) },
    onSuccess: (feito) => {
      if (feito.tipo === 'nada') return;
      atualizarTelas(feito.tipo === 'concluiu' && feito.etapa !== null);
      if (feito.tipo === 'concluiu') {
        const etapa = feito.etapa;
        toast.success(
          etapa ? `Conversa concluída. O cliente foi para ${etapa}.` : 'Conversa concluída.',
          {
            description: `${fraseDasTarefas(feito.tarefas.concluidas, true)}O histórico fica guardado. ${COMO_VOLTA}`,
            action: {
              label: 'Desfazer',
              onClick: () => (etapa ? desfazer.mutate() : acao.mutate(false)),
            },
          },
        );
      } else {
        avisarReaberta(feito.tarefas);
      }
    },
    onError: (e) => toast.error(mensagemDoErro(e)),
  });
  return acao;
}

/**
 * "Concluir", ou "Reabrir" na concluída: a pílula do cabeçalho, ao lado de
 * "Ligar", como no protótipo; na folha do celular, quem chama passa a classe do
 * bloco de ação.
 */
export function ConcluirConversa({
  fioId,
  concluidaEm,
  className,
  tamanho = 'pilula',
  rotuloPelaLargura = false,
}: {
  fioId: string;
  concluidaEm: string | null;
  className?: string;
  /** `pilula` no cabeçalho; `bloco` na folha e na ficha, com a classe de quem chama. */
  tamanho?: 'pilula' | 'bloco';
  /**
   * Em cabeçalho apertado o rótulo sai e fica o ícone (o nome continua para o
   * leitor de tela). Pede um `@container` em volta. O nome só aparece com 64rem
   * de painel (era 48rem até 17/11/2026: com ele, o "Assumir conversa" e o
   * "Pedir para ligar", o nome do contato sumia em 1280).
   */
  rotuloPelaLargura?: boolean;
}) {
  const acao = useConcluirConversa(fioId);
  const concluida = concluidaEm !== null;
  const rotulo = concluida ? 'Reabrir' : 'Concluir';

  return (
    <Button
      type="button"
      variant="outline"
      size={tamanho === 'pilula' ? 'sm' : 'default'}
      className={cn(
        tamanho === 'pilula' &&
          'toque h-10 shrink-0 rounded-full border-wpp-linha-forte bg-transparent px-3.5 text-[13.5px] font-medium',
        className,
      )}
      disabled={acao.isPending}
      onClick={() => acao.mutate(!concluida)}
      title={
        concluida
          ? 'Trazer de volta para a lista de conversas'
          : 'Tirar da lista de conversas. O histórico fica guardado.'
      }
    >
      {concluida ? <RotateCcw aria-hidden="true" /> : <CircleCheck aria-hidden="true" />}
      {rotuloPelaLargura ? (
        <>
          <span className="hidden @5xl:inline">{rotulo}</span>
          <span className="sr-only @5xl:hidden">{rotulo}</span>
        </>
      ) : (
        rotulo
      )}
    </Button>
  );
}

function quandoConcluiu(iso: string): string {
  const dia = rotuloDoDia(iso);
  return dia.numero ? `em ${dia.numero}` : dia.palavra;
}

/** "Concluída hoje por Rafael. Ela volta para a lista quando…": a faixa e a linha dizem igual. */
export function fraseDeConcluida(em: string, por: string | null, semPessoa: boolean): string {
  return `Concluída ${quandoConcluiu(em)}${quemConcluiu(por, semPessoa)}. ${COMO_VOLTA}`;
}

/**
 * A faixa da conversa concluída, logo abaixo do cabeçalho: quando, quem e como
 * ela volta. Quem abre uma conversa pela lista de "Concluídas" (ou pela ficha)
 * precisa saber que ela está fora da lista antes de escrever nela.
 */
export function FaixaDeConcluida({
  fioId,
  concluidaEm,
  concluidaPor,
  semPessoa = false,
  podeReabrir,
  className,
}: {
  fioId: string;
  concluidaEm: string | null;
  concluidaPor: string | null;
  /** Concluída sem ninguém no botão: na Imova, pelo Corretor. */
  semPessoa?: boolean;
  /** Quem só lê vê a faixa sem o botão. */
  podeReabrir: boolean;
  className?: string;
}) {
  const acao = useConcluirConversa(fioId);
  if (!CONCLUIR_NA_EMPRESA || concluidaEm === null) return null;
  return (
    <div
      role="status"
      className={cn(
        'flex shrink-0 items-center gap-2.5 border-b border-wpp-linha bg-wpp-painel2 py-2 pr-3 pl-4 text-[13px] leading-snug text-wpp-suave',
        className,
      )}
    >
      <CircleCheck className="size-[17px] shrink-0 text-wpp-autor" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="font-medium text-foreground">
          Concluída {quandoConcluiu(concluidaEm)}
          {quemConcluiu(concluidaPor, semPessoa)}.
        </span>{' '}
        {COMO_VOLTA}
      </span>
      {podeReabrir ? (
        <Button
          type="button"
          variant="outline"
          className="toque h-9 shrink-0 rounded-full border-wpp-linha-forte bg-transparent px-3.5 text-[13px]"
          disabled={acao.isPending}
          onClick={() => acao.mutate(false)}
        >
          Reabrir
        </Button>
      ) : null}
    </div>
  );
}

/** "concluída" na linha da lista, como "bloqueado". */
export function SeloDeConcluida({ concluidaEm }: { concluidaEm: string | null | undefined }) {
  if (!CONCLUIR_NA_EMPRESA || !concluidaEm) return null;
  return (
    <span className="inline-flex h-5 shrink-0 items-center rounded-full bg-wpp-chip px-2 text-[11px] font-semibold text-wpp-chip-texto">
      Concluída
    </span>
  );
}
