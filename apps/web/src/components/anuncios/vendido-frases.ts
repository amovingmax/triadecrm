import type { Negocio } from './tipos';

/** O nome da marca, pelo negócio do anúncio (22/12/2026). */
export function rotuloDoVendido(negocio: Negocio): string {
  if (negocio === 'venda') return 'Vendido';
  if (negocio === 'aluguel') return 'Alugado';
  return 'Vendido ou alugado';
}

/**
 * O que a tela diz depois de marcar um imóvel como vendido ou alugado (22/12/2026).
 * `sugestoes` = quantos clientes da base estavam sugeridos para ele.
 */
export function fraseDoVendido(sugestoes: number | undefined, tirouDoAr: boolean): string {
  const n = sugestoes ?? 0;
  const partes = [
    n === 0
      ? 'Ele não será mais sugerido a ninguém.'
      : n === 1
        ? '1 cliente sugerido para ele saiu das listas.'
        : `${n} clientes sugeridos para ele saíram das listas.`,
  ];
  if (tirouDoAr) partes.push('Sai do portal na próxima leitura do Grupo OLX (a cada 12 horas).');
  return partes.join(' ');
}
