'use client';

import { useId, useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArchiveRestore,
  CircleCheck,
  Copy,
  ExternalLink,
  Hand,
  MessageCircle,
  Trash2,
  UserRound,
} from 'lucide-react';
import { toast } from 'sonner';

import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { useEhCelular } from '@/components/parceiros/usar-eh-celular';
import { copiar } from '@/components/conversas/partes-do-balao';
import { formatarTelefone } from '@/components/parceiros/formatos';

import { CHAVE_DOS_ANUNCIOS } from '../dados';
import { fraseDaRecusa } from '../tipos';
import { BotaoChamarComIA } from './botao-chamar-com-ia';
import { ehLeadAntigo, lerDesdeDoChamado, mostraChamarComIA } from './chamar-com-a-ia';
import { assumirLead, CHAVE_DOS_LEADS, mudarLead } from './leads-dados';
import {
  chegouEm,
  comoChegouOLead,
  contatoApagaEm,
  dataDoLead,
  dataHoraDoLead,
  doPortal,
  ehLeadDoWhatsapp,
  escreveuNoPortal,
  historicoDoLead,
  horaDoContato,
  jeitoDeChegar,
  marcaRespondidoAMao,
  mensagemDaLinha,
  mensagemSemOHistorico,
  nomeDoLead,
  nomeNoPortalDiferente,
  origemDoLead,
  primeiraMensagemDoLead,
  quandoChegou,
  recebidoHa,
  respostaDoLead,
  rotuloDaTransacao,
  rotuloDoPortal,
  rotuloDoTipo,
  SITUACOES_DO_LEAD,
  situacaoReal,
  textoDaPessoaNoPortal,
  tiposDoLead,
  type HistoricoDoLead,
  type LeadDoPortal,
  type SituacaoDoLead,
} from './leads-rotulos';
import {
  ChipDaTemperatura,
  ComoChegou,
  IconeDoTipo,
  SeloDaSituacao,
  TelefoneDoLead,
  TelefoneDoPortal,
} from './partes-do-lead';
import { MarcaDoPortal } from './marca-do-portal';
import { agruparPorPessoa, outrosNomesDaPessoa } from './pessoas-dos-leads';

/**
 * A ficha do lead (05/11/2026): a folha que abre ao tocar numa linha — à
 * direita no computador, por baixo no celular.
 *
 * Mostra o que decide a resposta: quem é (e o nome que deu no portal, quando é
 * outro), de qual anúncio veio (ou de qual é parecido, no Lead Certo), por onde
 * chegou, a primeira mensagem e quem do time respondeu, e em quanto tempo. As
 * ações são as do lead — assumir, marcar como respondido (só quem escreveu pelo
 * portal: no WhatsApp a situação muda sozinha), descartar com motivo — e os dois
 * caminhos para responder de fato, que são a conversa e a ficha do cliente.
 * A única mensagem que sai daqui é a do "Chamar com a IA" (27/11/2026), para quem
 * ainda não tem conversa: o modelo aprovado pelo dono, e a IA assume a resposta.
 *
 * Quem só clicou (`grupo = 'clicou'`) não tem ficha nem conversa: a folha diz
 * isso, mostra o contato que o portal mandou (apagado 90 dias depois) e deixa
 * revelar o telefone, com registro, para ligar.
 */
