'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ChevronLeft, MapPin, MessageCircle, Phone, PhoneCall } from 'lucide-react';

import { cn } from '@/lib/utils';
import { VOCABULARIO } from '@/lib/vocabulario';
import { Button } from '@/components/ui/button';
import { BotaoDeLigar, type AcaoDaConversa } from '@/components/conversas/acoes-da-conversa';
import {
  linhaDoOrcamento,
  linhaDaProcura,
} from '@/components/ia-que-atende/resumo-da-passagem-formatos';
import { useLigarPeloNavegador } from '@/components/ligacao/voz-botao-ligar';
import { useLigarPeloWhatsapp } from '@/components/ligacao-whatsapp/botao-na-conversa';
import { TelefoneRevelavel } from '@/components/parceiros/telefone-revelavel';
import type { DesfechoCatalogo } from '@/components/registro/tipos';
import { definicaoTemperatura } from '@/components/temperatura';
import { COMO_FOI_NA_EMPRESA, jaDaParaDizer } from '@/components/visitas/como-foi';
import type { ResultadoDaVisita } from '@/components/visitas/como-foi';
import { JanelaComoFoi, useResponderComoFoi } from '@/components/visitas/janela-como-foi';

import { AcoesDaReuniao } from '../acoes-da-reuniao';
import { DefinirImovel } from '../definir-imovel';
import { ExcluirCompromisso } from '../excluir-compromisso';
import {
  chaveDoCompromisso,
  diaDoInstante,
  linkDoMapa,
  temMapa,
  lugarDeVerdade,
  ondeDoCompromisso,
  recortesDoCompromisso,
  horaEmNatal,
  temHoraCombinada,
  type Compromisso,
  type Dia,
  type PedidoDeDesfecho,
} from '../tipos';
import { nomeDaPessoa, type ComumDoFoco } from './moldura';
import { podeRemarcarVisita, RemarcarVisita } from './remarcar-visita';
import { useClienteDoFoco, useOQueProcura, type AnuncioDaVisita } from './dados';
import {
  assuntoDe,
  dataDoDia,
  nomeDoDia,
  pendenciasDe,
  primeiroNome,
  situacaoDe,
  ultimoContato,
} from './regra';

/** A ficha com o que as abas já têm: quem pode mexer, os feriados, a foto do imóvel. */
export function FichaDaAgenda({
  comum,
  compromisso: c,
  anuncios,
  agora,
  aoVoltar,
  aoRemarcar,
}: {
  comum: ComumDoFoco;
  compromisso: Compromisso;
  anuncios: ReadonlyMap<string, AnuncioDaVisita>;
  agora: number;
  aoVoltar: () => void;
  /** O dia da visita nova; a semana é relida antes. */
  aoRemarcar: (dia: Dia) => void;
}) {
  return (
    <FichaDoFoco
      key={chaveDoCompromisso(c)}
      compromisso={c}
      anuncio={c.imovel?.anuncioId ? (anuncios.get(c.imovel.anuncioId) ?? null) : null}
      catalogo={comum.contexto.catalogo}
      agora={agora}
      hoje={comum.hoje}
      nomeDaPessoa={nomeDaPessoa(comum)}
      somenteLeitura={comum.soLeitura}
      podeMexer={comum.podeMexer}
      feriados={comum.contexto.feriados}
      aoRemarcar={(dia) => {
        comum.aoMudar();
        aoRemarcar(dia);
      }}
      aoVoltar={aoVoltar}
      aoPedirDesfecho={comum.aoPedirDesfecho}
      aoMudar={comum.aoMudar}
    />
  );
}

/**
 * A FICHA DO "DIA EM FOCO" (29/12/2026): o compromisso escolhido, inteiro.
 *
 * A foto do imóvel, quem, quando e a situação; as ações; e todos os dados em linhas simples,
 * sem selo nem cor. As ações são as MESMAS do cartão antigo (`cartao-compromisso.tsx`), com
 * as mesmas travas de quem pode mexer: aqui só muda a forma. Nada nesta tela manda mensagem.
 *
 * No celular ela cobre a tela, com Conversa, Ligar e Mapa fixos embaixo.
 */
