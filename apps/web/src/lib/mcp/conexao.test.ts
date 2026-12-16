import { describe, expect, it } from 'vitest';

import { fraseDaRecusaDaConexao, permissoesIniciais, voltaDoAplicativo } from './conexao';

describe('a autorização do Claude pelo login', () => {
  it('começa com tudo marcado, menos mandar WhatsApp', () => {
    const escopos = ['fichas:ler', 'mensagens:enviar', 'funil:ler'].map((id) => ({
      id,
      nome: id,
      descricao: '',
    }));
    expect(permissoesIniciais(escopos)).toEqual(['fichas:ler', 'funil:ler']);
  });

  it('reconhece a volta para o claude.ai', () => {
    expect(voltaDoAplicativo('https://claude.ai/api/mcp/auth_callback')).toEqual({
      host: 'claude.ai',
      doClaude: true,
      local: false,
    });
  });

  it('reconhece o Claude Code, que volta para o próprio computador', () => {
    const v = voltaDoAplicativo('http://localhost:53412/callback');
    expect(v.doClaude).toBe(true);
    expect(v.local).toBe(true);
    expect(voltaDoAplicativo('http://127.0.0.1:9999/callback').local).toBe(true);
  });

  it('avisa quando a volta não é do Claude, mesmo com nome parecido', () => {
    expect(voltaDoAplicativo('https://claude.ai.golpe.com/cb').doClaude).toBe(false);
    expect(voltaDoAplicativo('https://golpeclaude.ai/cb').doClaude).toBe(false);
    expect(voltaDoAplicativo('http://claude.ai/cb').doClaude).toBe(false);
    expect(voltaDoAplicativo('nao é url').doClaude).toBe(false);
  });

  it('traduz as recusas do banco', () => {
    expect(fraseDaRecusaDaConexao('so_admin_e_gestor')).toContain('admin e gestor');
    expect(fraseDaRecusaDaConexao('qualquer')).toContain('Tente de novo');
  });
});
