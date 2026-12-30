/**
 * O Assistente Imova (30/12/2026), sem rede: o banco é de mentira, o modelo segue um roteiro, e
 * o resto (máscara, ferramentas, registro em `ai_runs`, conferência da saída) é o de verdade.
 */
import { describe, expect, it } from 'vitest';

import { verificarSemPiiNaConversa } from '@komune/prompts';

import type { LogFields, Logger } from '../lib/log';

import { Apelidos, caber, comNomes, tratarPedidoDoAssistente } from './assistente';
import { bancoFalso, type BancoFalso } from './banco-de-teste';
import { ErroDoModelo, type ClienteDoModelo, type PedidoComFerramentas } from './cliente';
import type { ContextoDaIa } from './execucao';
import { rodarAssistente } from './laco-do-assistente';

const MARINA = {
  lead: 'lead-3fa29c',
  nome: 'Marina C.',
  inteiro: 'Marina Costa',
  temperatura: 'quente',
  resumo: 'Quer terreno em Pipa.',
};
const CONVERSA = '3fa29c00-1111-4222-8333-444455556666';

const linhas: { nivel: string; texto: string; campos: LogFields | undefined }[] = [];
const logger: Logger = (() => {
  const l = (nivel: string) => (texto: string, campos?: LogFields) => void linhas.push({ nivel, texto, campos });
  return { debug: l('debug'), info: l('info'), warn: l('warn'), error: l('error'), child: () => logger } as unknown as Logger;
})();

const USO = { entrada: 100, saida: 20, escritaDeCache: 0, leituraDeCache: 0 };

/** Uma volta do modelo: as ferramentas que ele chama, ou a resposta final. */
type Volta = { chama: [nome: string, entrada: Record<string, unknown>][] } | { fala: string; cartao?: string; leads?: unknown[] };

function modeloComRoteiro(roteiro: readonly Volta[]): ClienteDoModelo & { readonly pedidos: PedidoComFerramentas[] } {
  const pedidos: PedidoComFerramentas[] = [];
  return {
    pedidos,
    conversar: () => Promise.reject(new Error('o assistente não usa conversar')),
    conversarComFerramentas: (pedido) => {
      pedidos.push({ ...pedido, turnos: [...pedido.turnos] });
      const v = roteiro[pedidos.length - 1];
      if (v === undefined) return Promise.reject(new Error('o roteiro acabou'));
      if ('fala' in v) {
        const json = { cartao: 'nenhum', leads: [], ...v };
        return Promise.resolve({ tipo: 'final', json, uso: USO, modelo: pedido.modelo, paradaPor: 'end_turn' });
      }
      const chamadas = v.chama.map(([nome, entrada], n) => ({ id: `t${pedidos.length}-${n}`, nome, entrada }));
      return Promise.resolve({
        tipo: 'ferramentas',
        chamadas,
        conteudo: chamadas.map((c) => ({ type: 'tool_use', id: c.id, name: c.nome, input: c.entrada })),
        uso: USO,
        modelo: pedido.modelo,
        paradaPor: 'tool_use',
      });
    },
  };
}

