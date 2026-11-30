/**
 * Dois clientes atendidos ao mesmo tempo (30/11/2026), pelo caminho de verdade: a escala,
 * `tratarTrabalho`, o atendente, a troca dos nomes e o diário. O modelo só responde depois
 * que os DOIS pedidos chegaram: se a escala fizesse um de cada vez, o teste travaria.
 */
import { expect, it } from 'vitest';

import type { SaidaDoAtendenteV6 } from '@komune/prompts';

import type { LogFields, Logger } from '../lib/log';

import { bancoFalso } from './banco-de-teste';
import type { PedidoAoModelo } from './cliente';
import { clienteDuble } from './duble';
import { ESCALA_DA_IMOVA, rodarEscala } from './escala';
import type { ContextoDaIa } from './execucao';
import type { MensagemDaFila } from './fila';
import { tratarTrabalho } from './tarefas';

const uuid = (n: number): string => `${String(n).repeat(8)}-1111-4111-8111-111111111111`;

const CLIENTES = [
  { nome: 'Janio Ramalho', telefone: '+5584988776655', imovel: 'TE0004', org: uuid(1), contato: uuid(2), conversa: uuid(3), ultima: uuid(4) },
  { nome: 'Marta Queiroz', telefone: '+5584977665544', imovel: 'IM0003', org: uuid(5), contato: uuid(6), conversa: uuid(7), ultima: uuid(8) },
] as const;

function saida(imovel: string): SaidaDoAtendenteV6 {
  return {
    acao: 'responder',
    mensagem: `Oi, [[NOME_1]]! O ${imovel} continua disponível.`,
    agenda: null,
    motivo: 'Perguntou do imóvel.',
    anotacoes: [],
    fotosEnsinadas: [],
    confianca: 0.9,
    ofertasPorEmail: null,
  };
}

it('cada cliente recebe a própria resposta, com o próprio nome, e os dois são atendidos juntos', async () => {
  const daConversa = (a: Record<string, unknown>) => CLIENTES.find((c) => c.conversa === a.p_conversation_id)!;
  let diario = 0;
  const banco = bancoFalso(
    {
      ai_runs: [],
      tasks: [],
      app_settings: [],
      contacts: CLIENTES.map((c) => ({
        id: c.contato, full_name: c.nome, first_name: c.nome.split(' ')[0], phone_e164: c.telefone, email: null, instagram_handle: null,
      })),
      organizations: CLIENTES.map((c) => ({ id: c.org, name: c.nome, phone_e164: c.telefone, email: null, instagram_handle: null })),
    },
    {
      rpcs: {
        ia_alvo_suprimido: () => false,
        alvo_suprimido: () => false,
        diario_comecar: () => (diario += 1),
        diario_terminar: () => true,
        ia_entrada_do_atendente: (a) => {
          const c = daConversa(a);
          return {
            existe: true, conversation_id: c.conversa, organization_id: c.org, contact_id: c.contato,
            treino: false, atende: true, agora: '2026-11-30 14:40',
            agora_por_extenso: 'segunda-feira, 30 de novembro, às 14h40',
            cliente: { nome: c.nome, tem_ficha: true, etapa: 'Respondeu', perfil: [], visitas: [], canal_de_chegada: 'anuncios' },
            horarios_de_visita: [], convites_da_agenda: [], ultima_do_cliente: c.ultima, respostas_na_ultima_hora: 0,
            mensagens: [{ id: c.ultima, de: 'cliente', quem: null, quando: '30/11 14:38', texto: `Sou ${c.nome}. O ${c.imovel} ainda está à venda?` }],
          };
        },
        ia_atendente_base: () => ({ caderno: [], imoveis: [{ codigo: 'IM0003' }, { codigo: 'TE0004' }] }),
        ia_fotos_do_cliente: () => [],
        ia_fotos_reconhecidas_da_conversa: () => [],
        ia_atendente_responder: () => ({ ok: true, message_id: 'r' }),
      },
    },
  );

  const pedidos: PedidoAoModelo[] = [];
  let abrir: () => void = () => undefined;
  const osDoisChegaram = new Promise<void>((resolva) => {
    abrir = resolva;
  });
  const nada = (_msg: string, _campos?: LogFields): void => {};
  const logger: Logger = { debug: nada, info: nada, warn: nada, error: nada };
  const contexto: ContextoDaIa = {
    cliente: banco.cliente,
    logger,
    empresa: 'imova',
    modelo: {
      conversar: async (pedido) => {
        pedidos.push(pedido);
        if (pedidos.length === 2) abrir();
        await osDoisChegaram;
        const imovel = pedido.mensagem.includes('O TE0004 ainda') ? 'TE0004' : 'IM0003';
        return clienteDuble({ forcar: { atendente: saida(imovel) } }).conversar(pedido);
      },
    },
  };

  const fila: MensagemDaFila[] = CLIENTES.map((c, i) => ({
    msg_id: i + 1,
    entregas: 1,
    enfileirada_em: '',
    mensagem: { purpose: 'draft_reply', chave: `k${i}`, conversation_id: c.conversa, message_id: c.ultima },
  }));
  const resultados: unknown[] = [];
  await rodarEscala({
    escala: ESCALA_DA_IMOVA,
    porLeitura: 3,
    descansoMs: 5,
    umaVez: true,
    parada: new AbortController().signal,
    ler: async (n) => fila.splice(0, n),
    tratar: async (m) => {
      resultados.push(await tratarTrabalho(contexto, m.mensagem));
    },
    depoisDeLer: async () => undefined,
    logger,
  });

  expect(resultados).toHaveLength(2);
  for (const r of resultados) expect(r).toMatchObject({ feito: true });

  // O que foi dito a cada um: a conversa, a mensagem, o nome e o imóvel dele.
  const ditas = banco.chamadasDeRpc.filter((c) => c.nome === 'ia_atendente_responder').map((c) => c.argumentos);
  expect(ditas).toHaveLength(2);
  for (const c of CLIENTES) {
    const dita = ditas.find((d) => d.p_conversation_id === c.conversa)!;
    const outro = CLIENTES.find((x) => x !== c)!;
    expect(dita.p_em_resposta_a).toBe(c.ultima);
    expect(dita.p_texto).toBe(`Oi, ${c.nome.split(' ')[0]}! O ${c.imovel} continua disponível.`);
    expect(JSON.stringify(dita)).not.toContain(outro.nome.split(' ')[0]);
  }

  // Nenhum nome nem telefone vai ao modelo, nem o do próprio cliente nem o do outro.
  for (const pedido of pedidos) {
    for (const c of CLIENTES) {
      expect(pedido.mensagem).not.toContain(c.nome.split(' ')[1]);
      expect(pedido.mensagem).not.toContain(c.telefone);
    }
  }

  // E o diário tem as duas tarefas abertas antes de qualquer uma fechar.
  const doDiario = banco.chamadasDeRpc.map((c) => c.nome).filter((n) => n.startsWith('diario_'));
  expect(doDiario).toEqual(['diario_comecar', 'diario_comecar', 'diario_terminar', 'diario_terminar']);
});
