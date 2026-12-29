'use client';

import { useState } from 'react';
import {
  ArrowRightLeft,
  Bot,
  BotOff,
  ChevronDown,
  Hand,
  PhoneCall,
  type LucideIcon,
} from 'lucide-react';

import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useControleDaIa } from '@/components/ia-que-atende/na-conversa';
import { useLigarPeloNavegador } from '@/components/ligacao/voz-botao-ligar';
import { useLigarPeloWhatsapp } from '@/components/ligacao-whatsapp/botao-na-conversa';

import { useAssumirConversa } from './assumir-conversa';
import { FolhaDeTransferir } from './transferir-conversa';

/**
 * AS AÇÕES DA CONVERSA, UMA VEZ SÓ (29/12/2026, a situação numa linha).
 *
 * Ligar, assumir, transferir e parar a IA eram sete botões no cabeçalho. Agora a mesma
 * ação aparece em mais de um lugar (a linha do topo, a gaveta e o "⋯"), e todos chamam
 * daqui. Nada muda no que cada uma faz: são as mesmas funções dos botões de sempre.
 *
 * Os diálogos ("por que parou?", o pedido para ligar, a folha de transferir) são
 * desenhados por quem usa o gancho, FORA dos menus: um menu some ao fechar, e levaria o
 * diálogo junto.
 */
export type AcaoDaConversa = {
  id: string;
  rotulo: string;
  Icone: LucideIcon;
  acionar: () => void;
  desligada?: boolean;
  /** Por que está desligada, para a pessoa não achar que quebrou. */
  nota?: string | null;
};

export type AcoesDaConversa = {
  /** `curto` é o nome na ficha, onde a frase já disse que foi uma ligação. */
  ligar: readonly (AcaoDaConversa & { curto: string })[];
  assumir: AcaoDaConversa | null;
  transferir: AcaoDaConversa | null;
  ia: AcaoDaConversa | null;
  dialogos: React.ReactNode;
};

export function useAcoesDaConversa({
  fioId,
  organizacaoId,
  nome,
  temTelefone,
  podeEscrever,
  podeAssumir,
  pessoas,
  setores,
}: {
  fioId: string | null;
  /** Sem ficha (cliente ainda fora da base), não há ligação pelo navegador nem transferência. */
  organizacaoId: string | null;
  nome: string;
  temTelefone: boolean;
  podeEscrever: boolean;
  podeAssumir: boolean;
  pessoas: readonly { id: string; nome: string }[];
  setores: readonly { id: number; nome: string }[];
}): AcoesDaConversa {
  const [transferindo, setTransferindo] = useState(false);
  const navegador = useLigarPeloNavegador(organizacaoId, temTelefone);
  const whatsapp = useLigarPeloWhatsapp(fioId, nome);
  const ia = useControleDaIa(fioId);
  const assumir = useAssumirConversa(fioId ?? '', organizacaoId ?? '');

  if (!podeEscrever) return NENHUMA;

  const ligar: (AcaoDaConversa & { curto: string })[] = [];
  if (navegador) {
    ligar.push({
      id: 'navegador',
      rotulo: navegador.abrindo ? 'Abrindo...' : 'Ligar pelo navegador',
      curto: 'Ligar',
      Icone: PhoneCall,
      acionar: navegador.ligar,
      desligada: navegador.desligado,
    });
  }
  if (whatsapp) {
    ligar.push({
      id: 'whatsapp',
      rotulo:
        whatsapp.botao.tipo === 'ligar' ? 'Ligar pelo WhatsApp' : 'Pedir para ligar pelo WhatsApp',
      curto: whatsapp.botao.tipo === 'ligar' ? 'Ligar pelo WhatsApp' : 'Pedir para ligar',
      Icone: whatsapp.Icone,
      acionar: whatsapp.aoClicar,
      desligada: whatsapp.botao.desligado,
      nota: whatsapp.botao.nota,
    });
  }

  return {
    ligar,
    assumir:
      podeAssumir && fioId !== null && organizacaoId !== null
        ? {
            id: 'assumir',
            rotulo: assumir.isPending ? 'Assumindo...' : 'Assumir conversa',
            Icone: Hand,
            acionar: () => assumir.mutate(),
            desligada: assumir.isPending,
          }
        : null,
    transferir:
      fioId !== null && organizacaoId !== null
        ? {
            id: 'transferir',
            rotulo: 'Transferir',
            Icone: ArrowRightLeft,
            acionar: () => setTransferindo(true),
          }
        : null,
    ia: ia
      ? {
          id: 'ia',
          rotulo: ia.acao,
          Icone: ia.atende ? BotOff : Bot,
          acionar: ia.acionar,
          desligada: ia.ocupado,
        }
      : null,
    dialogos: (
      <>
        {whatsapp?.dialogo}
        {ia?.dialogo}
        {transferindo && fioId !== null && organizacaoId !== null ? (
          <FolhaDeTransferir
            fioId={fioId}
            organizacaoId={organizacaoId}
            pessoas={pessoas}
            setores={setores}
            aoFechar={() => setTransferindo(false)}
          />
        ) : null}
      </>
    ),
  };
}

