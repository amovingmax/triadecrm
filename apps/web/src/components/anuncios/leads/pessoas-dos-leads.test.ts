import { describe, expect, it } from 'vitest';

import {
  FILTROS_INICIAIS,
  resumoDosLeads,
  resumoPorAnuncio,
  textoDaPessoaNoPortal,
  type LeadDoPortal,
} from './leads-rotulos';
import {
  agruparPorPessoa,
  contagemDePessoas,
  filtrarPessoas,
  outrosNomesDaPessoa,
  pessoaParaOResumo,
  pessoasPorAnuncio,
} from './pessoas-dos-leads';

function lead(parcial: Partial<LeadDoPortal> = {}): LeadDoPortal {
  return {
    id: 'l1',
    origem: 'grupo_olx',
    origin_lead_id: 'o1',
    origem_no_portal: 'Grupo OLX',
    client_listing_id: 'SA0012_IMOVA',
    origin_listing_id: '2920777947',
    anuncio_id: 'a1',
    anuncio_no_canal_pro_id: null,
    organization_id: null,
    tipos: ['PHONE_VIEW'],
    temperatura: 'Baixa',
    transacao: 'RENT',
    lead_certo: false,
    mcmv: false,
    mensagem: null,
    link_historico: null,
    recebido_no_portal_em: '2026-12-07T23:04:15Z',
    recebido_em: '2026-12-07T23:04:16Z',
    situacao: 'novo',
    situacao_registrada: 'novo',
    responsavel_id: null,
    responsavel_nome: null,
    motivo_descarte: null,
    situacao_em: null,
    situacao_por: null,
    suprimido: false,
    ficha_nome: null,
    nome_no_portal: null,
    phone_e164: null,
    email: null,
    phone_is_masked: false,
    anuncio_codigo: 'SA0012_IMOVA',
    anuncio_titulo: 'Sala comercial 19m² no Brisa Mall',
    conversation_id: null,
    grupo: 'clicou',
    chegou_por: null,
    chegou_em: null,
    primeira_mensagem: null,
    primeira_mensagem_tipo: null,
    respondido_em: null,
    respondido_por_nome: null,
    contato_apagado_em: null,
    portal: null,
    telefone_no_portal: null,
    sem_retorno_motivo: null,
    etapa_slug: null,
    etapa_nome: null,
    negocio_status: null,
    motivo_perda: null,
    ...parcial,
  };
}

const AVISO_DO_CHAT =
  'Olá, gostaria de ter mais informações para alugar: Sala comercial 19m² no Brisa Mall - Ponta Negra - Natal/RN - (Av. Roberto Freire) [MENSAGEM DO CHAT] Ainda está disponível? Sua opinião é muito importante para nós. Avalie a temperatura do lead e nos ajude a entregar leads mais quentes para seu negócio: https://feedback-lead.grupozap.com/integration/b3c7a343 Visualize o histórico de mensagem do cliente com IZI: https://lead-conversation.grupozap.com/c22a03a2, para acessar a conversa utilize o codigo: EKTUH5PH';

/**
 * O caso real de 07/12/2026 (números e e-mail trocados): os quatro contatos da
 * Bia, todos na mesma ficha (a que nasceu com o nome "Keliane").
 */
