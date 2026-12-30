/**
 * O Assistente Imova (30/12/2026), sem rede: o banco é de mentira, o modelo é o dublê, e o
 * resto (máscara, ferramentas, registro em `ai_runs`, conferência da saída) é o de verdade.
 */
import { describe, expect, it } from 'vitest';

import { verificarSemPiiNaConversa } from '@komune/prompts';

import type { LogFields, Logger } from '../lib/log';

import { saidaParaOBanco, semCodigoDeLead, tratarPedidoDoAssistente } from './assistente';
import { bancoFalso, type BancoFalso } from './banco-de-teste';
import { ErroDoModelo, type ClienteDoModelo, type PedidoComFerramentas } from './cliente';
import { voltaDoAssistente } from './duble-do-assistente';
import { pedidoComFerramentasDoCorpo } from './duble-servidor';
import type { ContextoDaIa } from './execucao';
import { rodarAssistente } from './laco-do-assistente';

const MARINA = { lead: 'lead-3fa29c', nome: 'Marina C.', temperatura: 'quente', resumo: 'Quer terreno em Pipa.' };
const MARCELOS = [
  { lead: 'lead-91be04', nome: 'Marcelo A.', resumo: 'Terreno em Pipa.' },
  { lead: 'lead-0c77de', nome: 'Marcelo L.', resumo: 'Sala comercial.' },
];

const linhas: { nivel: string; texto: string; campos: LogFields | undefined }[] = [];
const logger: Logger = (() => {
  const l = (nivel: string) => (texto: string, campos?: LogFields) => void linhas.push({ nivel, texto, campos });
  return { debug: l('debug'), info: l('info'), warn: l('warn'), error: l('error'), child: () => logger } as unknown as Logger;
})();

const USO = { entrada: 100, saida: 20, escritaDeCache: 0, leituraDeCache: 0 };

function modeloSimulado(): ClienteDoModelo & { readonly pedidos: PedidoComFerramentas[] } {
  const pedidos: PedidoComFerramentas[] = [];
  return {
    pedidos,
    conversar: () => Promise.reject(new Error('o assistente não usa conversar')),
    conversarComFerramentas: (pedido) => {
      pedidos.push({ ...pedido, turnos: [...pedido.turnos] });
      const v = voltaDoAssistente(pedido);
      if (v.tipo === 'final') {
        return Promise.resolve({ tipo: 'final', json: v.json, uso: USO, modelo: pedido.modelo, paradaPor: 'end_turn' });
      }
      const id = `t${pedidos.length}`;
      return Promise.resolve({
        tipo: 'ferramentas',
        chamadas: [{ id, ...v.chamada }],
        conteudo: [{ type: 'tool_use', id, name: v.chamada.nome, input: v.chamada.entrada }],
        uso: USO,
        modelo: pedido.modelo,
        paradaPor: 'tool_use',
      });
    },
  };
}

