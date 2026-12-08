import { describe, expect, it } from 'vitest';

import {
  blocoDaReleitura,
  dizAlgoAlemDeVerificar,
  entradaDoCaderno,
  travaDoCaderno,
} from './do-caderno';

const ok = entradaDoCaderno.parse({
  existe: true,
  conversation_id: '7a1e0f3c-1b2c-4d5e-8f90-1234567890ab',
  em_resposta_a: '8b2f1a4d-2c3d-4e5f-9a01-234567890abc',
  pergunta: 'Teria uma base do valor do condomínio?',
  resposta_da_ia: 'Vou verificar e te retorno.',
  imovel_codigo: 'SA0012_IMOVA',
  escolha: 'caderno',
  situacao: 'respondida',
  caderno_resultado: null,
  time_escreveu: false,
  cliente_escreveu: false,
});

describe('travaDoCaderno', () => {
  it('deixa seguir o aviso fechado pelo caderno e ainda sem resultado', () => {
    expect(travaDoCaderno(ok)).toBeNull();
  });
  it('segura na ordem das travas do banco', () => {
    expect(travaDoCaderno({ existe: false })).toBe('aviso_nao_existe');
    expect(travaDoCaderno({ ...ok, escolha: 'escrita' })).toBe('nao_e_do_caderno');
    expect(travaDoCaderno({ ...ok, situacao: 'aberta' })).toBe('nao_e_do_caderno');
    expect(travaDoCaderno({ ...ok, caderno_resultado: 'respondeu' })).toBe('ja_resolvida');
    expect(travaDoCaderno({ ...ok, time_escreveu: true })).toBe('time_ja_respondeu');
    expect(travaDoCaderno({ ...ok, cliente_escreveu: true })).toBe('chegou_mensagem_nova');
  });
});

describe('blocoDaReleitura', () => {
  it('aponta a pergunta pelo rótulo da conversa, sem as palavras do cliente', () => {
    const bloco = blocoDaReleitura('m7');
    expect(bloco).toContain('[m7]');
    expect(bloco).toContain('RELEITURA DO CADERNO');
    expect(bloco).not.toContain('condomínio');
  });
  it('sem o rótulo (pergunta antiga), fala da última pergunta sem resposta', () => {
    expect(blocoDaReleitura(null)).toContain(
      'Na última pergunta do cliente que ficou sem resposta',
    );
  });
  it('não tem número que a auditoria leria como telefone', () => {
    expect(blocoDaReleitura('m40')).not.toMatch(/\d{4,}/);
  });
});

describe('dizAlgoAlemDeVerificar', () => {
  it('a resposta com o caderno diz', () => {
    expect(
      dizAlgoAlemDeVerificar(
        'O condomínio desta sala fica em média R$ 188 por mês, pago à parte do aluguel. A energia também é paga à parte.',
      ),
    ).toBe(true);
  });
  it('a parte que o caderno responde diz, mesmo com o "vou verificar" do resto', () => {
    expect(
      dizAlgoAlemDeVerificar(
        'O condomínio fica em média R$ 188 por mês. Sobre as fotos, vou verificar e te retorno.',
      ),
    ).toBe(true);
  });
  it('o fato que fala em confirmar continua sendo fato', () => {
    expect(dizAlgoAlemDeVerificar('O valor é confirmado pela administração do Brisa Mall.')).toBe(
      true,
    );
  });
  it('só o "vou verificar" de novo não diz', () => {
    expect(dizAlgoAlemDeVerificar('Vou verificar e te retorno.')).toBe(false);
    expect(
      dizAlgoAlemDeVerificar(
        'Keliane, ainda estou verificando. Assim que eu tiver a resposta, te retorno por aqui.',
      ),
    ).toBe(false);
    expect(
      dizAlgoAlemDeVerificar('Olá, Keliane! Vou confirmar essa informação e já te retorno.'),
    ).toBe(false);
    expect(dizAlgoAlemDeVerificar('')).toBe(false);
  });
});