function cenario(opcoes: {
  pedido: string;
  roteiro?: readonly Volta[];
  aberta?: { lead: string; nome: string; inteiro: string } | null;
  historico?: { quem: 'admin' | 'assistente'; texto: string }[];
  situacao?: string;
  modelo?: ClienteDoModelo;
  empresa?: string;
  freio?: boolean;
  recusar?: string;
  ferramentas?: Record<string, (args: Record<string, unknown>) => Record<string, unknown>>;
}): { contexto: ContextoDaIa; banco: BancoFalso; modelo: ReturnType<typeof modeloComRoteiro> } {
  const modelo = modeloComRoteiro(opcoes.roteiro ?? [{ fala: 'Pronto.' }]);
  let recusas = opcoes.recusar === undefined ? 0 : 1;
  const banco = bancoFalso(
    { ai_runs: [], tasks: [], app_settings: [] },
    {
      rpcs: {
        assistente_pedido: () => ({
          existe: true,
          ler: (opcoes.situacao ?? 'na_fila') === 'na_fila',
          situacao: opcoes.situacao ?? 'pensando',
          pedido: opcoes.pedido,
          admin: 'Ana',
          agora: 'quarta, 30 dez 2026 às 14h20',
          aberta: opcoes.aberta ?? null,
          historico: opcoes.historico ?? [],
        }),
        ia_pode_gastar: () => (opcoes.freio === true ? { pode: false, motivo: 'orcamento_na_linha_de_alerta' } : { pode: true }),
        assistente_ferramenta: (a) => {
          const nome = String(a.p_nome);
          const de = opcoes.ferramentas?.[nome];
          if (de) return de(a.p_args as Record<string, unknown>);
          if (nome === 'buscar_leads') return { total: 1, leads: [MARINA] };
          if (nome.startsWith('preparar_')) return { ok: true, aviso: 'O cartão aparece com a sua resposta.' };
          return {
            ...MARINA,
            mensagens: [{ quem: 'cliente', quando: '29 dez 2026 às 15h02', texto: 'Meu número é (84) 99988-0011. O terreno sai por 90 mil?' }],
          };
        },
        assistente_responder: () => {
          if (recusas > 0) {
            recusas -= 1;
            return { ok: false, motivo: opcoes.recusar };
          }
          return { ok: true };
        },
        assistente_falhar: () => true,
      },
    },
  );
  return {
    banco,
    modelo,
    contexto: { cliente: banco.cliente, modelo: opcoes.modelo ?? modelo, logger, empresa: opcoes.empresa ?? 'imova' },
  };
}

const respostas = (b: BancoFalso) =>
  b.chamadasDeRpc.filter((c) => c.nome === 'assistente_responder').map((c) => c.argumentos.p_saida as Record<string, unknown>);
const falhas = (b: BancoFalso) =>
  b.chamadasDeRpc.filter((c) => c.nome === 'assistente_falhar').map((c) => c.argumentos.p_motivo);
const chamadasDe = (b: BancoFalso, nome: string) =>
  b.chamadasDeRpc
    .filter((c) => c.nome === 'assistente_ferramenta' && c.argumentos.p_nome === nome)
    .map((c) => c.argumentos.p_args as Record<string, unknown>);

