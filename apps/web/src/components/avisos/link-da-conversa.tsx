'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback } from 'react';

import { alvoDoCaminho } from '@/components/decisoes/decisoes-da-ia';

import { useAvisos } from './provedor-avisos';

/**
 * Abre a conversa do aviso. Com a tela de Conversas já aberta, quem abre é ela (28/12/2026):
 * mudar só o endereço não troca a conversa. Das outras telas, navega.
 */
export function useAbrirConversa(): (caminho: string) => void {
  const roteador = useRouter();
  const { abrirConversa } = useAvisos();
  return useCallback(
    (caminho: string) => {
      const alvo = alvoDoCaminho(caminho);
      if (alvo === null) roteador.push(caminho);
      else abrirConversa(alvo);
    },
    [roteador, abrirConversa],
  );
}

/**
 * O link para a conversa dentro de um aviso. Nasceu no aviso de decisão; desde 29/12/2026 vale
 * também para o de visita e o da nota, em que o link comum deixava a conversa anterior aberta.
 */
export function LinkDaConversa({
  caminho,
  ...resto
}: { caminho: string } & Omit<React.ComponentProps<typeof Link>, 'href' | 'onClick'>) {
  const abrirConversa = useAbrirConversa();
  return (
    <Link
      href={caminho}
      onClick={(e) => {
        // Abrir em outra aba (Cmd, Ctrl, Shift) segue do navegador.
        if (e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        abrirConversa(caminho);
      }}
      {...resto}
    />
  );
}