function contatosDaBia(): LeadDoPortal[] {
  const ficha = {
    organization_id: 'org-keliane',
    ficha_nome: 'Keliane Custodio da Silva',
    phone_e164: '+5584900007411',
    email: 'bia@exemplo.com',
  };
  return [
    // 20h04: tocou no WhatsApp (com o número que deu no portal); a IA chamou no dia seguinte.
    lead({
      ...ficha,
      id: 'clique-wpp',
      tipos: ['CLICK_WHATSAPP'],
      recebido_no_portal_em: '2026-12-07T23:04:15Z',
      nome_no_portal: 'Bia',
      telefone_no_portal: '+5584900007706',
      conversation_id: 'conv-7706',
      grupo: 'mensagem',
      chegou_por: 'whatsapp',
      chegou_em: '2026-12-08T11:00:44Z',
      primeira_mensagem: 'Sim',
      primeira_mensagem_tipo: 'text',
      situacao: 'novo',
    }),
    // 20h06: o chat da OLX ("Ainda está disponível?"), com outro nome e outro número.
    lead({
      ...ficha,
      id: 'chat',
      tipos: ['CONTACT_CHAT'],
      mensagem: AVISO_DO_CHAT,
      recebido_no_portal_em: '2026-12-07T23:06:18Z',
      nome_no_portal: 'Keliane Custodio da Silva',
      telefone_no_portal: '+5584900007411',
      conversation_id: 'conv-7411',
      grupo: 'mensagem',
      chegou_por: 'whatsapp',
      chegou_em: '2026-12-07T23:06:40Z',
      primeira_mensagem: 'https://olx.com.br/vi/1550082 Olá, vi esse anúncio na OLX e...',
      primeira_mensagem_tipo: 'text',
      portal: 'olx',
      situacao: 'respondido',
      respondido_em: '2026-12-08T13:41:00Z',
      respondido_por_nome: 'Rafael Abreu',
    }),
    // 20h06: viu o telefone.
    lead({
      ...ficha,
      id: 'ver-telefone',
      tipos: ['PHONE_VIEW'],
      recebido_no_portal_em: '2026-12-07T23:06:22Z',
      nome_no_portal: 'Bia',
      telefone_no_portal: '+5584900007706',
      conversation_id: 'conv-7706',
      grupo: 'mensagem',
      chegou_por: 'whatsapp',
      chegou_em: '2026-12-08T11:00:44Z',
      primeira_mensagem: 'Sim',
      primeira_mensagem_tipo: 'text',
      situacao: 'em_atendimento',
    }),
    // 20h06: a mensagem no WhatsApp com o link da OLX (o lead que nasce da conversa).
    lead({
      ...ficha,
      id: 'whatsapp',
      origem: 'whatsapp',
      tipos: ['WHATSAPP_DO_PORTAL'],
      client_listing_id: null,
      anuncio_id: null,
      anuncio_codigo: null,
      recebido_no_portal_em: null,
      recebido_em: '2026-12-07T23:06:41Z',
      nome_no_portal: 'Beatriz',
      telefone_no_portal: '+5584900007411',
      conversation_id: 'conv-7411',
      grupo: 'mensagem',
      chegou_por: 'whatsapp',
      chegou_em: '2026-12-07T23:06:40Z',
      primeira_mensagem: 'https://olx.com.br/vi/1550082 Olá, vi esse anúncio na OLX e...',
      primeira_mensagem_tipo: 'text',
      portal: 'olx',
      situacao: 'respondido',
      respondido_em: '2026-12-08T13:41:00Z',
      respondido_por_nome: 'Rafael Abreu',
    }),
  ];
}

describe('o que a pessoa escreveu no portal (08/12/2026)', () => {
  it('no chat, só a frase dela, sem o texto pronto, a avaliação e o histórico', () => {
    expect(textoDaPessoaNoPortal(AVISO_DO_CHAT)).toBe('Ainda está disponível?');
  });

  it('sem a marca do chat, a mensagem sem as frases do fim', () => {
    expect(
      textoDaPessoaNoPortal(
        'Quero saber o condomínio. Sua opinião é muito importante para nós. Avalie...',
      ),
    ).toBe('Quero saber o condomínio.');
    expect(textoDaPessoaNoPortal(null)).toBeNull();
    expect(textoDaPessoaNoPortal('[MENSAGEM DO CHAT] ')).toBeNull();
  });
});