const NENHUMA: AcoesDaConversa = {
  ligar: [],
  assumir: null,
  transferir: null,
  ia: null,
  dialogos: null,
};

/** Uma ação como item de menu, com o porquê embaixo quando está desligada. */
export function ItemDaAcao({ acao }: { acao: AcaoDaConversa }) {
  return (
    <DropdownMenuItem disabled={acao.desligada} onSelect={acao.acionar}>
      <acao.Icone aria-hidden="true" />
      <span className="flex min-w-0 flex-col">
        {acao.rotulo}
        {acao.desligada && acao.nota ? (
          <span className="text-xs text-wpp-suave">{acao.nota}</span>
        ) : null}
      </span>
    </DropdownMenuItem>
  );
}

export const CLASSE_DO_MENU =
  'rounded-2xl border-wpp-linha p-1.5 shadow-wpp-pop [&_[role=menuitem]]:min-h-10 [&_[role=menuitem]]:rounded-[10px] [&_[role=menuitem]]:px-3 [&_[role=menuitem]]:text-sm';

/**
 * O "Ligar" do cabeçalho: um botão só para os dois jeitos de ligar (pelo navegador e pelo
 * WhatsApp). Com um jeito só, o toque já faz; com dois, abre a escolha. Uma ação desligada
 * continua abrindo o menu, que diz por quê.
 */
export function BotaoDeLigar({
  acoes,
  compacto,
  className,
}: {
  acoes: readonly AcaoDaConversa[];
  /** O cabeçalho do celular: só o ícone. */
  compacto: boolean;
  className?: string;
}) {
  const unica = acoes.length === 1 ? acoes[0] : undefined;
  if (acoes.length === 0) return null;
  const direto = unica !== undefined && !unica.desligada;
  const rotulo = direto && unica.rotulo.startsWith('Pedir') ? 'Pedir para ligar' : 'Ligar';

  const botao = (
    <Button
      type="button"
      variant={compacto ? 'ghost' : 'outline'}
      size={compacto ? 'icon' : 'sm'}
      className={cn(
        'toque shrink-0',
        compacto
          ? 'size-11'
          : 'mx-0.5 h-10 rounded-full border-wpp-linha-forte bg-transparent px-3.5 text-[13.5px] font-medium',
        className,
      )}
      onClick={direto ? unica.acionar : undefined}
      aria-label={compacto ? rotulo : undefined}
      title={direto ? unica.rotulo : 'Escolher como ligar'}
    >
      <PhoneCall aria-hidden="true" />
      {compacto ? null : rotulo}
      {compacto || direto ? null : <ChevronDown className="size-4" aria-hidden="true" />}
    </Button>
  );
  if (direto) return botao;
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>{botao}</DropdownMenuTrigger>
      <DropdownMenuContent align="end" className={cn('w-72', CLASSE_DO_MENU)}>
        {acoes.map((a) => (
          <ItemDaAcao key={a.id} acao={a} />
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
