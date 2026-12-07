/**
 * Os textos da tela Anúncios da Meta (07/12/2026).
 *
 * Quem conta é o banco (`relatorio_imova_anuncios_da_meta`); aqui só se põe em
 * palavras: o número para ler e para copiar, a situação da conversa, o motivo da
 * temperatura e o resumo das temperaturas de cada anúncio.
 */
import { motivoDoCodigo, ordenarMotivos } from '@/components/conversas/funil-regra';
import { formatarTelefone } from '@/components/parceiros/formatos';

import type { AnuncioDaMetaComPessoas, PessoaDoAnuncioDaMeta } from '@/components/relatorios/dados-vende';

/** "+55 84 99929-0074", como no resto do CRM; número de fora do Brasil no formato do país. */
export function telefoneDaPessoa(e164: string | null | undefined): string {
  return formatarTelefone(e164) || 'sem número';
}

/**
 * Os números de um anúncio para colar em outra campanha: um por linha, com o +55,
 * sem repetir e sem os vazios.
 */
export function numerosParaCopiar(pessoas: readonly PessoaDoAnuncioDaMeta[]): string {
  const vistos = new Set<string>();
  for (const p of pessoas) {
    const t = p.telefone?.trim();
    if (t) vistos.add(t);
  }
  return [...vistos].join('\n');
}

/** Quantos números o botão copia. */
export function quantosNumeros(pessoas: readonly PessoaDoAnuncioDaMeta[]): number {
  const t = numerosParaCopiar(pessoas);
  return t ? t.split('\n').length : 0;
}

/** "Concluída", "Esperando a gente" ou "Esperando o cliente". */
export function situacaoDaPessoa(p: PessoaDoAnuncioDaMeta): string {
  if (p.concluida) return 'Concluída';
  if (p.esperando === 'gente') return 'Esperando a gente';
  if (p.esperando === 'cliente') return 'Esperando o cliente';
  return 'Aberta';
}

/** O primeiro motivo da temperatura, do jeito que o Funil mostra ("pediu visita"). */
export function motivoDaTemperatura(motivos: readonly string[] | null | undefined): string | null {
  const primeiro = ordenarMotivos(motivos ?? [])[0];
  return primeiro ? motivoDoCodigo(primeiro).texto : null;
}

/** O primeiro nome de quem atende, ou "Ninguém". */
export function quemAtende(nome: string | null | undefined): string {
  const primeiro = nome?.trim().split(/\s+/)[0];
  return primeiro || 'Ninguém';
}

export type FatiaDeTemperatura = { temperatura: 'quente' | 'morno' | 'frio'; n: number };

/** Quantas pessoas de cada temperatura, do quente ao frio, só as que têm alguma. */
export function temperaturasDoAnuncio(a: AnuncioDaMetaComPessoas): FatiaDeTemperatura[] {
  return (['quente', 'morno', 'frio'] as const)
    .map((temperatura) => ({ temperatura, n: a.pessoas.filter((p) => p.temperatura === temperatura).length }))
    .filter((f) => f.n > 0);
}

/** "1 quente · 2 mornos · 1 frio", ou "ninguém com temperatura". */
export function legendaDasTemperaturas(fatias: readonly FatiaDeTemperatura[]): string {
  if (fatias.length === 0) return 'ninguém com temperatura';
  const palavra: Record<FatiaDeTemperatura['temperatura'], [string, string]> = {
    quente: ['quente', 'quentes'],
    morno: ['morno', 'mornos'],
    frio: ['frio', 'frios'],
  };
  return fatias.map((f) => `${f.n} ${palavra[f.temperatura][f.n === 1 ? 0 : 1]}`).join(' · ');
}
