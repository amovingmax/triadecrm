import { describe, expect, it } from 'vitest';

import { entradaDoCadastro, erroDoPerfil, nomeDoPerfil, tagDoPerfil } from './perfil-no-cadastro';
import { ROTULO_DO_NOVO } from './tipos';

const CAMPOS = {
  name: 'Ana Souza',
  category_id: 6,
  phone: '(84) 99999-1234',
  source_id: 5,
  kind: 'produtor' as const,
};

/** As mensagens de erro de um campo, na ordem em que o schema as dá. */
function erros(comPerfil: boolean, valores: Record<string, unknown>, campo: string): string[] {
  const r = entradaDoCadastro(comPerfil).safeParse(valores);
  if (r.success) return [];
  return r.error.issues.filter((i) => i.path[0] === campo).map((i) => i.message);
}

describe('o que falta escolher no perfil', () => {
  it('nada escolhido pede Cliente ou Parceiro', () => {
    expect(erroDoPerfil(undefined)).toBe('Escolha se é Cliente ou Parceiro.');
  });

  it('Parceiro sem tag pede a tag, porque o banco recusa Parceiro sem ela', () => {
    expect(erroDoPerfil('parceiro')).toBe('Escolha Proprietário, Colaborador ou Inquilino.');
  });

  it('Cliente e as três tags estão completos', () => {
    for (const p of ['cliente', 'proprietario', 'colaborador', 'inquilino'] as const) {
      expect(erroDoPerfil(p)).toBeNull();
    }
  });
});

describe('o que vai para o banco', () => {
  it('Cliente não tem marca; Parceiro leva a tag', () => {
    expect(tagDoPerfil('cliente')).toBeNull();
    expect(tagDoPerfil(undefined)).toBeNull();
    expect(tagDoPerfil('parceiro')).toBeNull();
    expect(tagDoPerfil('inquilino')).toBe('inquilino');
  });

  it('o nome do perfil no aviso de depois de salvar', () => {
    expect(nomeDoPerfil('cliente')).toBe('Cliente');
    expect(nomeDoPerfil('colaborador')).toBe('Colaborador');
  });
});

describe('o formulário de cadastro', () => {
  it('com perfil, não salva sem escolher', () => {
    expect(erros(true, { ...CAMPOS, perfil: null }, 'perfil')).toEqual([
      'Escolha se é Cliente ou Parceiro.',
    ]);
    expect(erros(true, CAMPOS, 'perfil')).toEqual(['Escolha se é Cliente ou Parceiro.']);
    expect(erros(true, { ...CAMPOS, perfil: 'parceiro' }, 'perfil')).toEqual([
      'Escolha Proprietário, Colaborador ou Inquilino.',
    ]);
  });

  it('o aviso do perfil sai junto com os dos outros campos, e não depois deles', () => {
    expect(erros(true, { name: '', phone: '' }, 'perfil')).toHaveLength(1);
    expect(erros(true, { name: '', phone: '' }, 'name')).toHaveLength(1);
  });

  it('com o perfil escolhido, passa e devolve a escolha', () => {
    const r = entradaDoCadastro(true).parse({ ...CAMPOS, perfil: 'proprietario' });
    expect(r.perfil).toBe('proprietario');
    expect(r.phone).toBe('+5584999991234');
  });

  it('sem o módulo (a KOMUNE), o perfil não é pedido', () => {
    // O formulário nasce com o perfil nulo, e na KOMUNE ele nunca muda.
    expect(entradaDoCadastro(false).safeParse({ ...CAMPOS, perfil: null }).success).toBe(true);
    expect(ROTULO_DO_NOVO).toBe('Novo parceiro');
  });
});