describe('o pedido vira resposta', () => {
  it('procura, lê, prepara a mensagem e responde; cada ida fica em ai_runs', async () => {
    const { contexto, banco, modelo } = cenario({
      pedido: 'pergunta para a Marina se ela decidiu sobre o terreno',
      roteiro: [
        { chama: [['buscar_leads', { nome: 'Marina' }]] },
        { chama: [['ler_conversa', { lead: MARINA.lead }]] },
        { chama: [['preparar_mensagem', { lead: MARINA.lead, mensagem: 'Oi, Marina! Você decidiu sobre o terreno?' }]] },
        { fala: 'A mensagem para a Marina C. (lead-3fa29c) está pronta.' },
      ],
    });
    const r = await tratarPedidoDoAssistente(contexto, { pedido: 7, chave: 'pedido:7' });
    expect(r.feito).toBe(true);
    expect(chamadasDe(banco, 'preparar_mensagem')).toEqual([
      { lead: MARINA.lead, mensagem: 'Oi, Marina! Você decidiu sobre o terreno?', avisos: [] },
    ]);
    // O modelo leu "Marina C."; o admin lê "Marina Costa", e nunca o código.
    expect(respostas(banco)).toEqual([{ fala: 'A mensagem para a Marina Costa está pronta.', cartao: 'nenhum', leads: [] }]);
    expect(JSON.stringify(modelo.pedidos)).not.toContain('Marina Costa');
    expect(banco.tabelas.ai_runs).toHaveLength(4);
    expect(banco.tabelas.ai_runs?.every((l) => l.purpose === 'assistant')).toBe(true);
  });

  it('nada que muda alguma coisa sai do robô: ele só chama as ferramentas do pedido', async () => {
    const { contexto, banco } = cenario({
      pedido: 'marca a visita e muda a etapa',
      roteiro: [
        { chama: [['preparar_visita', { lead: MARINA.lead, quando: '2027-01-04 08:00' }], ['preparar_etapa', { lead: MARINA.lead, etapa: 'Visita marcada' }]] },
        { fala: 'Está pronto para você conferir.' },
      ],
    });
    await tratarPedidoDoAssistente(contexto, { pedido: 7 });
    expect(new Set(banco.chamadasDeRpc.map((c) => c.nome))).toEqual(
      new Set(['assistente_pedido', 'ia_pode_gastar', 'assistente_ferramenta', 'assistente_responder']),
    );
  });

  it('telefone não vai ao modelo, e volta inteiro para a ferramenta', async () => {
    const { contexto, banco, modelo } = cenario({
      pedido: 'manda mensagem para o (84) 99988-0011',
      roteiro: [
        { chama: [['buscar_leads', { nome: '[[TELEFONE_1]]' }]] },
        { chama: [['ler_conversa', { lead: MARINA.lead }]] },
        { fala: 'O número [[TELEFONE_1]] é da Marina C.' },
      ],
    });
    await tratarPedidoDoAssistente(contexto, { pedido: 7 });
    expect(JSON.stringify(modelo.pedidos)).not.toMatch(/99988/);
    expect(chamadasDe(banco, 'buscar_leads')).toEqual([{ nome: '(84) 99988-0011' }]);
    expect(respostas(banco)[0]?.fala).toBe('O número (84) 99988-0011 é da Marina Costa.');
  });

  it('número que não estava no que ela leu acende o aviso; código do lead não chega ao cliente', async () => {
    const { contexto, banco } = cenario({
      pedido: 'manda o preço',
      roteiro: [
        { chama: [['ler_conversa', { lead: MARINA.lead }]] },
        {
          chama: [
            ['preparar_mensagem', { lead: MARINA.lead, mensagem: 'Sai por R$ 80 mil.' }],
            ['preparar_mensagem', { lead: MARINA.lead, mensagem: 'Oi (lead-3fa29c)! Sai por R$ 90 mil.' }],
          ],
        },
        { fala: 'Pronto.' },
      ],
    });
    await tratarPedidoDoAssistente(contexto, { pedido: 7 });
    expect(chamadasDe(banco, 'preparar_mensagem')).toMatchObject([
      { avisos: ['numero_sem_origem'] },
      { mensagem: 'Oi! Sai por R$ 90 mil.', avisos: [] },
    ]);
  });

  it('nas consultas, id de cliente vira o código dele, outro id vira apelido, e os dois voltam', async () => {
    const outro = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
    const { contexto, banco, modelo } = cenario({
      pedido: 'quantas visitas temos?',
      roteiro: [
        { chama: [['ler_tabela', { nome: 'tasks' }]] },
        { chama: [['ler_tabela', { nome: 'anuncios', filtros: { id: 'id-aaaaaaaa' } }]] },
        { fala: 'Uma, da Marina C., 4 de janeiro.' },
      ],
      ferramentas: {
        ler_tabela: () => ({
          total: 1,
          linhas: [{ conversation_id: CONVERSA, imovel: outro, due_at: '2027-01-04T11:00:00+00:00', obs: null }],
          apelidos: { [CONVERSA]: { lead: MARINA.lead, nome: MARINA.nome, inteiro: MARINA.inteiro } },
        }),
      },
    });
    await tratarPedidoDoAssistente(contexto, { pedido: 7 });
    const visto = JSON.stringify(modelo.pedidos[1]?.turnos);
    expect(visto).toContain('lead-3fa29c');
    expect(visto).toContain('id-aaaaaaaa');
    expect(visto).toContain('4 jan 2027 às 08h00');
    expect(visto).not.toMatch(/3fa29c00-1111|bbbb-4ccc|apelidos|Marina Costa/);
    expect(chamadasDe(banco, 'ler_tabela')[1]).toEqual({ nome: 'anuncios', filtros: { id: outro } });
    expect(respostas(banco)[0]?.fala).toBe('Uma, da Marina Costa, 4 de janeiro.');
  });

  it('a ferramenta recusou: o modelo recebe o motivo e pode consertar', async () => {
    const { contexto, modelo } = cenario({
      pedido: 'marca a visita no sábado',
      roteiro: [{ chama: [['preparar_visita', { lead: MARINA.lead, quando: '2027-01-02 08:00' }]] }, { fala: 'Sábado não dá.' }],
      ferramentas: { preparar_visita: () => ({ erro: 'Visita só em dia útil.' }) },
    });
    expect((await tratarPedidoDoAssistente(contexto, { pedido: 7 })).feito).toBe(true);
    expect(JSON.stringify(modelo.pedidos[1]?.turnos)).toContain('Visita só em dia útil.');
  });
});