describe('uma linha por pessoa (08/12/2026): o caso da Bia', () => {
  const [bia] = agruparPorPessoa(contatosDaBia());

  it('os quatro contatos viram uma pessoa só', () => {
    expect(agruparPorPessoa(contatosDaBia())).toHaveLength(1);
    expect(bia!.leads.map((l) => l.id)).toEqual(['clique-wpp', 'chat', 'ver-telefone', 'whatsapp']);
  });

  it('chegou no primeiro contato (20h04), não na resposta à IA do dia seguinte', () => {
    expect(bia!.chegouEm).toBe('2026-12-07T23:04:15Z');
  });

  it('diz os dois caminhos: o chat da OLX e o WhatsApp', () => {
    expect(bia!.canais.map((c) => [c.rotulo, c.portal])).toEqual([
      ['Chegou pelo WhatsApp', 'olx'],
      ['Chegou pelo chat da OLX', 'olx'],
    ]);
  });

  it('a primeira coisa que escreveu é a do chat, com o caminho', () => {
    expect(bia!.primeiraMensagem).toEqual({
      texto: 'Ainda está disponível?',
      midia: false,
      canal: 'no chat da OLX',
    });
  });

  it('mostra os outros nomes que ela deu e os dois números', () => {
    expect(bia!.nome).toBe('Keliane Custodio da Silva');
    expect(bia!.outrosNomes).toEqual([
      { nome: 'Bia', onde: 'No portal' },
      { nome: 'Beatriz', onde: 'No WhatsApp' },
    ]);
    expect(bia!.telefones.map((t) => t.numero)).toEqual(['+5584900007411', '+5584900007706']);
  });

  it('fica sem resposta enquanto um dos contatos espera (a conversa do outro número)', () => {
    expect(bia!.situacao).toBe('novo');
    expect(bia!.principal.id).toBe('clique-wpp');
    expect(bia!.respondidoEm).toBe('2026-12-08T13:41:00Z');
  });

  it('conta uma vez nos chips e no resumo por anúncio, sem linha "Sem código"', () => {
    expect(contagemDePessoas([bia!])).toMatchObject({ todos: 1, novo: 1 });
    expect(pessoasPorAnuncio([bia!]).map((l) => l.anuncio_codigo)).toEqual(['SA0012_IMOVA']);
  });

  it('a busca acha pelo nome que ela deu no portal', () => {
    const achou = filtrarPessoas([bia!], { ...FILTROS_INICIAIS, busca: 'bia' });
    expect(achou).toHaveLength(1);
  });

  it('o filtro do chat da OLX mostra a pessoa, mesmo que ela também tenha escrito no WhatsApp', () => {
    expect(filtrarPessoas([bia!], { ...FILTROS_INICIAIS, chegouPor: 'chat' })).toHaveLength(1);
    expect(
      filtrarPessoas([bia!], { ...FILTROS_INICIAIS, chegouPor: 'whatsapp_do_portal' }),
    ).toHaveLength(1);
    expect(filtrarPessoas([bia!], { ...FILTROS_INICIAIS, chegouPor: 'formulario' })).toHaveLength(
      0,
    );
  });
});

