'use client';

import { useId, useState } from 'react';
import { ChevronDown, Filter } from 'lucide-react';

import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';

import { dataCurta, dataHoraCompleta, quandoNaLista } from './formatos';
import { FUNIL_NA_EMPRESA, MUDANCAS_NA_TELA, useFunil, type FunilDaConversa } from './funil-dados';
import { EtapaSugerida, type FichaDaSugestao } from './funil-etapa';
import {
  fraseDoCliente,
  motivoDoCodigo,
  motivosDoTipo,
  NIVEL_DA_TEMPERATURA,
  porQueMudou,
  ROTULO_DA_TEMPERATURA,
  textoDosPontos,
  type TemperaturaDoFunil,
} from './funil-regra';

/**
 * A temperatura que o Funil dá à conversa, e o motivo (Imova, 30/11/2026).
 *
 * SEM AS CORES TÉRMICAS, DE PROPÓSITO. Azul, âmbar e vermelho são da temperatura do
 * CRM, que continua no topo da conversa e manda no quadro, no Meu dia e na ordem das
 * ligações. Enquanto as duas correm lado a lado, a do Funil aparece em tinta neutra,
 * com "em teste" escrito: duas cores diferentes na mesma tela diriam duas verdades.
 *
 * Como a leitura da IA, na mesma coluna: fechado, duas linhas; o resto abre no "Por quê".
 * A etapa sugerida fica sempre à vista, embaixo: é a única coisa aqui que pede decisão.
 */
export function FunilDaConversa({
  conversaId,
  ficha,
  className,
}: {
  conversaId: string;
  /** A ficha e quem pode escrever. Sem ficha não há negócio, e nada a sugerir. */
  ficha?: FichaDaSugestao;
  className?: string;
}) {
  if (!FUNIL_NA_EMPRESA) return null;
  return <Carregado conversaId={conversaId} ficha={ficha} className={className} />;
}

function Carregado({
  conversaId,
  ficha,
  className,
}: {
  conversaId: string;
  ficha?: FichaDaSugestao;
  className?: string;
}) {
  const funil = useFunil(conversaId);
  // Conversa da equipe, de parceiro ou sem mensagem do cliente não está no Funil.
  if (funil === null) return null;
  // Uma conversa nova começa fechada.
  return (
    <PainelDoFunil key={conversaId} funil={funil} className={className}>
      {ficha ? <EtapaSugerida conversaId={conversaId} ficha={ficha} /> : null}
    </PainelDoFunil>
  );
}

export function PainelDoFunil({
  funil,
  className,
  comecaAberto = false,
  children,
}: {
  funil: FunilDaConversa;
  className?: string;
  comecaAberto?: boolean;
  /** A etapa sugerida. */
  children?: React.ReactNode;
}) {
  const [aberto, setAberto] = useState(comecaAberto);
  const detalhe = useId();
  const { cliente } = funil;
  const pontos = textoDosPontos(cliente);

  return (
    <section
      aria-label="Temperatura do Funil nesta conversa"
      className={cn('max-w-3xl rounded-lg border border-hairline bg-card/60', className)}
    >
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2.5 gap-y-1 px-3 py-2">
        <Filter className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />

        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <span className="flex items-center gap-1.5" title={`Desde ${dataCurta(cliente.desde)}`}>
            <span className="text-sm leading-none">
              <span className="text-muted-foreground">Funil: </span>
              <span className="font-semibold">
                {cliente.temperatura === 'fora' ? 'fora' : ROTULO_DA_TEMPERATURA[cliente.temperatura]}
              </span>
            </span>
            <Nivel temperatura={cliente.temperatura} />
          </span>
          <span className="shrink-0 rounded-md border border-hairline px-1.5 py-0.5 text-[11px] whitespace-nowrap">
            em teste
          </span>
        </div>

        <Button
          variant="ghost"
          size="sm"
          onClick={() => setAberto((v) => !v)}
          aria-expanded={aberto}
          aria-controls={detalhe}
          className="toque h-7 shrink-0 px-2 text-xs text-muted-foreground"
        >
          {aberto ? 'Fechar' : 'Por quê'}
          <span className="sr-only"> a temperatura do Funil</span>
          <ChevronDown
            className={cn('size-3.5 transition-transform', aberto && 'rotate-180')}
            aria-hidden="true"
          />
        </Button>

        <p className="col-span-2 col-start-2 text-xs leading-relaxed text-muted-foreground">
          {pontos ? <span className="text-foreground">{pontos}. </span> : null}
          {fraseDoCliente(cliente)}.
        </p>
      </div>

      {children}

      <div id={detalhe} hidden={!aberto}>
        {aberto ? <Detalhe funil={funil} /> : null}
      </div>
    </section>
  );
}

