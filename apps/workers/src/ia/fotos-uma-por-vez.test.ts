/**
 * As fotos, uma conversa por vez (30/11/2026): com vários clientes atendidos juntos
 * (`escala.ts`), abrir as fotos é o que mais pesa na memória do worker.
 */
import { expect, it, vi } from 'vitest';

import type { ContextoDaIa } from './execucao';
import { reconhecerFotosDaConversa } from './fotos-dos-anuncios';

function montar(comFoto: readonly string[]) {
  const eventos: string[] = [];
  const portas: { soltar: () => void; quebrar: (erro: Error) => void }[] = [];
  const contexto = {
    empresa: 'imova',
    logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    cliente: {
      rpc: async (nome: string, argumentos: Record<string, unknown>) => {
        if (nome === 'ia_fotos_do_cliente') {
          const conversa = String(argumentos.p_conversation_id);
          eventos.push(`perguntou ${conversa}`);
          return {
            data: comFoto.includes(conversa) ? [{ message_id: conversa, media_path: 'x', legenda: null }] : [],
            error: null,
          };
        }
        if (nome === 'ia_fotos_sem_impressao') {
          // O começo do trabalho pesado: fica parado até o teste soltar.
          eventos.push('abriu');
          await new Promise<void>((resolva, rejeite) => portas.push({ soltar: resolva, quebrar: rejeite }));
          return { data: [], error: null };
        }
        return { data: nome === 'ia_fotos_de_referencia' ? [] : null, error: null };
      },
      // A foto não baixa: basta para o reconhecimento terminar sem chamar o modelo.
      storage: { from: () => ({ download: async () => ({ data: null, error: new Error('sem foto') }) }) },
    },
  } as unknown as ContextoDaIa;
  const reconhecer = (conversa: string) =>
    reconhecerFotosDaConversa(contexto, conversa, 'lead', {} as never, {} as never, []);
  return { reconhecer, eventos, portas };
}

it('duas conversas com foto: a segunda espera a primeira', async () => {
  const t = montar(['ana', 'bia']);
  const ana = t.reconhecer('ana');
  const bia = t.reconhecer('bia');
  await vi.waitFor(() => expect(t.portas).toHaveLength(1));
  await new Promise((r) => setTimeout(r, 20));
  expect(t.eventos).toEqual(['perguntou ana', 'perguntou bia', 'abriu']);
  t.portas[0]!.soltar();
  await ana;
  await vi.waitFor(() => expect(t.portas).toHaveLength(2));
  t.portas[1]!.soltar();
  await expect(bia).resolves.toMatchObject({ vistas: 1 });
});

it('quem só mandou texto não espera as fotos dos outros', async () => {
  const t = montar(['ana']);
  const ana = t.reconhecer('ana');
  await vi.waitFor(() => expect(t.portas).toHaveLength(1));
  await expect(t.reconhecer('caio')).resolves.toMatchObject({ vistas: 0 });
  t.portas[0]!.soltar();
  await ana;
});

it('erro numa conversa solta a vez da próxima', async () => {
  const t = montar(['ana', 'bia']);
  const ana = t.reconhecer('ana');
  const bia = t.reconhecer('bia');
  await vi.waitFor(() => expect(t.portas).toHaveLength(1));
  t.portas[0]!.quebrar(new Error('banco fora'));
  await expect(ana).resolves.toMatchObject({ vistas: 0 });
  await vi.waitFor(() => expect(t.portas).toHaveLength(2));
  t.portas[1]!.soltar();
  await expect(bia).resolves.toMatchObject({ vistas: 1 });
});
