import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { EMPRESAS } from '@komune/schema/empresas';

import { OPCOES_DO_DESFECHO, perguntarComoTerminou } from './como-terminou';

const migracao = readFileSync(
  join(process.cwd(), '../../supabase/migrations/20261209260000_como_terminou_a_conversa.sql'),
  'utf8',
);

describe('como terminou a conversa', () => {
  it('só a Imova pergunta "Como ficou?"', () => {
    expect(EMPRESAS.imova.modulos.desfechoAoConcluir).toBe(true);
    expect(EMPRESAS.komune.modulos.desfechoAoConcluir).toBe(false);
  });

  it('as três respostas da janela são as que o banco aceita, cada uma com a sua etapa', () => {
    expect(OPCOES_DO_DESFECHO.map((o) => o.desfecho)).toEqual([
      'fechou',
      'desistiu',
      'pode_voltar',
    ]);
    expect(migracao).toContain("when 'fechou'      then 'ativado'");
    expect(migracao).toContain("when 'desistiu'    then 'perdido'");
    expect(migracao).toContain("when 'pode_voltar' then 'nutricao'");
    expect(migracao).toContain("p_desfecho = 'so_concluir'");
  });

  it('a pergunta nova fecha a anterior sem resposta (nada é concluído sem escolher)', async () => {
    const negocio = { etapa: 'Respondeu', motivos: [] };
    const primeira = perguntarComoTerminou(negocio);
    void perguntarComoTerminou(negocio);
    await expect(primeira).resolves.toBeNull();
  });
});
