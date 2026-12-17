/**
 * "Devolvido à Meta" na tela Anúncios da Meta (17/12/2026).
 *
 * O banco (`meta_conversoes_resumo`) conta, de cada anúncio, quem marcou visita e
 * quem fechou, e em que pé está o aviso à Meta; aqui só se põe em palavras: a
 * faixa do alto (a chave e o que precisa de atenção) e a linha de cada cartão.
 */
import type { ConversoesDaMeta, ConversoesDoAnuncio } from '@/components/relatorios/dados-vende';
import { contar, diaMes } from '@/components/relatorios/formatos-vende';

export type FaixaDoDevolvido = {
  titulo: string;
  texto: string;
  /** O que pede gente: a Meta recusou ou algo venceu sem sair. */
  alerta: string | null;
  tom: 'desligado' | 'ligado' | 'alerta';
};

const EVENTO: Record<string, string> = { QualifiedLead: 'visita marcada', Purchase: 'negócio fechado' };

function somar(r: ConversoesDaMeta, campo: keyof Omit<ConversoesDoAnuncio, 'anuncio_id'>): number {
  return r.anuncios.reduce((t, a) => t + (Number(a[campo]) || 0), 0);
}

/** A faixa do alto da tela. */
export function faixaDoDevolvido(r: ConversoesDaMeta): FaixaDoDevolvido {
  const visitas = somar(r, 'visitas');
  const fechados = somar(r, 'fechados');
  const naFila = somar(r, 'na_fila');
  const enviados = somar(r, 'enviados');
  const vencidos = somar(r, 'vencidos');
  const eventos = `${contar(visitas, 'visita marcada', 'visitas marcadas')} e ${contar(fechados, 'negócio fechado', 'negócios fechados')}`;

  const avisos: string[] = [];
  if (r.ultima_recusa) {
    const quando = r.ultima_recusa.em ? ` em ${diaMes(r.ultima_recusa.em)}` : '';
    const evento = EVENTO[r.ultima_recusa.evento] ?? r.ultima_recusa.evento;
    const motivo = r.ultima_recusa.motivo ? `: “${r.ultima_recusa.motivo}”` : '';
    avisos.push(`A Meta recusou o aviso de ${evento}${quando}${motivo}.`);
  }
  if (vencidos > 0) {
    avisos.push(
      `${contar(vencidos, 'aviso passou', 'avisos passaram')} de 7 dias sem sair e a Meta não aceita mais.`,
    );
  }
  const alerta = avisos.length > 0 ? avisos.join(' ') : null;

  if (!r.ligado || !r.pronto) {
    const guardados =
      naFila > 0
        ? `${contar(naFila, 'aviso guardado', 'avisos guardados')} para mandar (o que passar de 7 dias não vai mais).`
        : 'Quando alguém que veio por anúncio marcar visita ou fechar negócio, o aviso fica guardado para mandar.';
    return {
      titulo: 'Devolver à Meta: desligado',
      texto: `O CRM separa quem veio por anúncio e marcou visita ou fechou negócio, mas ainda não avisa a Meta: falta ligar a chave da Meta. ${guardados}`,
      alerta,
      tom: alerta ? 'alerta' : 'desligado',
    };
  }

  const teste = r.em_teste
    ? ' Em teste: os avisos aparecem só em “Testar eventos” do Gerenciador de Eventos e não contam para os anúncios.'
    : '';
  const fila = naFila > 0 ? ` ${contar(naFila, 'aviso saindo', 'avisos saindo')} agora.` : '';
  return {
    titulo: 'Devolver à Meta: ligado',
    texto:
      visitas + fechados === 0
        ? `A Meta fica sabendo quem veio por anúncio e marcou visita ou fechou negócio. Ainda ninguém chegou lá.${teste}`
        : `A Meta fica sabendo quem veio por anúncio e marcou visita ou fechou negócio: ${eventos}, ${contar(enviados, 'aceito', 'aceitos')} pela Meta.${fila}${teste}`,
    alerta,
    tom: alerta ? 'alerta' : 'ligado',
  };
}

/** A linha do cartão: "1 visita marcada e 1 negócio fechado · 1 esperando". Nulo sem nada. */
export function devolvidoDoAnuncio(c: ConversoesDoAnuncio | null | undefined): string | null {
  if (!c || c.visitas + c.fechados === 0) return null;
  const partes = [
    c.visitas > 0 ? contar(c.visitas, 'visita marcada', 'visitas marcadas') : null,
    c.fechados > 0 ? contar(c.fechados, 'negócio fechado', 'negócios fechados') : null,
  ].filter(Boolean);
  const estado = [
    c.na_fila > 0 ? contar(c.na_fila, 'esperando', 'esperando') : null,
    c.recusados > 0 ? contar(c.recusados, 'recusado', 'recusados') : null,
    c.vencidos > 0 ? contar(c.vencidos, 'vencido', 'vencidos') : null,
  ].filter(Boolean);
  if (estado.length === 0 && c.enviados === c.visitas + c.fechados) estado.push('aceitos pela Meta');
  return [partes.join(' e '), ...estado].join(' · ');
}