describe('quando juntar e quando não juntar', () => {
  it('junta pelo e-mail e pelo número, mesmo sem ficha', () => {
    const pessoas = agruparPorPessoa([
      lead({ id: 'a', email: 'Ana@Exemplo.com', phone_e164: '+5584911110000' }),
      lead({ id: 'b', email: 'ana@exemplo.com' }),
      lead({ id: 'c', phone_e164: '+5584911110000' }),
      lead({ id: 'd', telefone_no_portal: '+5584911110000' }),
    ]);
    expect(pessoas).toHaveLength(1);
  });

  it('pessoas diferentes ficam separadas', () => {
    const pessoas = agruparPorPessoa([
      lead({ id: 'a', phone_e164: '+5584911110000' }),
      lead({ id: 'b', phone_e164: '+5584922220000' }),
      lead({ id: 'c' }),
      lead({ id: 'd' }),
    ]);
    expect(pessoas).toHaveLength(4);
  });

  it('o número mascarado do SDR não junta ninguém', () => {
    const pessoas = agruparPorPessoa([
      lead({ id: 'a', phone_e164: '+55 84 9****-0000', phone_is_masked: true }),
      lead({ id: 'b', phone_e164: '+55 84 9****-0000', phone_is_masked: true }),
    ]);
    expect(pessoas).toHaveLength(2);
  });

  it('quem escreveu por algum caminho sai de "Clicaram" e leva o clique junto', () => {
    const pessoas = agruparPorPessoa([
      lead({ id: 'clique', grupo: 'clicou', email: 'x@exemplo.com' }),
      lead({
        id: 'chat',
        grupo: 'mensagem',
        tipos: ['CONTACT_CHAT'],
        mensagem: 'x [MENSAGEM DO CHAT] Tem mais fotos?',
        email: 'x@exemplo.com',
        recebido_no_portal_em: '2026-12-07T23:10:00Z',
      }),
    ]);
    expect(pessoas).toHaveLength(1);
    expect(filtrarPessoas(pessoas, { ...FILTROS_INICIAIS, grupo: 'clicou' })).toHaveLength(0);
    expect(filtrarPessoas(pessoas, FILTROS_INICIAIS)).toHaveLength(1);
    expect(pessoas[0]!.principal.id).toBe('chat');
  });

  it('a lista vem do contato mais novo para o mais velho', () => {
    const pessoas = agruparPorPessoa([
      lead({ id: 'velho', recebido_no_portal_em: '2026-12-01T10:00:00Z' }),
      lead({ id: 'novo', recebido_no_portal_em: '2026-12-07T10:00:00Z' }),
    ]);
    expect(pessoas.map((p) => p.chave)).toEqual(['novo', 'velho']);
  });

  it('a pessoa toda descartada fica em Descartados', () => {
    const pessoas = agruparPorPessoa([
      lead({ id: 'a', grupo: 'mensagem', email: 'd@x.com', situacao: 'descartado' }),
      lead({ id: 'b', grupo: 'mensagem', email: 'd@x.com', situacao: 'descartado' }),
    ]);
    expect(pessoas[0]!.situacao).toBe('descartado');
    expect(filtrarPessoas(pessoas, FILTROS_INICIAIS)).toHaveLength(0);
    expect(filtrarPessoas(pessoas, { ...FILTROS_INICIAIS, recorte: 'descartado' })).toHaveLength(1);
  });
});

describe('o sem retorno na pessoa (10/12/2026)', () => {
  const antigo = lead({
    id: 'antigo',
    grupo: 'mensagem',
    situacao: 'sem_retorno',
    sem_retorno_motivo: 'antigo',
    organization_id: 'f-velha',
  });

  it('a pessoa só com o contato antigo fica Sem retorno, fora de "Todos" e do número do menu', () => {
    const [p] = agruparPorPessoa([antigo]);
    expect(p!.situacao).toBe('sem_retorno');
    expect(contagemDePessoas([p!])).toMatchObject({ todos: 0, novo: 0, sem_retorno: 1 });
    expect(filtrarPessoas([p!], FILTROS_INICIAIS)).toHaveLength(0);
    expect(filtrarPessoas([p!], { ...FILTROS_INICIAIS, recorte: 'sem_retorno' })).toHaveLength(1);
  });

  it('se a pessoa voltou e foi respondida, vale o contato novo', () => {
    const novo = lead({
      id: 'voltou',
      grupo: 'mensagem',
      situacao: 'respondido',
      organization_id: 'f-velha',
      recebido_em: '2026-12-09T10:00:00Z',
    });
    const [p] = agruparPorPessoa([antigo, novo]);
    expect(p!.situacao).toBe('respondido');
  });
});