function FichaDoFoco({
  compromisso: c,
  anuncio,
  catalogo,
  agora,
  hoje,
  nomeDaPessoa,
  somenteLeitura,
  podeMexer,
  feriados,
  aoVoltar,
  aoPedirDesfecho,
  aoRemarcar,
  aoMudar,
}: {
  compromisso: Compromisso;
  anuncio: AnuncioDaVisita | null;
  catalogo: readonly DesfechoCatalogo[];
  agora: number;
  hoje: Dia;
  /** De quem é a agenda aberta: quem atende o que não é de outra pessoa. */
  nomeDaPessoa: string | null;
  somenteLeitura: boolean;
  podeMexer: boolean;
  feriados: readonly string[];
  aoVoltar: () => void;
  aoPedirDesfecho: (pedido: PedidoDeDesfecho) => void;
  aoRemarcar: (dia: Dia) => void;
  aoMudar: () => void;
}) {
  const cliente = useClienteDoFoco(c.organizationId);
  const procura = useOQueProcura(cliente.data?.conversaId ?? null);
  const situacao = situacaoDe(c, agora);
  const outras = pendenciasDe(c, agora).slice(1);
  const ehVisita = c.tipo === 'visita';
  const visitaDaImova = COMO_FOI_NA_EMPRESA && ehVisita;
  const perguntar =
    visitaDaImova &&
    !somenteLeitura &&
    (c.concluido ? c.faltaDizerComoFoi === true : jaDaParaDizer(c.quando, agora));
  const onde = ondeDoCompromisso(c);
  const endereco = ehVisita
    ? (lugarDeVerdade(c.imovel?.endereco) ?? lugarDeVerdade(c.local) ?? c.endereco)
    : (onde?.texto ?? null);
  const dia = diaDoInstante(c.quando);
  const tipo = ehVisita ? 'Visita' : c.natureza === 'a_marcar' ? 'Reunião a combinar' : 'Reunião';
  const horas = temHoraCombinada(c)
    ? `${horaEmNatal(c.quando)}${c.fim ? ` às ${horaEmNatal(c.fim)}` : ''}`
    : 'sem hora combinada';

  const deOnde = [
    c.peloCalendly ? 'pelo Calendly' : null,
    c.marcadaPeloRobo ? VOCABULARIO.robo.pelo : null,
  ].filter(Boolean);

  return (
    <article
      aria-label={`${tipo} com ${c.organizacao}`}
      className="flex min-h-0 flex-1 flex-col lg:block"
    >
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain lg:overflow-visible">
        {anuncio?.foto ? (
          <div className="relative">
            {/* eslint-disable-next-line @next/next/no-img-element -- foto do balde público */}
            <img
              src={anuncio.foto}
              alt={c.imovel?.titulo ?? 'Foto do imóvel'}
              className="h-[250px] w-full bg-muted object-cover lg:h-[clamp(220px,34dvh,350px)]"
            />
            <BotaoVoltar
              aoVoltar={aoVoltar}
              className="absolute top-[calc(env(safe-area-inset-top,0px)+0.875rem)] left-4 bg-card text-foreground"
            />
          </div>
        ) : (
          <div className="bg-[#0f3a37] px-4 pt-[calc(env(safe-area-inset-top,0px)+0.875rem)] pb-3.5 lg:hidden">
            <BotaoVoltar aoVoltar={aoVoltar} className="bg-white/12 text-white" />
          </div>
        )}

        <div className="flex flex-col gap-5 px-5 pt-5 pb-7 lg:gap-6 lg:px-10 lg:pt-8 lg:pb-10">
          <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-5">
            <div className="min-w-0">
              <h2 className="font-heading text-[30px] leading-[1.15] font-semibold tracking-[-0.015em] break-words lg:text-[38px]">
                <Link
                  href={`/parceiros/${c.organizationId}`}
                  title={`Abrir a ficha do ${VOCABULARIO.parceiro}`}
                  className="rounded-sm outline-none hover:underline hover:decoration-1 hover:underline-offset-4 focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  {c.organizacao}
                </Link>
              </h2>
              <p className="mt-1.5 text-base leading-normal">
                {tipo}. {dia === hoje ? 'Hoje' : `${nomeDoDia(dia)}, ${dataDoDia(dia)}`}, {horas}
                <br />
                <span
                  className={cn(
                    'font-semibold',
                    situacao.pede ? 'text-menta-texto' : 'text-muted-foreground',
                  )}
                >
                  {situacao.texto}
                </span>
                {outras.length > 0 ? (
                  <span className="text-menta-texto">. {outras.join('. ')}</span>
                ) : null}
              </p>
            </div>
            <Contato
              c={c}
              telefone={cliente.data?.telefone ?? null}
              mascarado={cliente.data?.mascarado ?? true}
              conversaId={cliente.data?.conversaId ?? null}
              podeLigar={!c.naoContatar}
              className="max-lg:hidden"
            />
          </div>

          {c.naoContatar ? (
            <p className="text-[15px] text-muted-foreground">
              Pediu para não ser contatado. Só dá para registrar o que não devolve este{' '}
              {VOCABULARIO.parceiro} para a fila.
            </p>
          ) : null}

          {perguntar ? <PerguntaComoFoi compromisso={c} aoGravar={aoMudar} /> : null}

          <Acoes
            c={c}
            catalogo={catalogo}
            perguntando={perguntar}
            visitaDaImova={visitaDaImova}
            somenteLeitura={somenteLeitura}
            podeMexer={podeMexer}
            hoje={hoje}
            feriados={feriados}
            aoPedirDesfecho={aoPedirDesfecho}
            aoRemarcar={aoRemarcar}
            aoMudar={aoMudar}
          />

          <div className="grid gap-x-12 xl:grid-cols-2">
            <dl>
              <Linha rotulo={ehVisita ? 'Imóvel' : 'Assunto'}>
                {c.imovel?.anuncioId ? (
                  <Link
                    href={`/anuncios/${c.imovel.anuncioId}`}
                    title="Abrir o anúncio no CRM"
                    className="underline decoration-border underline-offset-4 outline-none hover:decoration-current focus-visible:ring-3 focus-visible:ring-ring/50"
                  >
                    {assuntoDe(c)} ({c.imovel.codigo})
                  </Link>
                ) : ehVisita ? (
                  c.imovel ? (
                    'Imóvel sem anúncio'
                  ) : (
                    'Ainda não definido'
                  )
                ) : (
                  c.titulo
                )}
              </Linha>
              <Linha rotulo={ehVisita ? 'Endereço' : 'Onde'}>{endereco ?? 'A combinar'}</Linha>
              <Linha rotulo="Valor">{anuncio?.valor}</Linha>
              <Linha rotulo="Atende">{c.daAgendaDe ?? nomeDaPessoa}</Linha>
              <Linha rotulo="Telefone">
                {cliente.data ? (
                  <TelefoneRevelavel
                    organizationId={c.organizationId}
                    telefone={cliente.data.telefone}
                    mascarado={cliente.data.mascarado}
                    whatsapp="nenhum"
                    className="-my-1.5 min-h-8"
                  />
                ) : cliente.isError ? (
                  'Não deu para ler agora'
                ) : (
                  <span className="text-muted-foreground">Lendo…</span>
                )}
              </Linha>
              <Linha rotulo="Marcada">{deOnde.length > 0 ? deOnde.join(', ') : null}</Linha>
            </dl>
            <dl>
              <Linha rotulo="Procura">{procura ? maiuscula(linhaDaProcura(procura)) : null}</Linha>
              <Linha rotulo="Orçamento">
                {procura ? maiuscula(linhaDoOrcamento(procura)) : null}
              </Linha>
              <Linha rotulo="Mensagem">
                {cliente.data?.ultimaMensagem ? (
                  <span className="line-clamp-3">{cliente.data.ultimaMensagem}</span>
                ) : null}
              </Linha>
              <Linha rotulo="Temperatura">{definicaoTemperatura(c.temperatura).rotulo}</Linha>
              <Linha rotulo="Etapa">{c.etapa}</Linha>
              <Linha rotulo="Chegou por">{cliente.data?.chegouPor}</Linha>
              <Linha rotulo="Último contato">{ultimoContato(c.diasSemContato)}</Linha>
              <Linha rotulo="Resultado">
                {c.resultado && c.resultado.desfecho !== c.resultado.rotulo
                  ? c.resultado.desfecho
                  : null}
              </Linha>
            </dl>
          </div>
        </div>
      </div>

      <Contato
        c={c}
        telefone={cliente.data?.telefone ?? null}
        mascarado={cliente.data?.mascarado ?? true}
        conversaId={cliente.data?.conversaId ?? null}
        podeLigar={!c.naoContatar}
        className="shrink-0 border-t bg-card px-5 pt-3 pb-[calc(var(--area-segura-inferior)+0.75rem)] lg:hidden"
        emBarra
      />
    </article>
  );
}

