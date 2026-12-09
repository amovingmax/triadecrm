'use client';

import { useState, useSyncExternalStore } from 'react';
import { Clock3, Handshake, UserX } from 'lucide-react';
import { EMPRESA } from '@/lib/empresa';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { Desfecho, NegocioDoDesfecho } from './acoes';

/**
 * COMO TERMINOU A CONVERSA (09/12/2026, só na Imova).
 *
 * Item 3 da varredura de 09/12: o funil Clientes tinha 66 negócios, todos abertos,
 * e nenhum tinha passado de "Visita marcada" em 6 semanas, enquanto a equipe
 * concluía conversa atrás de conversa. O resultado existia, mas o Concluir não
 * perguntava. Agora, ao concluir a conversa de um cliente com negócio aberto no
 * funil Clientes, esta janela pergunta "Como ficou?":
 *   - "Fechou negócio"     → Negócio fechado;
 *   - "Desistiu"           → Perdido, com o motivo (a lista de sempre);
 *   - "Pode voltar depois" → Nutrição (se escrever de novo, volta a Respondeu);
 *   - "Só concluir"        → como antes, a etapa fica.
 * Fechar a janela não conclui. O banco muda a etapa e conclui juntos
 * (`public.conversa_concluir_com_desfecho`), e o "Desfazer" do aviso volta as duas
 * coisas por 30 minutos.
 *
 * A janela é uma só, montada na casca (`app-shell.tsx`), porque o Concluir mora em
 * três lugares (cabeçalho, menu ⋯ e menu da linha da lista): quem conclui chama
 * `perguntarComoTerminou` e espera a resposta.
 */
export const DESFECHO_NA_EMPRESA: boolean = EMPRESA.modulos.desfechoAoConcluir;

export type RespostaDoDesfecho = { desfecho: Desfecho; motivo: number | null };

type Pedido = {
  id: number;
  negocio: NegocioDoDesfecho;
  responder: (r: RespostaDoDesfecho | null) => void;
};

let pedido: Pedido | null = null;
let contador = 0;
const ouvintes = new Set<() => void>();
function trocar(p: Pedido | null) {
  pedido = p;
  for (const o of ouvintes) o();
}

/** Abre a janela e espera: a resposta, ou `null` se a pessoa fechou sem escolher. */
export function perguntarComoTerminou(
  negocio: NegocioDoDesfecho,
): Promise<RespostaDoDesfecho | null> {
  // Uma pergunta por vez: a que estava aberta (se houver) conta como fechada.
  pedido?.responder(null);
  return new Promise((resolve) => {
    contador += 1;
    trocar({
      id: contador,
      negocio,
      responder: (r) => {
        trocar(null);
        resolve(r);
      },
    });
  });
}

/** As três respostas que mudam a etapa, na ordem da janela. */
export const OPCOES_DO_DESFECHO = [
  {
    desfecho: 'fechou',
    rotulo: 'Fechou negócio',
    explica: 'Vai para Negócio fechado.',
    Icone: Handshake,
  },
  {
    desfecho: 'desistiu',
    rotulo: 'Desistiu',
    explica: 'Vai para Perdido, com o motivo.',
    Icone: UserX,
  },
  {
    desfecho: 'pode_voltar',
    rotulo: 'Pode voltar depois',
    explica: 'Vai para Nutrição. Se escrever de novo, volta sozinho.',
    Icone: Clock3,
  },
] as const satisfies readonly {
  desfecho: Exclude<Desfecho, 'so_concluir'>;
  rotulo: string;
  explica: string;
  Icone: unknown;
}[];

function assinar(o: () => void) {
  ouvintes.add(o);
  return () => ouvintes.delete(o);
}

/** A janela, uma só na casca. Desligada na KOMUNE. */
export function JanelaComoTerminou() {
  const atual = useSyncExternalStore(
    assinar,
    () => pedido,
    () => null,
  );
  if (!DESFECHO_NA_EMPRESA || !atual) return null;
  // `key`: cada pergunta começa limpa (sem o "Desistiu" aberto da anterior).
  return <Conteudo key={atual.id} pedido={atual} />;
}

function Conteudo({ pedido: p }: { pedido: Pedido }) {
  const [desistiu, setDesistiu] = useState(false);
  const [motivo, setMotivo] = useState<number | null>(null);
  const botao =
    'toque flex w-full items-center gap-3 rounded-xl border border-wpp-linha-forte px-4 py-3 text-left transition-colors hover:bg-wpp-chip focus-visible:outline-2';

  return (
    <Dialog open onOpenChange={(aberto) => !aberto && p.responder(null)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Como ficou?</DialogTitle>
          <DialogDescription>
            A conversa sai da lista e o funil guarda o resultado. Hoje o cliente está em{' '}
            <strong className="font-semibold text-foreground">{p.negocio.etapa}</strong>.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-2">
          {OPCOES_DO_DESFECHO.map(({ desfecho, rotulo, explica, Icone }) => {
            const aberta = desfecho === 'desistiu' && desistiu;
            return (
              <div key={desfecho} className="flex flex-col gap-2">
                <button
                  type="button"
                  aria-expanded={desfecho === 'desistiu' ? desistiu : undefined}
                  className={cn(botao, aberta && 'bg-wpp-chip')}
                  onClick={() =>
                    desfecho === 'desistiu'
                      ? setDesistiu((v) => !v)
                      : p.responder({ desfecho, motivo: null })
                  }
                >
                  <Icone aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
                  <span className="flex flex-col">
                    <span className="text-[15px] font-medium">{rotulo}</span>
                    <span className="text-[13px] text-muted-foreground">{explica}</span>
                  </span>
                </button>
                {aberta ? (
                  <div className="flex flex-col gap-2 pl-2">
                    <p className="text-[13px] text-muted-foreground">Por quê?</p>
                    <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Motivo">
                      {p.negocio.motivos.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          role="radio"
                          aria-checked={motivo === m.id}
                          onClick={() => setMotivo(m.id)}
                          className={cn(
                            'toque h-9 rounded-full border border-wpp-linha-forte px-3 text-[13px]',
                            motivo === m.id && 'border-foreground bg-foreground text-background',
                          )}
                        >
                          {m.nome}
                        </button>
                      ))}
                    </div>
                    <Button
                      type="button"
                      className="toque mt-1 h-11 self-start md:h-9"
                      disabled={motivo === null}
                      onClick={() => p.responder({ desfecho: 'desistiu', motivo })}
                    >
                      Concluir como Perdido
                    </Button>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <button
            type="button"
            className="toque text-[13.5px] text-muted-foreground underline underline-offset-4"
            onClick={() => p.responder({ desfecho: 'so_concluir', motivo: null })}
          >
            Só concluir, sem mudar a etapa
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
