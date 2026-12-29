'use client';

import { useId } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Send } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';

import {
  CHAVE_DO_COMO_FOI,
  carregarComoFoi,
  fraseDoInterruptorDoComoFoi,
  fraseDoModeloDoComoFoi,
  ligarComoFoi,
  mandarModeloDoComoFoi,
  resumoDoComoFoi,
} from './como-foi-da-visita';
import { Interruptor } from './painel-atendimento';

/**
 * Ajustes → WhatsApp → Como foi a visita? (29/12/2026, só na Imova): a pergunta ao cliente
 * depois da visita. Nasce desligada: quem liga lê antes o texto que sai e o que o cliente
 * recebe de volta em cada botão.
 */
export function PainelComoFoiDaVisita({ podeEditar }: { podeEditar: boolean }) {
  const id = useId();
  const clientes = useQueryClient();
  const consulta = useQuery({ queryKey: CHAVE_DO_COMO_FOI, queryFn: carregarComoFoi });

  const recarregar = () => void clientes.invalidateQueries({ queryKey: CHAVE_DO_COMO_FOI });
  const aoFalhar = (e: Error) => toast.error('Não salvou.', { description: e.message });
  const ligar = useMutation({
    mutationFn: ligarComoFoi,
    onSuccess: () => {
      toast.success('Salvo.');
      recarregar();
    },
    onError: aoFalhar,
  });
  const mandar = useMutation({
    mutationFn: mandarModeloDoComoFoi,
    onSuccess: () => {
      toast.success('Pedido feito.', {
        description: 'O modelo vai para a Meta na próxima sincronização do WhatsApp.',
      });
      recarregar();
    },
    onError: aoFalhar,
  });

  if (consulta.isPending) return <p className="text-sm text-muted-foreground">Carregando…</p>;
  if (consulta.isError) {
    return (
      <p className="text-sm text-destructive">Não deu para ler a pergunta depois da visita.</p>
    );
  }
  const { ligado, horasDepois, modelo, respostas, numeros } = consulta.data;
  const situacao = modelo?.situacao ?? 'sem_modelo';
  const ocupado = ligar.isPending || mandar.isPending;

  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs leading-relaxed text-muted-foreground">
        Depois da visita, o CRM pergunta ao cliente o que ele achou do imóvel. A resposta entra na
        visita e no Meu dia, avisa os admins no celular e deixa o próximo passo na lista de quem
        atende.
      </p>

      <Interruptor
        id={`${id}-ligado`}
        titulo="Perguntar como foi a visita"
        descricao={fraseDoInterruptorDoComoFoi(ligado, horasDepois)}
        ligado={ligado}
        podeEditar={podeEditar && !ocupado}
        aoMudar={(v) => ligar.mutate(v)}
      />

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-muted/45 px-4 py-3">
        <p className="min-w-0 text-sm">
          {fraseDoModeloDoComoFoi(situacao, modelo?.motivoDaRecusa ?? null)}
        </p>
        {situacao === 'nao_enviado' && podeEditar ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() => mandar.mutate()}
            disabled={ocupado}
            className="toque h-11 shrink-0 md:h-8"
          >
            <Send aria-hidden="true" />
            Mandar para a Meta aprovar
          </Button>
        ) : null}
      </div>

      {modelo !== null ? (
        <details className="rounded-xl bg-muted/45 px-4 py-3 text-sm">
          <summary className="cursor-pointer text-sm font-medium">O que o cliente recebe</summary>
          <p className="mt-2 text-xs whitespace-pre-line text-foreground/80">{modelo.corpo}</p>
          <p className="mt-2 text-xs text-muted-foreground">
            Botões: {modelo.botoes.map((b) => `“${b}”`).join(', ')}.
          </p>
          {respostas.length > 0 ? (
            <dl className="mt-3 flex flex-col gap-2 text-xs">
              {respostas.map((r) => (
                <div key={r.botao}>
                  <dt className="font-medium">Se tocar em “{r.botao}”</dt>
                  <dd className="text-foreground/80">{r.texto}</dd>
                </div>
              ))}
            </dl>
          ) : null}
        </details>
      ) : null}

      <p className="text-xs text-muted-foreground">{resumoDoComoFoi(numeros)}</p>
    </div>
  );
}