function maiuscula(texto: string | null): string | null {
  return texto ? texto.charAt(0).toUpperCase() + texto.slice(1) : null;
}

/** Uma linha de dado. Sem valor, a linha não aparece: campo vazio também é poluição. */
function Linha({ rotulo, children }: { rotulo: string; children: React.ReactNode }) {
  if (children === null || children === undefined || children === '') return null;
  return (
    <div className="grid grid-cols-[7rem_minmax(0,1fr)] gap-3.5 border-t py-[11px] text-[15px] leading-[1.45]">
      <dt className="text-muted-foreground">{rotulo}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

function BotaoVoltar({ aoVoltar, className }: { aoVoltar: () => void; className?: string }) {
  return (
    <button
      type="button"
      onClick={aoVoltar}
      aria-label="Voltar"
      className={cn(
        'toque flex size-[46px] items-center justify-center rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring/50 lg:hidden',
        className,
      )}
    >
      <ChevronLeft className="size-5" aria-hidden="true" />
    </button>
  );
}

/** Abrir a conversa, ligar e o mapa: o que se faz a caminho da visita. */
function Contato({
  c,
  telefone,
  mascarado,
  conversaId,
  podeLigar,
  className,
  emBarra = false,
}: {
  c: Compromisso;
  telefone: string | null;
  mascarado: boolean;
  conversaId: string | null;
  podeLigar: boolean;
  className?: string;
  emBarra?: boolean;
}) {
  const navegador = useLigarPeloNavegador(c.organizationId, telefone !== null);
  const whatsapp = useLigarPeloWhatsapp(conversaId, c.organizacao);
  const jeitos: AcaoDaConversa[] = [
    ...(navegador
      ? [
          {
            id: 'navegador',
            rotulo: navegador.abrindo ? 'Abrindo...' : 'Ligar pelo navegador',
            Icone: PhoneCall,
            acionar: navegador.ligar,
            desligada: navegador.desligado,
          },
        ]
      : []),
    ...(whatsapp
      ? [
          {
            id: 'whatsapp',
            rotulo:
              whatsapp.botao.tipo === 'ligar'
                ? 'Ligar pelo WhatsApp'
                : 'Pedir para ligar pelo WhatsApp',
            Icone: whatsapp.Icone,
            acionar: whatsapp.aoClicar,
            desligada: whatsapp.botao.desligado,
            nota: whatsapp.botao.nota,
          },
        ]
      : []),
  ];
  const tamanho = 'toque h-[50px] px-4 text-[15px] max-[359px]:px-3 lg:h-11';

  return (
    <div className={cn('flex flex-wrap items-center gap-2.5', emBarra && 'flex-nowrap', className)}>
      <Button asChild className={cn(tamanho, 'px-5 font-semibold', emBarra && 'min-w-0 flex-1')}>
        <Link href={`/conversas?org=${c.organizationId}`}>
          <MessageCircle aria-hidden="true" className={cn(emBarra && 'max-[359px]:hidden')} />
          Abrir conversa
        </Link>
      </Button>
      {podeLigar && jeitos.length > 0 ? (
        <BotaoDeLigar
          acoes={jeitos}
          compacto={false}
          className={cn(tamanho, 'mx-0 rounded-lg border-border')}
        />
      ) : podeLigar && telefone && !mascarado ? (
        <Button asChild variant="outline" className={tamanho}>
          <a href={`tel:${telefone}`}>
            <Phone aria-hidden="true" className={cn(emBarra && 'max-sm:hidden')} />
            Ligar
          </a>
        </Button>
      ) : null}
      {c.tipo === 'visita' && temMapa(c) ? (
        <Button asChild variant="outline" className={tamanho}>
          <a href={linkDoMapa(c)} target="_blank" rel="noopener noreferrer">
            <MapPin aria-hidden="true" className={cn(emBarra && 'max-sm:hidden')} />
            Mapa
          </a>
        </Button>
      ) : null}
      {whatsapp?.dialogo}
    </div>
  );
}

const CURTAS: readonly { resultado: ResultadoDaVisita; rotulo: string }[] = [
  { resultado: 'gostou', rotulo: 'Gostou' },
  { resultado: 'nao_gostou', rotulo: 'Não gostou' },
  { resultado: 'nao_foi', rotulo: 'Não foi' },
  { resultado: 'remarcou', rotulo: 'Remarcou' },
];

/** A pergunta na própria ficha. "Escrever o que ele disse" abre a janela de sempre. */
function PerguntaComoFoi({
  compromisso: c,
  aoGravar,
}: {
  compromisso: Compromisso;
  aoGravar: () => void;
}) {
  const { gravando, responder } = useResponderComoFoi(c.taskId, aoGravar);
  const [escrevendo, setEscrevendo] = useState(false);
  return (
    <section aria-label="Como foi a visita?" className="max-w-[460px]">
      <h3 className="text-base font-semibold">Como foi a visita?</h3>
      <div className="mt-2.5 grid grid-cols-2 gap-2">
        {CURTAS.map(({ resultado, rotulo }) => (
          <Button
            key={resultado}
            variant="outline"
            className="toque h-12 text-[15px] lg:h-11"
            disabled={gravando !== null}
            aria-busy={gravando === resultado}
            onClick={() => void responder(resultado)}
          >
            {gravando === resultado ? 'Guardando…' : rotulo}
          </Button>
        ))}
      </div>
      <button
        type="button"
        onClick={() => setEscrevendo(true)}
        className="toque mt-1 min-h-11 rounded-sm text-[15px] text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        Escrever o que {primeiroNome(c.organizacao)} disse
      </button>
      {escrevendo ? (
        <JanelaComoFoi
          taskId={c.taskId}
          cliente={c.organizacao}
          detalhe={null}
          aoFechar={() => setEscrevendo(false)}
          aoGravar={aoGravar}
        />
      ) : null}
    </section>
  );
}

/** Registrar, reagendar, definir o imóvel, remarcar, cancelar: o recorte do cartão antigo. */
function Acoes({
  c,
  catalogo,
  perguntando,
  visitaDaImova,
  somenteLeitura,
  podeMexer,
  hoje,
  feriados,
  aoPedirDesfecho,
  aoRemarcar,
  aoMudar,
}: {
  c: Compromisso;
  catalogo: readonly DesfechoCatalogo[];
  perguntando: boolean;
  visitaDaImova: boolean;
  somenteLeitura: boolean;
  podeMexer: boolean;
  hoje: Dia;
  feriados: readonly string[];
  aoPedirDesfecho: (pedido: PedidoDeDesfecho) => void;
  aoRemarcar: (dia: Dia) => void;
  aoMudar: () => void;
}) {
  if (c.concluido) return null;
  const { realizada, ausente, reagendar } = recortesDoCompromisso(catalogo, c);
  const ehVisita = c.tipo === 'visita';
  const registra = !somenteLeitura && c.natureza !== 'a_marcar';
  const oQue = `${c.organizacao} · ${ehVisita ? 'visita' : 'reunião'}`;
  const botao = 'toque h-11 lg:h-10';

  return (
    <div className="flex flex-wrap items-center gap-2 empty:hidden">
      {!somenteLeitura && c.natureza === 'a_marcar' ? (
        <Button asChild variant="outline" className={botao}>
          <Link href={`/registrar?org=${c.organizationId}`}>Registrar contato</Link>
        </Button>
      ) : null}
      {registra && !visitaDaImova && realizada.length > 0 ? (
        <Button
          variant="outline"
          className={botao}
          onClick={() =>
            aoPedirDesfecho({
              compromisso: c,
              titulo: ehVisita ? 'Como foi a visita?' : 'Como foi a reunião?',
              descricao: oQue,
              opcoes: realizada,
            })
          }
        >
          {ehVisita ? 'Registrar a visita' : 'Realizada'}
        </Button>
      ) : null}
      {registra && !visitaDaImova && ausente.length > 0 ? (
        <Button
          variant="outline"
          className={botao}
          onClick={() =>
            aoPedirDesfecho({
              compromisso: c,
              titulo: ehVisita ? 'Não estava?' : 'Não compareceu?',
              descricao: oQue,
              opcoes: ausente,
            })
          }
        >
          {ehVisita ? 'Não estava' : 'Não compareceu'}
        </Button>
      ) : null}
      {(c.faltaImovel ?? false) && (!somenteLeitura || podeMexer) ? (
        <DefinirImovel
          taskId={c.taskId}
          organizacao={c.organizacao}
          aoMudar={aoMudar}
          className="lg:h-10"
        />
      ) : null}
      {registra && !perguntando && reagendar.length > 0 ? (
        <Button
          variant="outline"
          className={botao}
          onClick={() =>
            aoPedirDesfecho({
              compromisso: c,
              titulo: 'Reagendar',
              descricao: `${c.organizacao} · nova data e formato`,
              opcoes: reagendar,
            })
          }
        >
          Reagendar
        </Button>
      ) : null}
      {!somenteLeitura || podeMexer ? (
        <>
          {!perguntando && podeRemarcarVisita(c) ? (
            <RemarcarVisita
              compromisso={c}
              hoje={hoje}
              feriados={feriados}
              aoRemarcar={aoRemarcar}
            />
          ) : null}
          <AcoesDaReuniao compromisso={c} aoMudar={aoMudar} />
          {!c.reuniaoId ? <ExcluirCompromisso compromisso={c} aoMudar={aoMudar} /> : null}
        </>
      ) : null}
    </div>
  );
}
