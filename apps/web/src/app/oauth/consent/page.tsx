import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

import { getSession } from '@/lib/auth/session';

import { TelaConsentimento } from './tela-consentimento';

export const metadata: Metadata = {
  title: 'Conectar o Claude',
};

type Props = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/**
 * O Claude entra pelo login (16/12/2026). O servidor OAuth 2.1 do Supabase Auth
 * manda a pessoa para cá (`authorization_url_path` do projeto) com o
 * `authorization_id` do pedido. Sem sessão, o proxy já levou ao /login com a
 * volta para esta mesma página; esta conferência é a segunda camada.
 *
 * Fica fora da área do app (sem menu): é uma pergunta só, e quem chega vem do Claude.
 */
export default async function PaginaConsentimento({ searchParams }: Props) {
  const params = await searchParams;
  const id = typeof params.authorization_id === 'string' ? params.authorization_id : '';
  if (!(await getSession())) {
    redirect(
      `/login?next=${encodeURIComponent(`/oauth/consent?authorization_id=${encodeURIComponent(id)}`)}`,
    );
  }
  return <TelaConsentimento authorizationId={id} />;
}