export function FichaDoLead({
  lead,
  contatos = [],
  aoFechar,
  aoTrocar,
  euId,
  agora,
}: {
  lead: LeadDoPortal | null;
  /**
   * 08/12/2026: todos os contatos da mesma pessoa (`pessoas-dos-leads.ts`), com
   * o aberto. A ficha mostra cada um e deixa abrir; descartar e assumir valem
   * para todos.
   */
  contatos?: readonly LeadDoPortal[];
  aoFechar: () => void;
  aoTrocar?: (id: string) => void;
  euId: string;
  agora: Date;
}) {
  const ehCelular = useEhCelular();
  return (
    <Sheet open={lead !== null} onOpenChange={(aberta) => !aberta && aoFechar()}>
      <SheetContent
        side={ehCelular ? 'bottom' : 'right'}
        className="sombra-base-forte max-h-[92dvh] gap-0 overflow-y-auto pb-[calc(1rem+var(--area-segura-inferior))] max-md:rounded-t-xl sm:max-w-md md:max-h-none"
      >
        {lead ? (
          <Corpo
            key={lead.id}
            lead={lead}
            contatos={contatos}
            aoTrocar={aoTrocar}
            euId={euId}
            agora={agora}
          />
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

/**
 * O endereço da conversa: com ficha, `?org=`; sem ficha (a ficha automática
 * ainda não rodou), a conversa pelo id, em `?cliente=` — o mesmo par que
 * `urlDoEstado`, de Conversas, escreve.
 */
export function enderecoDaConversa(
  lead: Pick<LeadDoPortal, 'organization_id' | 'conversation_id'>,
): string | null {
  if (!lead.conversation_id) return null;
  return lead.organization_id
    ? `/conversas?org=${encodeURIComponent(lead.organization_id)}`
    : `/conversas?cliente=${encodeURIComponent(lead.conversation_id)}`;
}

function Corpo({
  lead,
  contatos,
  aoTrocar,
  euId,
  agora,
}: {
  lead: LeadDoPortal;
  contatos: readonly LeadDoPortal[];
  aoTrocar?: (id: string) => void;
  euId: string;
  agora: Date;
}) {
  const cliente = useQueryClient();
  // Os outros contatos da mesma pessoa que ainda não foram descartados.
  const outros = contatos.filter((c) => c.id !== lead.id);
  const outrosAbertos = outros.filter((c) => c.situacao !== 'descartado');
  // A pessoa inteira, quando ela falou mais de uma vez (`pessoas-dos-leads.ts`).
  const pessoa = outros.length > 0 ? (agruparPorPessoa(contatos)[0] ?? null) : null;
  const [ocupado, setOcupado] = useState<'assumir' | 'respondido' | 'voltar' | null>(null);

  const { nome, semNome } = nomeDoLead(lead);
  const noPortal = nomeNoPortalDiferente(lead);
  const mandou = lead.grupo === 'mensagem';
  const origem = origemDoLead(lead);
  const tipos = tiposDoLead(lead.tipos);
  const chegou = chegouEm(lead);
  const clicou = quandoChegou(lead);
  const como = comoChegouOLead(lead);
  // 12/11/2026: o lead que nasceu da conversa (o texto do anúncio no WhatsApp).
  const doWhatsapp = ehLeadDoWhatsapp(lead);
  const portal = rotuloDoPortal(lead.portal);
  // 23/11/2026: a lista diz OLX para o chat (só a OLX tem chat).
  const peloChat = lead.portal === 'olx' && tipos.includes('CONTACT_CHAT');
  const resposta = respostaDoLead(lead, agora);
  const primeira = primeiraMensagemDoLead(lead);
  const transacao = rotuloDaTransacao(lead.transacao);
  const ehMeu = lead.responsavel_id === euId;
  const descartado = lead.situacao === 'descartado';
  // 10/12/2026: a conversa da PESSOA: o contato aberto pode ser o chat da OLX,
  // sem conversa, de quem já fala com a gente no WhatsApp por outro contato.
  const comConversa = lead.conversation_id
    ? lead
    : (contatos.find((c) => c.conversation_id) ?? null);
  const conversa = comConversa ? enderecoDaConversa(comConversa) : null;
  // Pela conversa só quando há conversa ligada: o lead do WhatsApp de quem pediu
  // para não ser contatado chega sem ela.
  // 08/12/2026: quem escreveu pelo portal mostra o que escreveu lá, mesmo com a
  // conversa de WhatsApp ligada (a Bia escreveu nos dois no mesmo minuto).
  const respondeSozinho = mandou && lead.chegou_por === 'whatsapp' && Boolean(lead.conversation_id);
  const pelaConversa = respondeSozinho && jeitoDeChegar(lead) === 'whatsapp';
  // 01/12/2026: o lead de antes de a IA chamar sozinha não tem o botão (decisão do dono).
  const corte = useQuery({
    queryKey: [...CHAVE_DOS_LEADS, 'chamar-desde'],
    queryFn: lerDesdeDoChamado,
    staleTime: 5 * 60_000,
  });
  const desde = corte.isError ? null : corte.data;
  // Quem já tem conversa por outro contato não é chamado de novo (o modelo custa).
  const chamavel = !comConversa && mostraChamarComIA(lead, desde);
  const antigo = !comConversa && !descartado && ehLeadAntigo(lead, desde);
  // 10/12/2026: o que vale para a pessoa inteira. Assumir: os contatos abertos
  // que ainda não são meus. Marcar respondido: os que esperam resposta à mão.
  // Trazer de volta: os descartados.
  const paraAssumir = [lead, ...outrosAbertos].filter(
    (c) => c.situacao !== 'descartado' && c.responsavel_id !== euId,
  );
  const paraMarcar = [lead, ...outrosAbertos].filter(
    (c) => c.situacao !== 'descartado' && c.situacao !== 'respondido' && marcaRespondidoAMao(c),
  );
  const paraTrazer = [lead, ...outros].filter((c) => c.situacao === 'descartado');
  const real = situacaoReal(lead);
  // A mensagem do portal, inteira (a da lista vem cortada em 280 letras), só
  // quando a pessoa escreveu nele: no clique, o portal manda um texto pronto.
  // 01/12/2026: sem a frase do histórico do chat, que vai logo abaixo, à parte.
  // 08/12/2026: no chat, só o que a pessoa escreveu (sem o texto pronto do portal).
  const mensagemNoPortal =
    (escreveuNoPortal(lead.tipos) &&
      (textoDaPessoaNoPortal(lead.mensagem) ?? mensagemSemOHistorico(lead.mensagem))) ||
    null;
  // 01/12/2026: o histórico do chat no portal, com o código que a página pede.
  const historico = historicoDoLead(lead);

  function atualizar() {
    void cliente.invalidateQueries({ queryKey: CHAVE_DOS_ANUNCIOS });
  }

  /** Os contatos além do aberto que não mudaram, ditos num aviso à parte. */
  function avisarOsQueFalharam(rs: readonly Awaited<ReturnType<typeof mudarLead>>[]) {
    const falhas = rs.filter((r) => !r.ok);
    const primeira = falhas[0];
    if (!primeira || primeira.ok) return;
    toast.warning(
      falhas.length === 1
        ? 'Um dos outros contatos dessa pessoa não mudou.'
        : `${falhas.length} dos outros contatos dessa pessoa não mudaram.`,
      { description: fraseDaRecusa(primeira.motivo) },
    );
  }

  async function assumir() {
    setOcupado('assumir');
    // 08/12/2026: quem assume a pessoa assume todos os contatos dela.
    const [primeiro, ...resto] = paraAssumir;
    const r = primeiro ? await assumirLead(primeiro.id) : { ok: true as const };
    const rs = r.ok ? await Promise.all(resto.map((c) => assumirLead(c.id))) : [];
    setOcupado(null);
    atualizar();
    if (!r.ok) {
      toast.error('Não deu para assumir.', { description: fraseDaRecusa(r.motivo) });
      return;
    }
    toast.success(
      lead.responsavel_nome && !ehMeu
        ? `O lead era de ${lead.responsavel_nome}. Agora é seu.`
        : 'O lead é seu agora.',
    );
    avisarOsQueFalharam(rs);
  }

  async function voltarTodos(
    antes: readonly { id: string; situacao: SituacaoDoLead; motivo: string | null }[],
  ) {
    const rs = await Promise.all(
      antes.map((a) => mudarLead(a.id, a.situacao, a.motivo ?? undefined)),
    );
    atualizar();
    const falhou = rs.find((r) => !r.ok);
    if (falhou && !falhou.ok) {
      toast.error('Não deu para desfazer.', { description: fraseDaRecusa(falhou.motivo) });
    }
  }

  /**
   * Marcar respondido ou trazer de volta (10/12/2026: todos os contatos da
   * pessoa que estão no mesmo caso, como o descartar). O desfazer volta cada um
   * à situação GRAVADA: a "respondido" da conversa é do banco.
   */
  async function mudar(acao: 'respondido' | 'voltar') {
    const alvos = acao === 'respondido' ? paraMarcar : paraTrazer;
    const [primeiro, ...resto] = alvos;
    if (!primeiro) return;
    const destino = (c: LeadDoPortal): SituacaoDoLead =>
      acao === 'respondido' ? 'respondido' : c.responsavel_id ? 'em_atendimento' : 'novo';
    const antes = alvos.map((c) => ({
      id: c.id,
      situacao: c.situacao_registrada ?? c.situacao,
      motivo: c.motivo_descarte,
    }));
    setOcupado(acao);
    const r = await mudarLead(primeiro.id, destino(primeiro));
    const rs = r.ok ? await Promise.all(resto.map((c) => mudarLead(c.id, destino(c)))) : [];
    setOcupado(null);
    atualizar();
    if (!r.ok) {
      toast.error('Não deu para mudar.', { description: fraseDaRecusa(r.motivo) });
      return;
    }
    const varios = alvos.length > 1 ? `, com os ${alvos.length} contatos` : '';
    toast.success(
      acao === 'respondido'
        ? `Marcado como respondido${varios}.`
        : `De volta à lista${varios}, em "${SITUACOES_DO_LEAD[destino(primeiro)]}".`,
      { action: { label: 'Desfazer', onClick: () => void voltarTodos(antes) } },
    );
    avisarOsQueFalharam(rs);
  }

  return (
    <>
      <SheetHeader className="pr-12">
        <SheetTitle className={cn('text-lg leading-tight', semNome && 'text-muted-foreground')}>
          {nome}
        </SheetTitle>
        {pessoa ? (
          // 08/12/2026: os outros nomes que a pessoa deu, em todos os contatos
          // (10/12/2026: menos o do título, que é o do contato aberto).
          outrosNomesDaPessoa(pessoa.leads, semNome ? null : nome).map((n) => (
            <p key={`${n.onde}:${n.nome}`} className="text-sm text-muted-foreground">
              {n.onde}: <span className="text-foreground">{n.nome}</span>
            </p>
          ))
        ) : noPortal ? (
          <p className="text-sm text-muted-foreground">
            {doWhatsapp ? 'No WhatsApp' : 'No portal'}:{' '}
            <span className="text-foreground">{noPortal}</span>
          </p>
        ) : null}
        <SheetDescription>
          {pessoa && pessoa.canais.length > 0 ? (
            // A pessoa inteira: por onde falou e desde quando.
            <span title={dataHoraDoLead(pessoa.chegouEm)}>
              {fraseDosCanais(pessoa.canais.map((c) => c.rotulo))} · desde{' '}
              {recebidoHa(pessoa.chegouEm, agora)}
            </span>
          ) : (
            <span title={dataHoraDoLead(chegou)}>
              {mandou ? `${como ?? 'Mandou mensagem'} · ${recebidoHa(chegou, agora)}` : null}
              {mandou ? null : `Clicou ${recebidoHa(chegou, agora)}`}
            </span>
          )}
          {transacao ? ` · ${transacao}` : ''}
        </SheetDescription>
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          {/* Quem só clicou não escreveu: "sem resposta" não diz nada dele. */}
          {mandou || descartado || lead.situacao === 'sem_retorno' || real.doFunil ? (
            <SeloDaSituacao situacao={lead.situacao} lead={lead} />
          ) : null}
          <ChipDaTemperatura valor={lead.temperatura} completo />
          {lead.responsavel_nome ? (
            <span className="text-xs text-muted-foreground">
              com {ehMeu ? 'você' : lead.responsavel_nome}
            </span>
          ) : null}
        </div>
        {/* 10/12/2026: o motivo da perda, o porquê do sem retorno, o funil: à vista,
            não só ao passar o mouse (no celular não há mouse). */}
        {real.detalhe &&
        (mandou || descartado || lead.situacao === 'sem_retorno' || real.doFunil) ? (
          <p className="pt-1 text-sm text-muted-foreground">{real.detalhe}</p>
        ) : null}
        {resposta ? (
          <p
            className={cn(
              'pt-1 text-sm',
              resposta.respondido ? 'text-muted-foreground' : 'font-medium',
            )}
          >
            {resposta.frase}
          </p>
        ) : null}
      </SheetHeader>

      <div className="flex flex-col gap-5 px-4 pb-4">
        <Acoes>
          {chamavel ? <BotaoChamarComIA lead={lead} disabled={ocupado !== null} /> : null}
          {conversa ? (
            <Button asChild className="toque h-11 md:h-9">
              <Link href={conversa}>
                <MessageCircle aria-hidden="true" />
                Abrir conversa
              </Link>
            </Button>
          ) : null}
          {lead.organization_id ? (
            <Button asChild variant="outline" className="toque h-11 md:h-9">
              <Link href={`/parceiros/${lead.organization_id}`}>
                <UserRound aria-hidden="true" />
                Ver ficha
              </Link>
            </Button>
          ) : null}
          {!descartado && paraAssumir.length > 0 ? (
            <Button
              type="button"
              variant="outline"
              className="toque h-11 md:h-9"
              disabled={ocupado !== null}
              onClick={() => void assumir()}
            >
              <Hand aria-hidden="true" />
              {ocupado === 'assumir' ? 'Assumindo...' : 'Assumir'}
            </Button>
          ) : null}
          {!descartado && paraMarcar.length > 0 ? (
            <Button
              type="button"
              variant="outline"
              className="toque h-11 md:h-9"
              disabled={ocupado !== null}
              onClick={() => void mudar('respondido')}
            >
              <CircleCheck aria-hidden="true" />
              {ocupado === 'respondido' ? 'Marcando...' : 'Marcar como respondido'}
            </Button>
          ) : null}
          {descartado ? (
            <Button
              type="button"
              variant="outline"
              className="toque h-11 md:h-9"
              disabled={ocupado !== null}
              onClick={() => void mudar('voltar')}
            >
              <ArchiveRestore aria-hidden="true" />
              {ocupado === 'voltar' ? 'Trazendo...' : 'Trazer de volta'}
            </Button>
          ) : (
            <BotaoDescartar
              lead={lead}
              junto={outrosAbertos}
              nome={semNome ? null : nome}
              disabled={ocupado !== null}
              className="toque h-11 text-muted-foreground md:h-9"
            />
          )}
        </Acoes>
        {respondeSozinho && !descartado && lead.situacao !== 'respondido' ? (
          <p className="-mt-3 text-xs text-muted-foreground">
            Quando alguém do time responder na conversa, o lead fica como respondido sozinho.
          </p>
        ) : chamavel ? (
          <p className="-mt-3 text-xs text-muted-foreground">
            Ainda não há conversa de WhatsApp com essa pessoa. “Chamar com a IA” manda a primeira
            mensagem; se ela responder, a IA continua.
          </p>
        ) : antigo ? (
          <p className="-mt-3 text-xs text-muted-foreground">
            Chegou antes de a IA começar a chamar sozinha (01/12/2026). Os contatos antigos não são
            chamados.
          </p>
        ) : mandou && lead.organization_id && !comConversa ? (
          <p className="-mt-3 text-xs text-muted-foreground">
            Ainda não há conversa de WhatsApp com essa pessoa.
          </p>
        ) : null}

        {descartado ? (
          <p className="rounded-lg bg-muted px-3 py-2 text-sm">
            <span className="font-medium">Descartado</span>
            {lead.motivo_descarte ? `: “${lead.motivo_descarte}”` : '.'}
          </p>
        ) : null}

        {!mandou ? (
          <p className="rounded-lg bg-muted px-3 py-2 text-sm">
            {comConversa
              ? 'Já há conversa de WhatsApp com essa pessoa.'
              : 'Ainda não mandou mensagem. Se chamar no WhatsApp, a conversa chega com a etiqueta deste anúncio.'}
          </p>
        ) : null}

        {outros.length > 0 ? (
          <Bloco titulo={`Por onde falou com a gente · ${contatos.length} contatos`}>
            <ContatosDaPessoa contatos={contatos} abertoId={lead.id} aoTrocar={aoTrocar} />
          </Bloco>
        ) : null}

        <Bloco titulo="Contato">
          <ContatoDoLead lead={lead} />
          <NumerosDoPortal lead={lead} contatos={contatos} />
        </Bloco>

        <Bloco titulo={origem.tipo === 'parecido' ? 'Parecido com o anúncio' : 'Anúncio'}>
          {origem.codigo ? (
            <div className="flex flex-col gap-1 text-sm">
              <p className="flex flex-wrap items-baseline gap-x-2">
                <span className="numerico font-medium">{origem.codigo}</span>
                {lead.anuncio_titulo ? <span>{lead.anuncio_titulo}</span> : null}
              </p>
              {lead.anuncio_id ? (
                <Link
                  href={`/anuncios/${lead.anuncio_id}`}
                  className="w-fit text-sm underline underline-offset-4"
                >
                  Abrir o anúncio
                </Link>
              ) : (
                <p className="text-xs text-muted-foreground">
                  {lead.anuncio_no_canal_pro_id
                    ? 'Está no Canal Pro, por fora do CRM.'
                    : 'Esse código não está no CRM.'}
                </p>
              )}
              {origem.tipo === 'parecido' ? (
                <p className="text-xs text-muted-foreground">
                  Lead Certo: a pessoa procurou um imóvel parecido em outro anúncio, e o Grupo OLX
                  indicou a Imova. Ela não viu este anúncio.
                </p>
              ) : null}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">{origem.frase}.</p>
          )}
        </Bloco>

        <Bloco titulo={mandou ? 'Como chegou' : 'O que tocou no anúncio'}>
          {mandou ? <ComoChegou lead={lead} className="text-sm" /> : null}
          {doWhatsapp ? (
            <p className="text-xs text-muted-foreground">
              O canal de chegada da conversa diz que a pessoa veio do anúncio
              {portal ? ` ${lead.portal === 'olx' ? 'na' : 'no'} ${portal}` : ' num portal'}: o
              texto pronto do portal, o link do anúncio, ou a correção de alguém do time.
            </p>
          ) : null}
          {/* 23/11/2026: o porquê do portal no aviso do Grupo OLX, que não diz de onde veio. */}
          {!doWhatsapp && peloChat ? (
            <p className="text-xs text-muted-foreground">
              Só a OLX tem chat: o ZAP Imóveis e o Viva Real, não.
            </p>
          ) : null}
          {!doWhatsapp && !peloChat && portal ? (
            <p className="text-xs text-muted-foreground">
              {primeiraMaiuscula(doPortal(lead.portal))}, pelo canal de chegada da conversa de
              WhatsApp da mesma pessoa.
            </p>
          ) : null}
          {mandou && !portal ? (
            <p className="text-xs text-muted-foreground">
              O aviso do portal não diz se veio do ZAP Imóveis, do Viva Real ou da OLX.
            </p>
          ) : null}
          {mandou && !doWhatsapp && tipos.length > 0 ? (
            <p className="text-xs text-muted-foreground">
              No anúncio: {tipos.map((t) => rotuloDoTipo(t)).join(' · ')}
            </p>
          ) : null}
          {!mandou && tipos.length > 0 ? (
            <ul className="flex flex-col gap-1.5 text-sm">
              {tipos.map((t) => (
                <li key={t} className="flex items-center gap-2">
                  <IconeDoTipo tipo={t} className="text-muted-foreground" />
                  {rotuloDoTipo(t)}
                </li>
              ))}
            </ul>
          ) : null}
          {!mandou && tipos.length === 0 ? (
            <p className="text-sm text-muted-foreground">O portal não disse.</p>
          ) : null}
          {lead.mcmv ? (
            <p className="text-xs text-muted-foreground">
              Fez a simulação do Minha Casa Minha Vida no portal.
            </p>
          ) : null}
        </Bloco>

        {pelaConversa ? (
          <Bloco titulo="Primeira mensagem">
            {primeira ? (
              <p
                className={cn(
                  'text-sm leading-relaxed whitespace-pre-wrap',
                  primeira.midia && 'text-muted-foreground',
                )}
              >
                {primeira.texto}
              </p>
            ) : (
              <p className="text-sm text-muted-foreground">Mensagem sem texto.</p>
            )}
          </Bloco>
        ) : null}

        {mandou && !pelaConversa ? (
          <Bloco titulo="Primeira mensagem">
            {mensagemNoPortal ? (
              <>
                <p className="text-sm leading-relaxed whitespace-pre-wrap">{mensagemNoPortal}</p>
                {historico ? <HistoricoNoPortal historico={historico} /> : null}
              </>
            ) : doWhatsapp ? (
              <p className="text-sm text-muted-foreground">
                Escreveu no WhatsApp; a conversa não fica ligada a quem pediu para não ser
                contatado.
              </p>
            ) : (
              <p className="text-sm text-muted-foreground">Não escreveu mensagem.</p>
            )}
          </Bloco>
        ) : mensagemNoPortal ? (
          <Bloco titulo="Mensagem no portal">
            <p className="text-sm leading-relaxed whitespace-pre-wrap">{mensagemNoPortal}</p>
            {historico ? <HistoricoNoPortal historico={historico} /> : null}
          </Bloco>
        ) : null}

        <Bloco titulo="Quando">
          <dl className="flex flex-col gap-2 text-sm">
            {/* O lead do WhatsApp não clicou em nada que o portal tenha avisado. */}
            {doWhatsapp ? null : (
              <Linha rotulo={pelaConversa || !mandou ? 'Clicou' : 'Pediu contato'}>
                {dataHoraDoLead(clicou)}
              </Linha>
            )}
            {pelaConversa || doWhatsapp ? (
              <Linha rotulo="1ª mensagem">{dataHoraDoLead(chegou)}</Linha>
            ) : null}
            {lead.respondido_em ? (
              <Linha rotulo="1ª resposta">
                {dataHoraDoLead(lead.respondido_em)}
                {lead.respondido_por_nome ? ` · ${lead.respondido_por_nome}` : ''}
              </Linha>
            ) : null}
            {lead.recebido_no_portal_em ? (
              <Linha rotulo="Chegou ao CRM">{dataHoraDoLead(lead.recebido_em)}</Linha>
            ) : null}
            {/* Com a mensagem na folha, o histórico vai embaixo dela. */}
            {historico && !mensagemNoPortal ? (
              <Linha rotulo="Histórico">
                <HistoricoNoPortal historico={historico} />
              </Linha>
            ) : null}
          </dl>
        </Bloco>
      </div>
    </>
  );
}

/**
 * O telefone e o e-mail: da ficha, quando há; do portal, quando não há. Quem só
 * clicou fica sabendo que o contato some aos 90 dias; depois disso, a folha diz
 * que ele sumiu.
 */
function ContatoDoLead({ lead }: { lead: LeadDoPortal }) {
  const comFicha = Boolean(lead.organization_id);
  const doWhatsapp = ehLeadDoWhatsapp(lead);
  const semDado = comFicha ? null : doWhatsapp ? 'O WhatsApp não traz' : 'O portal não mandou';
  if (!comFicha && lead.suprimido) {
    return (
      <p className="text-sm text-muted-foreground">
        O telefone está na lista de quem pediu para não ser contatado. O lead fica anotado, sem
        ficha e sem número.
      </p>
    );
  }
  if (!comFicha && lead.contato_apagado_em) {
    return (
      <p className="text-sm text-muted-foreground">
        {doWhatsapp
          ? `O telefone guardado com o lead foi apagado em ${dataDoLead(lead.contato_apagado_em)}, 90 dias depois da mensagem. A conversa continua em Conversas.`
          : `O contato que o portal mandou foi apagado em ${dataDoLead(lead.contato_apagado_em)}, 90 dias depois do aviso. Ficam o anúncio, o que a pessoa tocou e a data.`}
      </p>
    );
  }
  if (!comFicha && !lead.phone_e164 && !lead.email) {
    return (
      <p className="text-sm text-muted-foreground">O portal não mandou telefone nem e-mail.</p>
    );
  }
  return (
    <>
      <dl className="flex flex-col gap-2 text-sm">
        <Linha rotulo="Telefone">
          {lead.phone_e164 ? (
            <TelefoneDoLead lead={lead} />
          ) : (
            <span className="text-muted-foreground">{semDado ?? 'Sem telefone na ficha'}</span>
          )}
        </Linha>
        <Linha rotulo="E-mail">
          {lead.email ? (
            <span className="break-all">{lead.email}</span>
          ) : (
            <span className="text-muted-foreground">{semDado ?? 'Sem e-mail na ficha'}</span>
          )}
        </Linha>
      </dl>
      {!comFicha && lead.grupo === 'clicou' ? (
        <p className="text-xs text-muted-foreground">
          Sem ficha: é o contato que o portal mandou, apagado em {dataDoLead(contatoApagaEm(lead))}{' '}
          (90 dias depois do clique).
        </p>
      ) : null}
    </>
  );
}

/** "Chegou pelo WhatsApp e pelo chat da OLX": os caminhos numa frase só. */
function fraseDosCanais(rotulos: readonly string[]): string {
  const partes = rotulos.map((r, i) => (i === 0 ? r : r.replace(/^Chegou /, '')));
  if (partes.length <= 1) return partes[0] ?? '';
  return `${partes.slice(0, -1).join(', ')} e ${partes[partes.length - 1]}`;
}

/** O que a pessoa fez em cada contato: "Chat da OLX", "Mensagem no WhatsApp", "Viu o telefone"... */
function rotuloDoContato(c: LeadDoPortal): string {
  if (ehLeadDoWhatsapp(c)) return 'Mensagem no WhatsApp';
  const tipos = tiposDoLead(c.tipos);
  if (tipos.includes('CONTACT_CHAT')) return `Chat ${doPortal(c.portal ?? 'olx')}`;
  if (tipos.includes('CONTACT_FORM')) return `Formulário ${doPortal(c.portal)}`;
  if (tipos.includes('VISIT_REQUEST')) return 'Pediu visita pelo portal';
  const toques: Record<string, string> = {
    CLICK_WHATSAPP: 'Tocou no WhatsApp',
    PHONE_VIEW: 'Viu o telefone',
    CLICK_SCHEDULE: 'Agendou visita',
  };
  const lista = tipos.map((t) => toques[t] ?? rotuloDoTipo(t));
  return lista.length > 0 ? lista.join(' e ') : 'Contato pelo portal';
}

/**
 * Todos os contatos da mesma pessoa (08/12/2026), do mais antigo ao mais novo:
 * por onde foi, quando, de qual anúncio, o que escreveu, e o nome e o número que
 * deu ali. Tocar num deles abre a ficha dele (assumir e marcar valem por
 * contato; descartar e assumir levam todos).
 */
function ContatosDaPessoa({
  contatos,
  abertoId,
  aoTrocar,
}: {
  contatos: readonly LeadDoPortal[];
  abertoId: string;
  aoTrocar?: (id: string) => void;
}) {
  const ordem = [...contatos].sort((a, b) => horaDoContato(a).localeCompare(horaDoContato(b)));
  return (
    <ul className="flex flex-col divide-y divide-hairline rounded-lg border border-hairline">
      {ordem.map((c) => {
        const aberto = c.id === abertoId;
        // O toque (WhatsApp, ver telefone) não é mensagem: o que vem da conversa
        // pode ser de outro dia (a resposta ao chamado da IA), e diz quando.
        const tocou = !ehLeadDoWhatsapp(c) && !escreveuNoPortal(c.tipos);
        const msg = mensagemDaLinha(c);
        const depois = tocou && msg && c.chegou_em ? dataHoraDoLead(c.chegou_em) : null;
        const codigo = c.anuncio_codigo ?? c.client_listing_id;
        const quem = [
          c.nome_no_portal,
          c.telefone_no_portal ? numeroDoContato(c.telefone_no_portal) : null,
        ]
          .filter(Boolean)
          .join(' · ');
        const corpo = (
          <>
            <span className="flex items-start gap-2">
              <MarcaDoPortal
                portal={c.portal ?? (tiposDoLead(c.tipos).includes('CONTACT_CHAT') ? 'olx' : null)}
              />
              <span className="min-w-0 flex-1">
                <span className="font-medium">{rotuloDoContato(c)}</span>
                <span className="text-muted-foreground">
                  {' · '}
                  {dataHoraDoLead(horaDoContato(c))}
                  {codigo ? (
                    <>
                      {' · '}
                      <span className="numerico">{codigo}</span>
                    </>
                  ) : null}
                  {/* 10/12/2026: a situação de cada contato: qual ainda espera resposta. */}
                  {c.grupo === 'mensagem' || c.situacao === 'descartado' ? (
                    <span className={cn(c.situacao === 'novo' && 'font-medium text-foreground')}>
                      {' · '}
                      {SITUACOES_DO_LEAD[c.situacao]}
                    </span>
                  ) : null}
                </span>
                {depois ? (
                  <span className="block text-xs text-muted-foreground">
                    Escreveu no WhatsApp em {depois}:
                  </span>
                ) : null}
                {msg ? (
                  <span
                    className={cn(
                      'block text-muted-foreground',
                      msg.midia ? 'italic' : 'text-foreground',
                    )}
                  >
                    {msg.midia
                      ? msg.texto
                      : `“${msg.texto.length > 140 ? `${msg.texto.slice(0, 139)}…` : msg.texto}”`}
                  </span>
                ) : null}
                {quem ? <span className="block text-xs text-muted-foreground">{quem}</span> : null}
              </span>
              {aberto ? (
                <span className="shrink-0 text-xs text-muted-foreground">aberto</span>
              ) : null}
            </span>
          </>
        );
        return (
          <li key={c.id}>
            {aberto || !aoTrocar ? (
              <div className={cn('px-3 py-2.5 text-sm', aberto && 'bg-muted/50')}>{corpo}</div>
            ) : (
              <button
                type="button"
                onClick={() => aoTrocar(c.id)}
                className="toque block w-full px-3 py-2.5 text-left text-sm outline-none hover:bg-muted/40 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset"
              >
                {corpo}
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** O número formatado; o mascarado do SDR fica como veio. */
function numeroDoContato(numero: string): string {
  return numero.includes('*') ? numero : formatarTelefone(numero);
}

/**
 * Os números que a pessoa deu no portal e que não são o da ficha (08/12/2026):
 * a Bia deu um no chat e outro no "ver telefone", e a ficha ficou com um
 * terceiro. Cada um se revela pelo contato de onde veio, com registro.
 */
function NumerosDoPortal({
  lead,
  contatos,
}: {
  lead: LeadDoPortal;
  contatos: readonly LeadDoPortal[];
}) {
  const daFicha = (lead.phone_e164 ?? '').replace(/[^\d*]/g, '');
  const vistos = new Set([daFicha]);
  const numeros: LeadDoPortal[] = [];
  for (const c of [lead, ...contatos]) {
    // 10/12/2026: o de fora do Brasil chega todo mascarado, sem dígito: fica, pelo contato.
    const n =
      (c.telefone_no_portal ?? '').replace(/[^\d*]/g, '') ||
      (c.telefone_no_portal ? `mascarado:${c.id}` : '');
    if (!n || vistos.has(n)) continue;
    vistos.add(n);
    numeros.push(c);
  }
  if (numeros.length === 0) return null;
  return (
    <dl className="flex flex-col gap-2 text-sm">
      {numeros.map((c) => (
        <div key={c.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <dt className="w-24 shrink-0 text-xs text-muted-foreground">
            {ehLeadDoWhatsapp(c) ? 'No WhatsApp' : c.portal === 'olx' ? 'Na OLX' : 'No portal'}
          </dt>
          <dd className="min-w-0 flex-1">
            <TelefoneDoPortal
              leadId={c.id}
              telefone={c.telefone_no_portal!}
              mascarado={Boolean(c.phone_is_masked)}
              compacto={false}
            />
          </dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * No celular, um botão por linha, de dedo; na folha do computador, cada um com a
 * largura do próprio nome ("Marcar como respondido" não cabe em meia folha).
 */
function Acoes({ children }: { children: React.ReactNode }) {
  return (
    <section
      aria-label="Ações"
      className="flex flex-col gap-2 min-[420px]:flex-row min-[420px]:flex-wrap"
    >
      {children}
    </section>
  );
}

function Bloco({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section aria-label={titulo} className="flex flex-col gap-2">
      <h3 className="text-[11px] font-semibold tracking-[0.07em] text-muted-foreground uppercase">
        {titulo}
      </h3>
      {children}
    </section>
  );
}

/**
 * O histórico do chat no portal (01/12/2026): o link e, ao lado, o código que a
 * página do Grupo OLX pede para abrir, com o botão de copiar. As mensagens do
 * chat depois da primeira não chegam ao CRM (o plano Triplo não tem integração
 * de chat, resposta da OLX em 01/12/2026): é por aqui que a equipe lê o resto.
 */
function HistoricoNoPortal({ historico }: { historico: HistoricoDoLead }) {
  const { link, codigo } = historico;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      <a
        href={link}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1 font-medium underline underline-offset-4"
      >
        Ver o histórico no portal
        <ExternalLink className="size-3.5" aria-hidden="true" />
      </a>
      {codigo ? (
        <span className="inline-flex items-center gap-1 text-muted-foreground">
          Código <span className="font-mono text-foreground">{codigo}</span>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Copiar o código do histórico"
            title="Copiar o código"
            onClick={() => void copiar(codigo, 'Código copiado.')}
          >
            <Copy className="size-3.5" aria-hidden="true" />
          </Button>
        </span>
      ) : null}
    </div>
  );
}

function Linha({ rotulo, children }: { rotulo: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <dt className="w-24 shrink-0 text-xs text-muted-foreground">{rotulo}</dt>
      <dd className="min-w-0 flex-1">{children}</dd>
    </div>
  );
}

/**
 * O botão "Descartar" com o diálogo do motivo, para a folha e para a linha de
 * quem clicou e não chamou. Descartar não apaga: o lead vai para Descartados,
 * com o motivo, e o toast desfaz.
 *
 * O diálogo é filho deste botão na árvore do React: o clique dentro dele subiria
 * até a linha da lista e abriria a folha. O `span` de fora para isso.
 */
export function BotaoDescartar({
  lead,
  junto = [],
  nome,
  disabled = false,
  className,
  rotulo = 'Descartar',
}: {
  lead: Pick<
    LeadDoPortal,
    'id' | 'situacao' | 'situacao_registrada' | 'organization_id' | 'conversation_id'
  >;
  /**
   * 08/12/2026: os outros contatos da mesma pessoa, descartados junto (com o
   * mesmo motivo) e trazidos de volta junto pelo desfazer.
   */
  junto?: readonly Pick<LeadDoPortal, 'id' | 'situacao' | 'situacao_registrada'>[];
  nome: string | null;
  disabled?: boolean;
  className?: string;
  rotulo?: string;
}) {
  const cliente = useQueryClient();
  const [aberto, setAberto] = useState(false);
  const [ocupado, setOcupado] = useState(false);

  async function voltarPara(antes: readonly { id: string; situacao: SituacaoDoLead }[]) {
    const rs = await Promise.all(antes.map((a) => mudarLead(a.id, a.situacao)));
    void cliente.invalidateQueries({ queryKey: CHAVE_DOS_ANUNCIOS });
    const falhou = rs.find((r) => !r.ok);
    if (falhou && !falhou.ok) {
      toast.error('Não deu para desfazer.', { description: fraseDaRecusa(falhou.motivo) });
    }
  }

  async function confirmar(motivo: string) {
    const todos = [lead, ...junto.filter((j) => j.id !== lead.id)];
    const antes = todos.map((t) => ({ id: t.id, situacao: t.situacao_registrada ?? t.situacao }));
    setOcupado(true);
    const r = await mudarLead(lead.id, 'descartado', motivo);
    // 08/12/2026: a pessoa sai da lista com todos os contatos dela.
    const rs = r.ok
      ? await Promise.all(todos.slice(1).map((t) => mudarLead(t.id, 'descartado', motivo)))
      : [];
    setOcupado(false);
    if (!r.ok) {
      toast.error('Não deu para descartar.', { description: fraseDaRecusa(r.motivo) });
      return;
    }
    setAberto(false);
    void cliente.invalidateQueries({ queryKey: CHAVE_DOS_ANUNCIOS });
    toast.success(
      todos.length > 1 ? `Lead descartado, com os ${todos.length} contatos.` : 'Lead descartado.',
      {
        description: 'Ele continua na lista de Descartados, com o motivo.',
        action: { label: 'Desfazer', onClick: () => void voltarPara(antes) },
      },
    );
    // 10/12/2026: o contato que não mudou é dito, em vez de sumir no "deu certo".
    const falhas = rs.filter((x) => !x.ok);
    const primeira = falhas[0];
    if (primeira && !primeira.ok) {
      toast.warning(
        falhas.length === 1
          ? 'Um dos outros contatos dessa pessoa não foi descartado.'
          : `${falhas.length} dos outros contatos dessa pessoa não foram descartados.`,
        { description: fraseDaRecusa(primeira.motivo) },
      );
    }
  }

  return (
    <span className="contents" onClick={(e) => e.stopPropagation()}>
      <Button
        type="button"
        variant="ghost"
        className={className}
        disabled={disabled}
        onClick={() => setAberto(true)}
      >
        <Trash2 aria-hidden="true" />
        {rotulo}
      </Button>
      <DialogoDescartar
        aberto={aberto}
        ocupado={ocupado}
        nome={nome}
        comFicha={Boolean(lead.organization_id || lead.conversation_id)}
        aoFechar={() => setAberto(false)}
        aoConfirmar={(motivo) => void confirmar(motivo)}
      />
    </span>
  );
}

/** O mesmo piso de `public.portal_lead_mudar`. */
const MOTIVO_MINIMO = 3;

/**
 * Descartar, no desenho do `DialogoExcluir` (07/10/2026): a descrição conta o
 * que acontece, o motivo é obrigatório (quem abrir os descartados daqui a um
 * mês decide por ele) e o "Voltar" fica à esquerda. Descartar não apaga: o lead
 * fica, com o motivo, e volta pelo "Trazer de volta".
 */
function DialogoDescartar({
  aberto,
  ocupado,
  nome,
  comFicha,
  aoFechar,
  aoConfirmar,
}: {
  aberto: boolean;
  ocupado: boolean;
  nome: string | null;
  comFicha: boolean;
  aoFechar: () => void;
  aoConfirmar: (motivo: string) => void;
}) {
  return (
    <Dialog open={aberto} onOpenChange={(estado) => !estado && !ocupado && aoFechar()}>
      <DialogContent className="sm:max-w-md">
        {aberto ? (
          <ConteudoDoDescarte
            ocupado={ocupado}
            nome={nome}
            comFicha={comFicha}
            aoFechar={aoFechar}
            aoConfirmar={aoConfirmar}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function ConteudoDoDescarte({
  ocupado,
  nome,
  comFicha,
  aoFechar,
  aoConfirmar,
}: {
  ocupado: boolean;
  nome: string | null;
  comFicha: boolean;
  aoFechar: () => void;
  aoConfirmar: (motivo: string) => void;
}) {
  const id = useId();
  const [texto, setTexto] = useState('');
  const [erro, setErro] = useState<string | null>(null);

  function confirmar() {
    const limpo = texto.trim();
    if (limpo.length < MOTIVO_MINIMO) {
      setErro('Escreva o motivo do descarte (pelo menos 3 letras).');
      return;
    }
    aoConfirmar(limpo);
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Descartar o lead</DialogTitle>
        <DialogDescription asChild>
          <div className="space-y-2 text-left leading-relaxed">
            <p>
              {nome ? `O lead de ${nome}` : 'O lead'} sai da lista e vai para Descartados, com o
              motivo.{comFicha ? ' A ficha e a conversa não mudam.' : ''}
            </p>
            <p>Dá para trazer de volta quando quiser.</p>
          </div>
        </DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-motivo`} className="text-sm font-medium">
          Motivo
        </label>
        <textarea
          id={`${id}-motivo`}
          rows={2}
          maxLength={300}
          value={texto}
          onChange={(e) => {
            setTexto(e.target.value);
            setErro(null);
          }}
          placeholder="Ex.: número errado; já é cliente; liguei e não quer"
          aria-invalid={erro !== null}
          aria-describedby={erro ? `${id}-erro` : undefined}
          className="w-full rounded-lg border border-input bg-background px-3 py-2 text-base md:text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        />
        {erro ? (
          <p id={`${id}-erro`} className="text-xs text-destructive-texto">
            {erro}
          </p>
        ) : null}
      </div>
      <DialogFooter className="gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={aoFechar}
          disabled={ocupado}
          className="toque h-11 md:h-9"
        >
          Voltar
        </Button>
        <Button
          type="button"
          variant="destructive"
          onClick={confirmar}
          disabled={ocupado}
          className="toque h-11 md:h-9"
        >
          <Trash2 aria-hidden="true" />
          {ocupado ? 'Descartando...' : 'Descartar lead'}
        </Button>
      </DialogFooter>
    </>
  );
}

/** "da OLX" → "Da OLX". */
function primeiraMaiuscula(texto: string): string {
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}