/** Três barrinhas: uma cheia é frio, duas é morno, três é quente. O nome está ao lado. */
function Nivel({ temperatura }: { temperatura: TemperaturaDoFunil }) {
  const cheias = NIVEL_DA_TEMPERATURA[temperatura];
  if (cheias === 0) return null;
  return (
    <span className="flex items-end gap-0.5" aria-hidden="true">
      {[1, 2, 3].map((n) => (
        <span
          key={n}
          className={cn(
            'w-1.5 rounded-xs',
            n === 1 ? 'h-1.5' : n === 2 ? 'h-2.5' : 'h-3.5',
            n <= cheias ? 'bg-foreground/70' : 'bg-hairline',
          )}
        />
      ))}
    </span>
  );
}

function Detalhe({ funil }: { funil: FunilDaConversa }) {
  const { cliente, mudancas } = funil;
  const grupos = [
    { titulo: 'O que decide', marca: null, codigos: motivosDoTipo(cliente.motivos, 'explica') },
    { titulo: 'Quente na hora', marca: '+', codigos: motivosDoTipo(cliente.motivos, 'na_hora') },
    { titulo: 'O que esquenta', marca: '+', codigos: motivosDoTipo(cliente.motivos, 'esquenta') },
    { titulo: 'O que esfria', marca: '−', codigos: motivosDoTipo(cliente.motivos, 'esfria') },
  ].filter((g) => g.codigos.length > 0);

  return (
    <div className="flex flex-col gap-3 border-t border-hairline px-3 py-2.5 text-xs">
      {grupos.map((grupo) => (
        <Bloco key={grupo.titulo} titulo={grupo.titulo}>
          <ul className="flex flex-wrap gap-1.5">
            {grupo.codigos.map((codigo) => (
              <li
                key={codigo}
                className="inline-flex items-center gap-1 rounded-md border border-hairline px-1.5 py-0.5"
              >
                {grupo.marca ? (
                  <span aria-hidden="true" className="numerico text-muted-foreground">
                    {grupo.marca}
                  </span>
                ) : null}
                {motivoDoCodigo(codigo).texto}
              </li>
            ))}
          </ul>
        </Bloco>
      ))}

      {mudancas.length > 0 ? (
        <Bloco titulo="Como mudou">
          <ol className="flex flex-col gap-1.5">
            {mudancas.slice(0, MUDANCAS_NA_TELA).map((mudanca, i) => {
              const motivo = porQueMudou(mudanca, mudancas[i + 1] ?? null);
              return (
                <li key={mudanca.id} className="flex flex-wrap items-baseline gap-x-1.5">
                  <time
                    dateTime={mudanca.em}
                    title={dataHoraCompleta(mudanca.em)}
                    className="numerico shrink-0 text-muted-foreground"
                  >
                    {quandoNaLista(mudanca.em)}
                  </time>
                  <span className="text-foreground">
                    {mudanca.de === null ? (
                      <>Começou {ROTULO_DA_TEMPERATURA[mudanca.para].toLowerCase()}</>
                    ) : (
                      <>
                        {ROTULO_DA_TEMPERATURA[mudanca.de]}
                        <span aria-hidden="true"> → </span>
                        <span className="sr-only"> para </span>
                        {ROTULO_DA_TEMPERATURA[mudanca.para]}
                      </>
                    )}
                  </span>
                  {motivo ? <span className="text-muted-foreground">{motivo}</span> : null}
                </li>
              );
            })}
          </ol>
        </Bloco>
      ) : null}

      <p className="border-t border-hairline pt-2 text-[11px] text-muted-foreground">
        Em teste. O quadro, o Meu dia e a ordem das ligações continuam com a temperatura do CRM.
      </p>
    </div>
  );
}

function Bloco({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <h3 className="text-[11px] text-muted-foreground">{titulo}</h3>
      {children}
    </div>
  );
}
