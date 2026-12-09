import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { requireRole } from '@/lib/auth/session';
import { EMPRESA } from '@/lib/empresa';
import { TelaVantagens } from '@/components/anuncios/vantagens/tela-vantagens';

export const metadata: Metadata = { title: 'Vantagens para aprovar' };

/**
 * As vantagens para aprovar (09/12/2026), só na Imova: a lista curta aonde leva o aviso
 * "Vantagem para aprovar" no celular.
 *
 * Na KOMUNE a rota não existe (404), como as irmãs. Só admin e gestor entram: são eles que
 * aprovam, e o banco confere de novo em cada função.
 */
export default async function Pagina() {
  if (!EMPRESA.modulos.anuncios) notFound();
  await requireRole('admin', 'gestor');
  return <TelaVantagens />;
}