describe('quando dá errado', () => {
  it('o robô caiu no meio: encerra, sem pagar outra chamada', async () => {
    const { contexto, banco, modelo } = cenario({ pedido: 'x', situacao: 'pensando' });
    await tratarPedidoDoAssistente(contexto, { pedido: 7 });
    expect(falhas(banco)).toEqual(['interrompido']);
    expect(modelo.pedidos).toHaveLength(0);
  });

  it('já respondido: não mexe', async () => {
    const { contexto, banco } = cenario({ pedido: 'x', situacao: 'pronto' });
    await tratarPedidoDoAssistente(contexto, { pedido: 7 });
    expect(falhas(banco)).toEqual([]);
    expect(respostas(banco)).toEqual([]);
  });

  it('o admin tocou em Parar: a próxima ida ao modelo não sai', async () => {
    const { contexto, banco, modelo } = cenario({
      pedido: 'Quem está quente?',
      roteiro: [{ chama: [['buscar_leads', {}]] }, { fala: 'não devia chegar aqui' }],
      ferramentas: { buscar_leads: () => ({ erro: 'O administrador mandou parar.', parado: true }) },
    });
    await tratarPedidoDoAssistente(contexto, { pedido: 7 });
    expect(modelo.pedidos).toHaveLength(1);
    expect(falhas(banco)).toEqual(['parado']);
  });

  it('sem orçamento: nenhuma chamada, e o admin sabe por quê', async () => {
    const { contexto, banco, modelo } = cenario({ pedido: 'Quem está quente?', freio: true });
    await tratarPedidoDoAssistente(contexto, { pedido: 7 });
    expect(modelo.pedidos).toHaveLength(0);
    expect(falhas(banco)).toEqual(['orcamento']);
  });

  it('a API fora do ar não derruba nada', async () => {
    const modelo: ClienteDoModelo = {
      conversar: () => Promise.reject(new Error('não usa')),
      conversarComFerramentas: () => Promise.reject(new ErroDoModelo('529', 529, true)),
    };
    const { contexto, banco } = cenario({ pedido: 'Quem está quente?', modelo });
    expect(await tratarPedidoDoAssistente(contexto, { pedido: 7 })).toEqual({ feito: false, motivo: 'fora_do_ar' });
    expect(falhas(banco)).toEqual(['fora_do_ar']);
  });

  it('o banco recusou a resposta: o admin recebe uma frase, e não silêncio', async () => {
    const { contexto, banco } = cenario({ pedido: 'x', recusar: 'sem_resposta' });
    expect((await tratarPedidoDoAssistente(contexto, { pedido: 7 })).feito).toBe(true);
    expect(respostas(banco)[1]).toMatchObject({ cartao: 'nenhum' });
  });

  it('fora da Imova não faz nada', async () => {
    const { contexto, banco } = cenario({ pedido: 'x', empresa: 'komune' });
    await tratarPedidoDoAssistente(contexto, { pedido: 7 });
    expect(banco.chamadasDeRpc).toEqual([]);
  });

  it('o log não leva nome, telefone nem texto', () => {
    expect(JSON.stringify(linhas)).not.toMatch(/Marina|99988|terreno/i);
  });
});

