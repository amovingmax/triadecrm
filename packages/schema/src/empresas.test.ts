import { describe, expect, it } from 'vitest';

import { EMPRESAS, empresaPorSlug } from './empresas';

describe('empresas', () => {
  it('a KOMUNE guarda, letra por letra, os textos que estavam no código antes da Imova', () => {
    const k = EMPRESAS.komune;
    expect(k.nome).toBe('Komune');
    expect(k.nomeDoNumero).toBe('KOMUNE');
    expect(k.tituloDoApp).toBe('Tríade');
    expect(k.descricaoDoLogin).toBe('CRM de captação da Komune.');
    expect(k.descricaoDoApp).toBe(
      'CRM de captação da KOMUNE: parceiros, Revisão, funis, conversas de WhatsApp, agenda, metas e relatórios.',
    );
    expect(k.admins).toEqual({
      ou: 'Rafael, Luiz ou Matheus',
      e: 'Rafael, Luiz e Matheus',
      tecnicos: 'Luiz ou Matheus',
    });
    expect(k.tipos).toEqual({
      fornecedor: 'Fornecedor',
      produtor: 'Produtor',
      cerimonialista: 'Cerimonialista',
    });
    expect(k.modulos).toEqual({
      plataformaKomune: true,
      ia: true,
      atitudeDoCliente: false,
      funilDeInteresse: false,
      ligacaoWhatsapp: false,
      fichaDoCliente: false,
      concluirConversa: true,
      desfechoAoConcluir: false,
      anuncios: false,
      iaQueAtende: false,
      assistente: false,
      relatoriosDaImova: false,
      canalDeChegada: false,
      meuDiaNovo: false,
      painelDoDia: false,
      horaNaVisita: false,
      avisosDaEquipe: false,
      calendly: false,
      esperaEmDegraus: false,
      visitaPedida: false,
      avisoDeDecisao: false,
      lembreteDeVisita: false,
      agendaComImovel: false,
      diasDeVisita: false,
      directDoInstagram: false,
      emailDeReuniao: true,
      caixasDeConversa: true,
      clientesEParceiros: false,
      inteligenciaMercado: false,
      lotesDeClientes: false,
      situacaoNumaLinha: false,
      agendaDiaEmFoco: false,
      googleAgendaPessoal: false,
    });
    // As palavras que a Agenda, o Meu dia e as Metas já escreviam (11/11/2026).
    expect(k.vocabulario).toEqual({
      parceiro: 'parceiro',
      parceiros: 'parceiros',
      fornecedor: 'fornecedor',
      robo: { o: 'o robô', do: 'do robô', pelo: 'pelo robô' },
      visitasSemHora: 'as portas a bater',
      portaBatida: { nome: 'porta batida', uma: 'uma porta' },
      metricas: {},
    });
    expect(k.gruposDeCategoria).toEqual({});
    expect(k.origens).toBeNull();
  });

  it('a KOMUNE guarda a moldura de antes do visual da Imova: escuro, barra e ícones de sempre', () => {
    // Os valores que estavam fixos em layout.tsx, manifest.ts e provedor-tema.tsx
    // antes de 10/11/2026. Se um deles mudar, a KOMUNE mudou junto com a Imova.
    expect(EMPRESAS.komune.visual).toEqual({
      temaPadrao: 'dark',
      corDaBarra: { dark: '#0f172a', light: '#f0f8ff' },
      icones: '/icons',
      manifest: { fundo: '#f0f8ff', tema: '#0f172a' },
    });
  });

  it('a Imova tem moldura própria: abre no claro, com ícones e barra dela', () => {
    const v = EMPRESAS.imova.visual;
    expect(v.temaPadrao).toBe('light');
    expect(v.icones).not.toBe(EMPRESAS.komune.visual.icones);
    expect(v.corDaBarra).not.toEqual(EMPRESAS.komune.visual.corDaBarra);
    expect(v.manifest).not.toEqual(EMPRESAS.komune.visual.manifest);
  });

  it('a Imova fala a origem do contato sem evento, Natal de evento nem KOMUNE', () => {
    const { origens } = EMPRESAS.imova;
    expect(origens).not.toBeNull();
    for (const frase of [...Object.values(origens!.porFonte), origens!.padrao]) {
      expect(frase).not.toMatch(/komune|evento|fornecedor/i);
    }
    // A origem das fichas que nascem dos leads dos portais (sources.slug = 'canal_pro').
    expect(origens!.porFonte.canal_pro).toMatch(/anúncio.*ZAP.*Viva Real.*OLX/);
  });

  it('a Imova não herda nome, pessoas nem módulos da KOMUNE', () => {
    const i = EMPRESAS.imova;
    for (const texto of [
      i.nome,
      i.nomeDoNumero,
      i.descricaoDoLogin,
      i.descricaoDoApp,
      i.admins.ou,
      i.admins.e,
    ]) {
      expect(texto).not.toMatch(/komune|rafael|luiz|matheus|heloísa/i);
    }
    expect(i.tituloDoApp).not.toBe(EMPRESAS.komune.tituloDoApp);
    expect(i.modulos).toEqual({
      plataformaKomune: false,
      ia: false,
      atitudeDoCliente: true,
      funilDeInteresse: true,
      ligacaoWhatsapp: true,
      fichaDoCliente: true,
      concluirConversa: true,
      desfechoAoConcluir: true,
      anuncios: true,
      iaQueAtende: true,
      assistente: true,
      relatoriosDaImova: true,
      canalDeChegada: true,
      meuDiaNovo: true,
      painelDoDia: true,
      horaNaVisita: true,
      avisosDaEquipe: true,
      calendly: true,
      esperaEmDegraus: true,
      visitaPedida: true,
      avisoDeDecisao: true,
      lembreteDeVisita: true,
      agendaComImovel: true,
      diasDeVisita: true,
      directDoInstagram: true,
      emailDeReuniao: false,
      caixasDeConversa: false,
      clientesEParceiros: true,
      inteligenciaMercado: true,
      lotesDeClientes: true,
      situacaoNumaLinha: true,
      agendaDiaEmFoco: true,
      googleAgendaPessoal: true,
    });
    expect(i.tipos.cerimonialista).toBeNull();
  });

  it('os dias de visita e o Google de cada pessoa só existem na Agenda nova', () => {
    for (const e of Object.values(EMPRESAS)) {
      if (e.modulos.diasDeVisita) expect(e.modulos.agendaDiaEmFoco).toBe(true);
      if (e.modulos.googleAgendaPessoal) expect(e.modulos.agendaDiaEmFoco).toBe(true);
    }
  });

  it('a Imova fala a língua da imobiliária: sem parceiro, fornecedor, robô, porta nem alvo', () => {
    const v = EMPRESAS.imova.vocabulario;
    const textos = [
      v.parceiro,
      v.parceiros,
      v.fornecedor,
      ...Object.values(v.robo),
      v.visitasSemHora,
      ...Object.values(v.portaBatida),
      ...Object.values(v.metricas).flatMap((m) => (m ? [m.rotulo, m.fonte, m.definicao] : [])),
    ];
    for (const texto of textos) {
      expect(texto).not.toMatch(/parceir|fornecedor|robô|porta|alvo|komune|evento|buffet/i);
    }
    expect(v.parceiro).toBe('cliente');
    expect(v.robo.o).toBe('a IA');
    // As métricas com jargão da captação ganham nome da imobiliária.
    expect(v.metricas.doors_knocked?.rotulo).toBe('Contatos feitos');
    expect(v.metricas.doors_opened?.rotulo).toBe('Atendimentos');
    expect(v.metricas.new_targets?.rotulo).toBe('Contatos novos');
  });

  it('a política de privacidade é página do CRM só na Imova; a da KOMUNE mora no site dela', () => {
    expect(EMPRESAS.komune.privacidade).toBeNull();
    const p = EMPRESAS.imova.privacidade;
    expect(p).not.toBeNull();
    for (const texto of Object.values(p!)) {
      expect(texto).not.toMatch(/komune|rafael|luiz|matheus|heloísa|dennis/i);
    }
    expect(p!.email).toMatch(/@imovaimobiliaria\.com\.br$/);
  });

  it('a controladora da Imova é a pessoa jurídica: CNPJ e CRECI da empresa, não o do corretor', () => {
    const { registro } = EMPRESAS.imova.privacidade!;
    expect(registro).toMatch(/CNPJ \d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/);
    expect(registro).toContain('CRECI-RN 9825');
    expect(registro).not.toContain('7260');
  });

  it('sem empresa no ambiente é a KOMUNE; empresa desconhecida é erro, não KOMUNE', () => {
    expect(empresaPorSlug(undefined).slug).toBe('komune');
    expect(empresaPorSlug('imova').slug).toBe('imova');
    expect(() => empresaPorSlug('imovaa')).toThrow(/não existe/);
  });
});
