'use client';

import { useMutation } from '@tanstack/react-query';
import { Check, CircleAlert, MessageSquare, X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

import { cancelarMensagem, enviarMensagem } from './dados';
import {
  SELO,
  TETO_DA_MENSAGEM,
  fraseDoAviso,
  fraseDoMotivo,
  janelaAberta,
  oQueAconteceu,
  porqueNaoChamar,
  primeiroNome,
  type ItemMensagem,
  type JeitoDeEnviar,
} from './regras';

/**
 * A mensagem que o Assistente escreveu, para o admin conferir (30/12/2026). Nada sai sem o
 * toque em Enviar. Com a janela de 24 h fechada, a pessoa escolhe entre guardar até o cliente
 * escrever e chamar agora com o cumprimento aprovado pela Meta. Decidida, encolhe numa linha.
 */
export function CartaoDeMensagem({
  item,
  cumprimento,
  aoMudar,
  aoAbrirConversa,
}: {
  item: ItemMensagem;
  cumprimento: string | null;
  /** O banco mudou: reler o chat. */
  aoMudar: () => void;
  aoAbrirConversa: ((conversaId: string) => void) | null;
}) {
  const m = item.mensagem;
  const lead = m.lead;
  const nome = primeiroNome(lead.nome);
  const rascunho = m.situacao === 'rascunho';

  const [texto, setTexto] = useState(m.texto);
  const [editando, setEditando] = useState(false);
  const [vendo, setVendo] = useState(false);
  const [jeito, setJeito] = useState<Exclude<JeitoDeEnviar, 'agora'>>('guardar');
  const campo = useId();
  const cartao = useRef<HTMLElement>(null);

  // Editar cresce o cartão: os botões continuam à vista.
  useEffect(() => {
    if (editando) cartao.current?.scrollIntoView({ block: 'nearest' });
  }, [editando]);

  const naJanela = janelaAberta(lead);
  const naoChama = porqueNaoChamar(lead, cumprimento);
  const jeitoCerto: JeitoDeEnviar = naJanela ? 'agora' : jeito;

  const envio = useMutation({
    mutationFn: () =>
      // `confirmo`: a mensagem nova do cliente já está escrita no cartão, acima do botão.
      enviarMensagem({ id: m.id, texto, jeito: jeitoCerto, confirmo: m.nova !== null }),
    onSettled: aoMudar,
  });
  const cancelamento = useMutation({
    mutationFn: () => cancelarMensagem(m.id),
    onSettled: aoMudar,
  });
  const ocupado = envio.isPending || cancelamento.isPending;
  const resposta = envio.data ?? cancelamento.data;
  const erro =
    envio.isError || cancelamento.isError
      ? fraseDoMotivo('sem_conexao')
      : resposta && !resposta.ok && !(resposta.motivo === 'chegou_mensagem_nova' && m.nova !== null)
        ? fraseDoMotivo(resposta.motivo)
        : null;

  const titulo = (
    <div className="flex items-center gap-3">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-wpp-sel text-primary">
        <MessageSquare className="size-[18px]" aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">
        <h3 className="text-base leading-snug font-semibold">Mensagem para {lead.nome}</h3>
        {/* Quebra antes de cortar: o telefone é como se confere para quem a mensagem vai. */}
        <p className="text-[13px] leading-snug text-muted-foreground">
          {lead.imovel}
          {lead.imovel && lead.telefone ? ' · ' : null}
          {lead.telefone ? <span className="whitespace-nowrap">{lead.telefone}</span> : null}
        </p>
      </div>
      {m.situacao === 'rascunho' ? null : (
        <div className="flex shrink-0 items-center gap-3 text-[13px] font-medium">
          <span
            className={cn(
              'flex items-center gap-1',
              m.situacao === 'enviada' || m.situacao === 'guardada'
                ? 'text-primary'
                : 'text-muted-foreground',
            )}
          >
            {m.situacao === 'enviada' || m.situacao === 'guardada' ? (
              <Check className="size-4" aria-hidden="true" />
            ) : (
              <X className="size-4" aria-hidden="true" />
            )}
            {SELO[m.situacao]}
          </span>
          <button
            type="button"
            aria-expanded={vendo}
            onClick={() => setVendo(!vendo)}
            className="toque -mr-2 min-h-11 min-w-11 px-2 underline underline-offset-4 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            {vendo ? 'Fechar' : 'Ver'}
          </button>
        </div>
      )}
    </div>
  );

  if (!rascunho) {
    const depois = oQueAconteceu(m);
    return (
      <>
        <section
          aria-label={`Mensagem para ${lead.nome}`}
          className="rounded-[18px] rounded-tl-md bg-card px-4 py-3 shadow-sm"
        >
          {titulo}
          {vendo ? (
            <div className="mt-3">
              <Balao>{m.texto}</Balao>
              <div className="mt-3 flex flex-wrap gap-2">
                {aoAbrirConversa ? (
                  <Button
                    type="button"
                    variant="outline"
                    className="toque h-11 rounded-full! px-4"
                    onClick={() => aoAbrirConversa(lead.id)}
                  >
                    Abrir a conversa
                  </Button>
                ) : null}
                {m.situacao === 'guardada' ? (
                  <Button
                    type="button"
                    variant="ghost"
                    className="toque h-11 rounded-full! px-4 text-muted-foreground"
                    disabled={ocupado}
                    onClick={() => cancelamento.mutate()}
                  >
                    Cancelar o envio
                  </Button>
                ) : null}
              </div>
            </div>
          ) : null}
        </section>
        {depois ? (
          <p
            role="status"
            data-aconteceu=""
            className="w-fit max-w-full rounded-[18px] rounded-tl-md bg-card px-4 py-2.5 text-[15px] leading-relaxed shadow-sm"
          >
            {depois}
          </p>
        ) : null}
      </>
    );
  }

  const vazio = texto.trim() === '';
  const longo = texto.length > TETO_DA_MENSAGEM;
  // Os avisos falam do texto que a IA escreveu; mexeu nele, deixam de valer.
  const avisos = texto === m.texto ? item.avisos.map(fraseDoAviso).filter((a) => a !== null) : [];

  return (
    <section
      ref={cartao}
      aria-label={`Mensagem para ${lead.nome}`}
      className="overflow-hidden rounded-[18px] rounded-tl-md bg-card shadow-sm"
    >
      <div className="px-4 pt-3.5 pb-4">
        {titulo}

        {editando ? (
          <div className="mt-3">
            <label htmlFor={campo} className="sr-only">
              Texto da mensagem para {lead.nome}
            </label>
            <textarea
              id={campo}
              autoFocus
              value={texto}
              rows={4}
              onChange={(e) => setTexto(e.target.value)}
              className="field-sizing-content max-h-64 min-h-24 w-full max-md:max-h-[calc(var(--altura-visivel,100svh)*0.28)] resize-none rounded-[14px] border border-input bg-background px-3.5 py-2.5 text-base leading-relaxed outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-[15px]"
            />
            {longo ? (
              <p role="alert" className="mt-1 text-[13px] text-destructive-texto">
                {`O texto tem ${texto.length.toLocaleString('pt-BR')} letras e o limite é mil.`}
              </p>
            ) : null}
          </div>
        ) : (
          <div className="mt-3">
            <Balao>{texto}</Balao>
          </div>
        )}

        {avisos.map((a) => (
          <Recado key={a}>{a}</Recado>
        ))}
        {m.nova === null ? null : (
          <Recado>
            {nome} escreveu depois: &ldquo;{m.nova}&rdquo;
          </Recado>
        )}

        {lead.nao_pode !== null ? (
          <Recado>{nome} não pode receber mensagem: pediu para sair ou está com bloqueio.</Recado>
        ) : naJanela ? null : (
          <fieldset className="mt-4">
            <legend className="mb-2 text-[13px] text-muted-foreground">
              {nome} não escreve há mais de 24 h. Como enviar?
            </legend>
            <div className="grid gap-2 @lg:grid-cols-2">
              <Jeito
                nome={`jeito-${m.id}`}
                titulo="Guardar"
                texto={`Sai assim que ${nome} escrever. Sem custo.`}
                marcado={jeito === 'guardar'}
                aoMarcar={() => setJeito('guardar')}
              />
              <Jeito
                nome={`jeito-${m.id}`}
                titulo="Chamar agora"
                texto={
                  naoChama ??
                  `Mando "${cumprimento ?? ''}" agora, por R$ 0,32. O texto sai com a resposta.`
                }
                impedido={naoChama !== null}
                marcado={jeito === 'modelo'}
                aoMarcar={() => setJeito('modelo')}
              />
            </div>
          </fieldset>
        )}

        {erro ? (
          <p role="alert" className="mt-3 text-[13px] font-medium text-destructive-texto">
            {erro}
          </p>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-border bg-muted/40 px-4 py-3">
        {lead.nao_pode === null ? (
          <>
            <Button
              type="button"
              className="toque h-11 rounded-full! px-5"
              disabled={ocupado || vazio || longo}
              onClick={() => envio.mutate()}
            >
              {envio.isPending
                ? 'Enviando…'
                : jeitoCerto === 'guardar'
                  ? 'Guardar'
                  : jeitoCerto === 'modelo'
                    ? `Chamar ${nome}`
                    : m.nova === null
                      ? 'Enviar'
                      : 'Enviar mesmo assim'}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="toque h-11 rounded-full! px-5"
              disabled={ocupado || (editando && (vazio || longo))}
              onClick={() => setEditando(!editando)}
            >
              {editando ? 'Pronto' : 'Editar texto'}
            </Button>
          </>
        ) : null}
        <Button
          type="button"
          variant="ghost"
          className="toque h-11 rounded-full! px-4 text-muted-foreground @md:ml-auto"
          disabled={ocupado}
          onClick={() => cancelamento.mutate()}
        >
          Cancelar
        </Button>
      </div>
    </section>
  );
}

/** O texto como sai no WhatsApp. */
function Balao({ children }: { children: string }) {
  return (
    <p className="rounded-[14px] rounded-br-[4px] bg-wpp-sai px-3.5 py-2.5 text-[15px] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">
      {children}
    </p>
  );
}

function Recado({ children }: { children: React.ReactNode }) {
  return (
    <p className="mt-3 flex items-start gap-2 text-[13px] leading-snug [overflow-wrap:anywhere]">
      <CircleAlert className="mt-px size-4 shrink-0 text-primary" aria-hidden="true" />
      <span className="min-w-0">{children}</span>
    </p>
  );
}

function Jeito({
  nome,
  titulo,
  texto,
  marcado,
  impedido = false,
  aoMarcar,
}: {
  nome: string;
  titulo: string;
  texto: string;
  marcado: boolean;
  impedido?: boolean;
  aoMarcar: () => void;
}) {
  return (
    <label
      className={cn(
        'flex min-h-11 gap-3 rounded-xl border px-3.5 py-2.5',
        marcado ? 'border-primary' : 'border-border',
        impedido ? 'cursor-not-allowed text-muted-foreground' : 'cursor-pointer hover:bg-muted/50',
        'has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50',
      )}
    >
      <input
        type="radio"
        name={nome}
        checked={marcado}
        disabled={impedido}
        onChange={aoMarcar}
        className="mt-0.5 size-[18px] shrink-0 accent-primary outline-none"
      />
      <span className="min-w-0">
        <span className="block text-[15px] leading-snug font-semibold">{titulo}</span>
        <span className="mt-0.5 block text-[13px] leading-snug text-muted-foreground">{texto}</span>
      </span>
    </label>
  );
}