describe('as peças', () => {
  it('o código do lead nunca aparece para o admin; nome curto repetido fica curto', () => {
    const nomes = new Map([
      ['lead-3fa29c', { curto: 'Marina C.', inteiro: 'Marina Costa' }],
      ['lead-91be04', { curto: 'Marcelo A.', inteiro: 'Marcelo Andrade' }],
      ['lead-0c77de', { curto: 'Marcelo A.', inteiro: 'Marcelo Alves' }],
    ]);
    expect(comNomes('A Marina C. (lead-3fa29c) respondeu.', nomes)).toBe('A Marina Costa respondeu.');
    expect(comNomes('Escrevi para a Marina C.\n- **Marina C.** quer ver. É da Marina C. Ela volta.', nomes)).toBe(
      'Escrevi para a Marina Costa.\n- **Marina Costa** quer ver. É da Marina Costa. Ela volta.',
    );
    expect(comNomes('lead-3fa29c e lead-000000', nomes)).toBe('Marina Costa e este lead');
    expect(comNomes('O Marcelo A. sumiu.', nomes)).toBe('O Marcelo A. sumiu.');
  });

  it('resultado grande demais perde linhas, continua JSON e diz que cortou', () => {
    const texto = caber({ total: 500, linhas: Array.from({ length: 500 }, (_, n) => ({ n, t: 'x'.repeat(90) })) }, 5000);
    expect(texto.length).toBeLessThanOrEqual(5000);
    const lido = JSON.parse(texto) as { total: number; linhas: unknown[]; cortado: string };
    expect(lido.total).toBe(500);
    expect(lido.cortado).toContain(`vieram só ${lido.linhas.length} de 500`);
  });

  it('apelido que ninguém deu volta como veio', () => {
    expect(new Apelidos().devolver('id-00000000')).toBe('id-00000000');
  });

  it('o resultado com datas passa pela trava de dados pessoais', () => {
    // Em número ("24/12/2026 12h06") eram dez dígitos, e a busca inteira era barrada (30/12/2026).
    expect(verificarSemPiiNaConversa('{"ultima_nossa":"24 dez 2026 às 12h06","ultima_do_cliente":"24 dez 2026 às 11h59"}')).toEqual([]);
  });
});

describe('o laço', () => {
  it('conclui o pedido na fila dele, e fila fora do ar não sobe erro', async () => {
    const { contexto, banco } = cenario({ pedido: 'Quem está quente?' });
    const cheia = [{ msg_id: 5, entregas: 1, enfileirada_em: '', mensagem: { pedido: 7, chave: 'pedido:7' } }];
    const feitas: Record<string, unknown>[] = [];
    const cliente = {
      ...banco.cliente,
      rpc: (nome: string, args: Record<string, unknown>) => {
        if (nome === 'esteira_fila_ler') return Promise.resolve({ data: cheia.splice(0), error: null });
        if (nome === 'esteira_fila_concluir') {
          feitas.push(args);
          return Promise.resolve({ data: true, error: null });
        }
        return banco.cliente.rpc(nome, args);
      },
    } as unknown as typeof banco.cliente;
    const r = await rodarAssistente({ contexto, cliente, logger, umaVez: true, parada: new AbortController().signal });
    expect(r.tratados).toBe(1);
    expect(feitas).toEqual([{ p_queue: 'assistente_jobs', p_msg_id: 5, p_key: 'pedido:7' }]);

    const caido = { rpc: () => Promise.resolve({ data: null, error: { message: 'fora do ar' } }) } as unknown as typeof banco.cliente;
    await expect(
      rodarAssistente({ contexto, cliente: caido, logger, umaVez: true, parada: new AbortController().signal }),
    ).resolves.toEqual({ tratados: 0, custoUsd: 0 });
  });
});