function cenario(opcoes: {
  pedido: string;
  aberta?: { lead: string; nome: string } | null;
  historico?: { quem: 'admin' | 'assistente'; texto: string }[];
  situacao?: string;
  modelo?: ClienteDoModelo;
  empresa?: string;
  freio?: boolean;
  recusar?: string;
}): { contexto: ContextoDaIa; banco: BancoFalso; modelo: ReturnType<typeof modeloSimulado> } {
  const modelo = modeloSimulado();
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
          agora: '30 dez 2026 às 14h20',
          aberta: opcoes.aberta ?? null,
          historico: opcoes.historico ?? [],
        }),
        ia_pode_gastar: () => (opcoes.freio === true ? { pode: false, motivo: 'orcamento_na_linha_de_alerta' } : { pode: true }),
        assistente_ferramenta: (a) => {
          const args = a.p_args as Record<string, unknown>;
          if (a.p_nome === 'buscar_leads') {
            const nome = String(args.nome ?? '').toLowerCase();
            const achados =
              nome.includes('marcelo') ? MARCELOS : nome.includes('marina') || nome.includes('99988') || nome === '' ? [MARINA] : [];
            return { total: achados.length, leads: achados };
          }
          return {
            ...MARINA,
            imoveis: ['Terreno perto da praia'],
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

describe('o pedido vira resposta', () => {
  it('mensagem para um lead: procura, lê a conversa e devolve o rascunho', async () => {
    const { contexto, banco, modelo } = cenario({ pedido: 'pergunta para a Marina se ela decidiu sobre o terreno' });
    const r = await tratarPedidoDoAssistente(contexto, { pedido: 7, chave: 'pedido:7' });
    expect(r.feito).toBe(true);
    expect(respostas(banco)).toEqual([
      {
        fala: 'O texto para Marina está pronto. Confira antes de enviar.',
        cartao: 'mensagem',
        lead: MARINA.lead,
        mensagem: 'Oi, Marina! Você decidiu sobre o terreno?',
        avisos: [],
        leads: [],
      },
    ]);
    expect(modelo.pedidos).toHaveLength(3);
    expect(banco.tabelas.ai_runs).toHaveLength(3);
    expect(banco.tabelas.ai_runs?.every((l) => l.purpose === 'assistant')).toBe(true);
  });

  it('telefone não vai ao modelo, e volta inteiro para a ferramenta e para o admin', async () => {
    const { contexto, banco, modelo } = cenario({ pedido: 'manda mensagem para o (84) 99988-0011' });
    await tratarPedidoDoAssistente(contexto, { pedido: 7 });
    expect(JSON.stringify(modelo.pedidos)).not.toMatch(/99988/);
    const busca = banco.chamadasDeRpc.find((c) => c.nome === 'assistente_ferramenta');
    expect(JSON.stringify(busca?.argumentos.p_args)).toContain('99988-0011');
  });

  it('o resultado com datas passa pela trava de dados pessoais', () => {
    // Em número ("24/12/2026 12h06") eram dez dígitos, e a busca inteira era barrada (30/12/2026).
    expect(verificarSemPiiNaConversa('{"ultima_nossa":"24 dez 2026 às 12h06","ultima_do_cliente":"24 dez 2026 às 11h59"}')).toEqual([]);
  });

  it('dois com o mesmo nome: pergunta qual; escolhido, segue o pedido de antes', async () => {
    const um = cenario({ pedido: 'manda um bom dia para o Marcelo' });
    await tratarPedidoDoAssistente(um.contexto, { pedido: 7 });
    expect(respostas(um.banco)[0]).toMatchObject({ cartao: 'escolha', leads: [{ lead: 'lead-91be04' }, { lead: 'lead-0c77de' }] });

    const dois = cenario({
      pedido: 'Marcelo Andrade',
      aberta: { lead: 'lead-91be04', nome: 'Marcelo A.' },
      historico: [
        { quem: 'admin', texto: 'manda um bom dia para o Marcelo' },
        { quem: 'assistente', texto: 'Achei 2 com esse nome. Qual deles?' },
        { quem: 'assistente', texto: '[cartão: qual deles?] lead-91be04 (Marcelo A.), lead-0c77de (Marcelo L.)' },
      ],
    });
    await tratarPedidoDoAssistente(dois.contexto, { pedido: 8 });
    expect(respostas(dois.banco)[0]).toMatchObject({ cartao: 'mensagem' });
  });

  it('muda o texto do último cartão', async () => {
    const { contexto, banco } = cenario({
      pedido: 'deixa mais curto',
      historico: [{ quem: 'assistente', texto: '[cartão: mensagem para lead-3fa29c (Marina C.), rascunho] Oi, Marina! Tudo bem? Uma. Outra.' }],
    });
    await tratarPedidoDoAssistente(contexto, { pedido: 7 });
    expect(respostas(banco)[0]).toMatchObject({ cartao: 'mensagem', lead: MARINA.lead, mensagem: 'Oi, Marina! Tudo bem?' });
  });

  it('pergunta sobre os leads vira lista; o que ainda não dá, uma frase', async () => {
    const lista = cenario({ pedido: 'Quem está quente hoje?' });
    await tratarPedidoDoAssistente(lista.contexto, { pedido: 7 });
    expect(respostas(lista.banco)[0]).toMatchObject({ cartao: 'lista', fala: 'Achei 1 lead: quente.' });
    const lote = cenario({ pedido: 'manda mensagem para todos os quentes' });
    await tratarPedidoDoAssistente(lote.contexto, { pedido: 7 });
    expect(respostas(lote.banco)[0]).toMatchObject({ cartao: 'nenhum' });
    expect(String(respostas(lote.banco)[0]?.fala)).toContain('Lotes');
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

  it('o banco recusou o cartão: o admin recebe uma frase, e não silêncio', async () => {
    const { contexto, banco } = cenario({ pedido: 'pergunta para a Marina se ela decidiu', recusar: 'lead_desconhecido' });
    expect((await tratarPedidoDoAssistente(contexto, { pedido: 7 })).feito).toBe(true);
    expect(respostas(banco)[1]).toMatchObject({ cartao: 'nenhum' });
  });

  it('fora da Imova não faz nada', async () => {
    const { contexto, banco } = cenario({ pedido: 'x', empresa: 'komune' });
    await tratarPedidoDoAssistente(contexto, { pedido: 7 });
    expect(banco.chamadasDeRpc).toEqual([]);
  });

  it('o log não leva nome, telefone nem texto', () => {
    expect(JSON.stringify(linhas)).not.toMatch(/Marina|Marcelo|99988|terreno/i);
  });
});

describe('a saída conferida', () => {
  const mapa = { leadId: 'chat-1', porMarcador: new Map([['[[TELEFONE_1]]', '(84) 99988-0011']]) };

  it('o código do lead nunca aparece para o admin', () => {
    const nomes = new Map([['lead-3fa29c', 'Marina C.']]);
    expect(semCodigoDeLead('A Marina (lead-3fa29c) respondeu.', nomes)).toBe('A Marina respondeu.');
    expect(semCodigoDeLead('lead-3fa29c e lead-000000', nomes)).toBe('Marina C. e este lead');
  });

  it('número que não estava no que ela leu acende o aviso', () => {
    const s = { fala: 'x', cartao: 'mensagem' as const, lead: 'LEAD-3fa29c', mensagem: 'Sai por R$ 80 mil.', leads: [] };
    expect(saidaParaOBanco(s, mapa, new Map(), ['o preço é 90000'])).toMatchObject({ lead: 'lead-3fa29c', avisos: ['numero_sem_origem'] });
    expect(saidaParaOBanco({ ...s, mensagem: 'Ligue [[TELEFONE_1]].' }, mapa, new Map(), ['[[TELEFONE_1]]'])).toMatchObject({
      mensagem: 'Ligue (84) 99988-0011.',
      avisos: [],
    });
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

it('o servidor de mentira lê de volta o pedido com ferramentas', () => {
  const p = pedidoComFerramentasDoCorpo({
    model: 'm',
    system: 's',
    max_tokens: 10,
    tools: [{ name: 'buscar_leads' }],
    messages: [
      { role: 'user', content: 'oi' },
      { role: 'assistant', content: [{ type: 'tool_use', id: 't1', name: 'buscar_leads', input: {} }] },
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: '{"total":0}', is_error: false }] },
    ],
  });
  expect(p.turnos.map((t) => t.papel)).toEqual(['usuario', 'assistente', 'resultados']);
});
