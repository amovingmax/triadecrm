import { createClient } from '@/lib/supabase/client';

import { situacaoDoModelo, type SituacaoDoModelo } from './lembrete-de-visita-regras';

/**
 * Ajustes → WhatsApp → Como foi a visita? (29/12/2026, só na Imova).
 *
 * Duas horas depois da visita, o CRM pergunta ao cliente o que ele achou do imóvel, com os
 * botões "Gostei", "Não gostei" e "Não pude ir". Com a conversa aberta (24 h), a pergunta sai
 * de graça; com ela fechada, só com o modelo aprovado pela Meta, que é pago. Quem decide e
 * grava é o banco (`public.visita_como_foi_*`, que confere o papel); aqui ficam a leitura e
 * as frases, e a tela (`painel-como-foi-da-visita.tsx`) só desenha.
 */

export const CHAVE_DO_COMO_FOI = ['admin', 'whatsapp', 'como-foi-a-visita'] as const;

export interface PainelDoComoFoi {
  readonly ligado: boolean;
  readonly horasDepois: number;
  readonly modelo: {
    readonly situacao: SituacaoDoModelo;
    readonly motivoDaRecusa: string | null;
    readonly corpo: string;
    readonly botoes: readonly string[];
  } | null;
  /** O que o cliente recebe de volta ao tocar em cada botão. */
  readonly respostas: readonly { readonly botao: string; readonly texto: string }[];
  readonly numeros: {
    readonly enviadas: number;
    readonly comModelo: number;
    readonly gostaram: number;
    readonly naoGostaram: number;
    readonly naoForam: number;
    readonly escreveram: number;
    readonly semResposta: number;
    readonly naoSairam: number;
  };
}

const objeto = (v: unknown): Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const texto = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null);
const numero = (v: unknown): number => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};
const lista = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** O jsonb de `visita_como_foi_painel`, sem confiar na forma. */
export function lerPainelDoComoFoi(bruto: unknown): PainelDoComoFoi {
  const p = objeto(bruto);
  const m = p.modelo === null || p.modelo === undefined ? null : objeto(p.modelo);
  const n = objeto(p.ultimos_30_dias);
  return {
    ligado: p.ligado === true,
    horasDepois: numero(p.horas_depois) || 2,
    modelo:
      m === null
        ? null
        : {
            situacao: situacaoDoModelo({
              ativo: m.ativo === true,
              situacao: texto(m.situacao),
              aprovado: m.aprovado === true,
            }),
            motivoDaRecusa: texto(m.motivo_da_recusa),
            corpo: texto(m.corpo) ?? '',
            botoes: lista(m.botoes).flatMap((b) => texto(objeto(b).texto) ?? []),
          },
    respostas: lista(p.respostas).flatMap((bruta) => {
      const r = objeto(bruta);
      const botao = texto(r.botao);
      const corpo = texto(r.texto);
      return botao !== null && corpo !== null ? [{ botao, texto: corpo }] : [];
    }),
    numeros: {
      enviadas: numero(n.enviadas),
      comModelo: numero(n.com_modelo),
      gostaram: numero(n.gostaram),
      naoGostaram: numero(n.nao_gostaram),
      naoForam: numero(n.nao_foram),
      escreveram: numero(n.escreveram),
      semResposta: numero(n.sem_resposta),
      naoSairam: numero(n.nao_sairam),
    },
  };
}

/** Em que pé está o modelo: sem ele, só quem está com a conversa aberta recebe a pergunta. */
export function fraseDoModeloDoComoFoi(
  situacao: SituacaoDoModelo,
  motivoDaRecusa: string | null = null,
): string {
  const semEle = 'Sem ele, a pergunta só chega a quem escreveu nas últimas 24 horas.';
  switch (situacao) {
    case 'aprovado':
      return 'Modelo aprovado pela Meta.';
    case 'esperando':
      return `O modelo está com a Meta, esperando a aprovação. ${semEle}`;
    case 'na_fila':
      return `O modelo vai para a Meta na próxima sincronização do WhatsApp (até 30 minutos). ${semEle}`;
    case 'recusado':
      return `A Meta recusou o modelo${motivoDaRecusa === null ? '' : ` (${motivoDaRecusa})`}. ${semEle}`;
    case 'nao_enviado':
      return `O modelo ainda não foi para a Meta aprovar. ${semEle}`;
    case 'sem_modelo':
      return 'O modelo da pergunta não está no banco.';
  }
}

/** O que o interruptor diz, ligado ou não. */
export function fraseDoInterruptorDoComoFoi(ligado: boolean, horasDepois: number): string {
  return ligado
    ? `Ligado: ${horasDepois} horas depois da visita, o cliente recebe a pergunta uma vez. De segunda a sábado, das 8h às 20h, nunca em domingo ou feriado.`
    : 'Desligado: a equipe diz como foi a visita, no Meu dia ou na Agenda.';
}

/** "3 perguntas · 2 gostaram · 1 sem resposta": só o que aconteceu. */
export function resumoDoComoFoi(n: PainelDoComoFoi['numeros']): string {
  if (n.enviadas === 0 && n.naoSairam === 0) return 'Nenhuma pergunta nos últimos 30 dias.';
  const partes = [
    `${n.enviadas} ${n.enviadas === 1 ? 'pergunta' : 'perguntas'}${n.comModelo > 0 ? ` (${n.comModelo} com modelo pago)` : ''}`,
    n.gostaram > 0 ? `${n.gostaram} ${n.gostaram === 1 ? 'gostou' : 'gostaram'}` : null,
    n.naoGostaram > 0
      ? `${n.naoGostaram} não ${n.naoGostaram === 1 ? 'gostou' : 'gostaram'}`
      : null,
    n.naoForam > 0 ? `${n.naoForam} não ${n.naoForam === 1 ? 'foi' : 'foram'}` : null,
    n.escreveram > 0
      ? `${n.escreveram} ${n.escreveram === 1 ? 'respondeu escrevendo' : 'responderam escrevendo'}`
      : null,
    n.semResposta > 0 ? `${n.semResposta} sem resposta` : null,
    n.naoSairam > 0 ? `${n.naoSairam} não ${n.naoSairam === 1 ? 'saiu' : 'saíram'}` : null,
  ];
  return `Nos últimos 30 dias: ${partes.filter((x) => x !== null).join(' · ')}.`;
}

const PORQUE: Readonly<Record<string, string>> = {
  sem_permissao: 'Só admin e gestor mudam isto.',
  modelo_inexistente: 'O modelo da pergunta não está no banco.',
};

function conferir(dados: unknown, erro: unknown): Record<string, unknown> {
  const r = objeto(dados);
  if (erro !== null || r.ok !== true) {
    throw new Error(PORQUE[texto(r.motivo) ?? ''] ?? 'Não deu para salvar. Tente de novo.');
  }
  return r;
}

export async function carregarComoFoi(): Promise<PainelDoComoFoi> {
  const { data, error } = await createClient().rpc('visita_como_foi_painel');
  if (error || objeto(data).ok !== true) throw new Error('Não deu para ler esta parte.');
  return lerPainelDoComoFoi(data);
}

export async function ligarComoFoi(ligado: boolean): Promise<void> {
  const { data, error } = await createClient().rpc('visita_como_foi_ligar', { p_ligado: ligado });
  conferir(data, error);
}

export async function mandarModeloDoComoFoi(): Promise<void> {
  const { data, error } = await createClient().rpc('visita_como_foi_modelo_para_a_meta');
  conferir(data, error);
}