describe('correções da revisão (10/12/2026)', () => {
  const chat = (parcial: Partial<LeadDoPortal> = {}) =>
    lead({
      id: 'chat',
      grupo: 'mensagem',
      chegou_por: 'chat',
      tipos: ['CONTACT_CHAT'],
      mensagem: 'x [MENSAGEM DO CHAT] Ainda está disponível?',
      email: 'bia@exemplo.com',
      recebido_no_portal_em: '2026-12-07T23:04:00Z',
      ...parcial,
    });
  const whatsapp = (parcial: Partial<LeadDoPortal> = {}) =>
    lead({
      id: 'wpp',
      origem: 'whatsapp',
      tipos: ['WHATSAPP_DO_PORTAL'],
      grupo: 'mensagem',
      chegou_por: 'whatsapp',
      organization_id: 'org-bia',
      email: 'bia@exemplo.com',
      conversation_id: 'conv-bia',
      recebido_no_portal_em: null,
      recebido_em: '2026-12-07T23:06:00Z',
      chegou_em: '2026-12-07T23:06:00Z',
      situacao: 'respondido',
      situacao_registrada: 'novo',
      respondido_em: '2026-12-07T23:10:00Z',
      respondido_por_nome: 'Rafael',
      ...parcial,
    });
  const agora = new Date('2026-12-08T12:00:00Z');

  it('o chat de antes da resposta no WhatsApp não deixa a pessoa "sem resposta"', () => {
    const [p] = agruparPorPessoa([chat(), whatsapp()]);
    expect(p!.situacao).toBe('respondido');
    expect(p!.principal.id).toBe('wpp');
    expect(contagemDePessoas([p!])).toMatchObject({ novo: 0, respondido: 1 });
    const r = resumoDosLeads([pessoaParaOResumo(p!)], agora);
    expect(r.semResposta).toBe(0);
    expect(r.tempoMedioMs).toBe(4 * 60_000);
  });

  it('o chat que chegou DEPOIS da resposta espera, e a linha diz desde quando', () => {
    const [p] = agruparPorPessoa([
      chat({ recebido_no_portal_em: '2026-12-08T10:00:00Z' }),
      whatsapp(),
    ]);
    expect(p!.situacao).toBe('novo');
    expect(p!.principal.id).toBe('chat');
    expect(p!.linha.respondido_em).toBeNull();
    expect(resumoDosLeads([pessoaParaOResumo(p!)], agora)).toMatchObject({
      hoje: 1,
      semResposta: 1,
      tempoMedioMs: null,
    });
  });

  it('a linha mostra a resposta da pessoa quando o principal é o contato do portal', () => {
    const [p] = agruparPorPessoa([
      chat(),
      lead({
        id: 'form',
        grupo: 'mensagem',
        chegou_por: 'formulario',
        tipos: ['CONTACT_FORM'],
        email: 'bia@exemplo.com',
        recebido_no_portal_em: '2026-12-07T23:05:00Z',
        situacao: 'respondido',
        respondido_em: '2026-12-07T23:20:00Z',
        respondido_por_nome: 'Rafael',
      }),
    ]);
    expect(p!.situacao).toBe('respondido');
    expect(p!.linha.situacao).toBe('respondido');
    expect(p!.linha.respondido_em).toBe('2026-12-07T23:20:00Z');
  });

  it('duas fichas diferentes não viram uma pessoa só, nem por um contato no meio', () => {
    const pessoas = agruparPorPessoa([
      lead({ id: 'a', organization_id: 'f1', ficha_nome: 'Ana', phone_e164: '+5584911110000' }),
      lead({ id: 'b', phone_e164: '+5584911110000', email: 'casal@exemplo.com' }),
      lead({ id: 'c', organization_id: 'f2', ficha_nome: 'Bruno', email: 'casal@exemplo.com' }),
    ]);
    expect(pessoas).toHaveLength(2);
    const fichas = pessoas.map(
      (p) => new Set(p.leads.map((l) => l.organization_id).filter(Boolean)),
    );
    expect(fichas.every((f) => f.size <= 1)).toBe(true);
  });

  it('o antigo sem retorno não esconde o clique novo', () => {
    const pessoas = agruparPorPessoa([
      chat({
        situacao: 'sem_retorno',
        sem_retorno_motivo: 'antigo',
        recebido_no_portal_em: '2026-11-20T10:00:00Z',
      }),
      lead({
        id: 'clique',
        email: 'bia@exemplo.com',
        recebido_no_portal_em: '2026-12-07T10:00:00Z',
      }),
    ]);
    expect(pessoas).toHaveLength(1);
    expect(pessoas[0]!.grupo).toBe('clicou');
    expect(pessoas[0]!.situacao).toBe('novo');
    expect(filtrarPessoas(pessoas, { ...FILTROS_INICIAIS, grupo: 'clicou' })).toHaveLength(1);
  });

  it('quem volta a escrever sobe na lista e conta hoje, também no resumo por anúncio', () => {
    const pessoas = agruparPorPessoa([
      lead({
        id: 'outra',
        grupo: 'mensagem',
        chegou_por: 'chat',
        tipos: ['CONTACT_CHAT'],
        recebido_no_portal_em: '2026-12-05T10:00:00Z',
      }),
      chat({
        id: 'velho',
        situacao: 'respondido',
        respondido_em: '2026-11-20T10:05:00Z',
        recebido_no_portal_em: '2026-11-20T10:00:00Z',
      }),
      chat({ id: 'hoje', recebido_no_portal_em: '2026-12-08T09:00:00Z' }),
    ]);
    expect(pessoas[0]!.chave).toBe('velho');
    expect(pessoas[0]!.ultimoEm).toBe('2026-12-08T09:00:00Z');
    expect(resumoDosLeads(pessoas.map(pessoaParaOResumo), agora)).toMatchObject({
      hoje: 1,
      seteDias: 2,
    });
    expect(resumoPorAnuncio(pessoasPorAnuncio(pessoas), agora).anuncios[0]).toMatchObject({
      mensagem: 2,
    });
  });

  it('o tempo de resposta é da mensagem, não do clique da véspera', () => {
    const [p] = agruparPorPessoa([
      lead({
        id: 'clique',
        grupo: 'mensagem',
        chegou_por: 'whatsapp',
        conversation_id: 'conv-1',
        recebido_no_portal_em: '2026-12-07T10:00:00Z',
        chegou_em: '2026-12-08T09:00:00Z',
        situacao: 'respondido',
        respondido_em: '2026-12-08T09:05:00Z',
      }),
    ]);
    expect(resumoDosLeads([pessoaParaOResumo(p!)], agora)).toMatchObject({
      hoje: 1,
      tempoMedioMs: 5 * 60_000,
    });
  });

  it('o número de fora do Brasil, todo mascarado, continua na linha', () => {
    const [p] = agruparPorPessoa([
      lead({ id: 'x', telefone_no_portal: '••••••', phone_is_masked: true }),
    ]);
    expect(p!.telefones.map((t) => t.numero)).toEqual(['••••••']);
  });

  it('sem ficha, o nome do portal não aparece como "Na ficha"', () => {
    const contatos = [
      lead({ id: 'a', organization_id: 'f1', ficha_nome: 'Bia', email: 'bia@exemplo.com' }),
      chat({ id: 'b', portal: 'olx', ficha_nome: 'Keliane', nome_no_portal: 'Keliane' }),
    ];
    expect(outrosNomesDaPessoa(contatos, 'Bia')).toEqual([{ nome: 'Keliane', onde: 'Na OLX' }]);
  });

  it('os outros nomes da ficha não repetem o do título', () => {
    const contatos = [
      lead({ id: 'a', organization_id: 'f1', ficha_nome: 'Bia', email: 'bia@exemplo.com' }),
      chat({ id: 'b', portal: 'olx', nome_no_portal: 'Keliane' }),
    ];
    expect(outrosNomesDaPessoa(contatos, 'Keliane')).toEqual([{ nome: 'Bia', onde: 'Na ficha' }]);
  });
});
