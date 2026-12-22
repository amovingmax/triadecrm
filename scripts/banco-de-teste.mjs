#!/usr/bin/env node
/**
 * Prepara o banco de teste de UMA empresa: as migrações do repositório, o seed dela e só os
 * testes pgTAP que valem para ela. É o que o CI usa (.github/workflows/ci.yml, trabalho
 * "banco") e o que reproduz o CI no computador (docs/operacao/ci.md).
 *
 *   node scripts/banco-de-teste.mjs preparar <komune|imova> <pasta nova>
 *   supabase db start --workdir <pasta>
 *   supabase db lint --local --workdir <pasta> --schema public,app --level warning \
 *     --fail-on none --output-format json > <arquivo>
 *   node scripts/banco-de-teste.mjs esquema <komune|imova> <arquivo>
 *   supabase test db --local --workdir <pasta>
 *   supabase stop --no-backup --workdir <pasta>
 *
 * Nada aqui liga banco nem fala com projeto remoto: só escreve na pasta, que tem de ser nova.
 * O nome do projeto e as portas são próprios (as duas empresas podem ficar ligadas ao mesmo
 * tempo, ao lado do banco de desenvolvimento).
 *
 * POR QUE EXISTE. As migrações são as mesmas nas duas empresas, e muitas olham `app.identidade`
 * para criar ou pular as peças de cada uma. Em produção a identidade foi gravada logo depois da
 * migração que a cria. Num `supabase start` comum ela só entra com o seed, no fim, e o banco
 * nasce misturado: peças da Imova dentro da KOMUNE, e a suíte da Imova sem banco onde rodar.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/** A migração que cria `app.identidade`; a identidade entra logo depois dela. */
const MIGRACAO_DA_IDENTIDADE = '20261022090000';
const LOGO_DEPOIS = '20261022090001';

const EMPRESAS = {
  komune: { seed: './seed.sql', portas: '583' },
  imova: { seed: './empresas/imova/seed.sql', portas: '584' },
};

/* ---------------------------------------------------------------------------------------------
 * DE QUEM É CADA TESTE
 *
 * Sem nada dito, o teste roda nos DOIS bancos: a maior parte das funções é das duas empresas.
 * É de uma só quando:
 *   - traz a trava "pgTAP NNN é da Imova" (o costume para teste novo da Imova); ou
 *   - está numa das listas abaixo, com o motivo.
 * Falhou só no banco da outra empresa? Primeiro descubra por quê: só entra na lista o que
 * depende de cadastro ou de regra que a outra empresa não tem. Defeito se conserta.
 * ------------------------------------------------------------------------------------------- */

/** Só da KOMUNE: provam o cadastro dela (`supabase/seed.sql`) ou regra que a Imova trocou. */
const SO_DA_KOMUNE = {
  'categorias, fontes, motivos de perda e domínio de e-mail da KOMUNE': [
    '03_dedup',
    '07_hook_sso',
    '08_seed',
    '10_desfechos',
    '11_funil_kanban',
    '14_radar_candidatos',
    '15_correcoes_ligacao',
    '16_esteira_de_ingestao',
    '21_coletor_do_radar',
    '22_importacao_de_planilha',
    '33_desfazer_o_lote',
    '41_o_radar_suprime',
    '43_whatsapp_dentro_do_crm',
    '46_conversa_fora_da_base_e_funil',
    '55_a_triagem_do_radar',
    '64_radar_categoria_prioritaria',
    '66_o_csv_do_maps',
    '76_o_crm_fala_google',
    '78_a_previa_para_de_mentir',
    '79_a_pergunta_por_categoria',
    '80_aprovar_em_lote',
    '81_o_crm_aprende_com_quem_escolhe',
    '160_disparo_cadastra_contatos',
  ],
  'funil de Ativação e nomes e campos das etapas da KOMUNE': [
    '01_rls_por_papel',
    '04_funil',
    '05_temperatura',
    '12_registro_de_contato',
    '28_relatorio_semanal',
    '44_roteiro_tres_funis',
  ],
  'cadências, roteiro de ligação da KOMUNE e link do pré-cadastro': [
    '13_modulo_de_ligacao',
    '17_cadencias_e_precadastro',
    '18_tela_das_cadencias',
    '32_recontato_e_miudezas',
    '35_resumo_da_ligacao_enfileirado',
    '36_link_do_precadastro',
    '42_a_cadencia_ganha_porta',
    '96_a_ligacao_sai_pelo_navegador',
  ],
  'modelos de mensagem da KOMUNE e o que na Imova nasce desligado (menu, apresentação, aviso de ligação)':
    [
      '24_worker_wa_e_webhook',
      '25_confirmacao_de_optout_estreita',
      '26_confirmacao_de_optout_residuais',
      '34_ia_supressao_optout_e_dlq',
      '47_bot_de_entrada',
      '57_envios_em_massa',
      '58_envio_em_nome_da_komune',
      '61_automacoes_do_atendimento',
      '65_so_o_cumprimento',
      '69_teto_de_aberturas',
      '70_teto_de_fala_do_robo',
      '71_a_divida_alcanca_a_fila',
      '83_a_introducao_automatica',
      '84_a_tag_de_robo_sai',
      '87_quem_respondeu_no_meu_dia',
      '91_o_que_saiu_sozinho',
      '93_arquivar_a_conversa',
      '96_cliente_sem_resposta_automatica',
      '99_quem_abre_a_conversa_leu',
      '107_quem_nao_atendeu_recebe_um_aviso',
      '108_quem_responde_ao_aviso_entra_no_funil',
      '122_concluir_a_conversa',
      '157_disparos',
      '224_whatsapp_de_outros_paises',
    ],
  'orçamento mensal de IA da KOMUNE (US$ 60)': ['24_ia_e_whatsapp', '67_o_freio_do_orcamento'],
  'a Consultoria sem tag (na Imova, desde 23/11/2026, todo Parceiro tem uma)': [
    '110_o_funil_recomeca_e_a_consultoria',
  ],
};

/** Só da Imova e ainda sem a trava: as tabelas e funções não existem no banco da KOMUNE. */
const SO_DA_IMOVA = {
  'peças que a migração só cria na Imova': [
    '117_a_atitude_do_cliente',
    '120_a_ficha_do_cliente',
    '121_a_ia_le_o_cliente',
    '123_anuncios_no_canal_pro',
    '124_anuncios_limite_do_plano',
    '125_leads_dos_portais',
    '126_anuncios_do_sistema_atual',
    '127_leads_so_com_mensagem',
    '128_relatorio_real_do_canal_pro',
    '129_atualizar_com_um_clique',
    '130_excluir_duplicado',
    '133_a_ia_atende_o_cliente',
    '134_os_relatorios_da_imova',
    '136_a_ia_reconhece_as_fotos',
    '137_o_relatorio_que_vende',
    '138_o_canal_de_chegada',
    '139_a_ia_le_o_canal',
    '140_o_relatorio_por_canal',
    '141_codigo_com_tag',
    '142_calendly_na_agenda',
    '143_a_conversa_de_teste',
    '144_o_lead_do_portal_avisa',
    '146_o_resumo_da_passagem',
    '147_a_ia_retoma_o_contato',
    '152_quem_recebe_avisos',
    '153_o_caminho_do_lead_dos_portais',
    '156_o_lembrete_da_visita',
    '170_o_convite_da_agenda',
    '172_o_whatsapp_do_portal_vira_lead',
    '173_a_porta_dos_leads',
    '174_largura_e_comprimento_do_terreno',
    '182_o_painel_do_dia',
    '184_todas_as_fotos_do_canal_pro',
    '185_o_email_do_cliente',
    '186_origem_e_interesse',
    '187_a_troca_da_arbo_segura',
    '197_a_ia_procura_o_lugar_no_mapa',
    '198_o_portal_de_cada_lead',
    '205_a_veracidade_fora_do_pedido',
    '231_os_lotes_de_clientes',
    '232_a_mensagem_ao_lote',
    '247_o_lote_da_prospeccao',
    '248_a_avaliadora_confere_a_temperatura',
    '255_conferir_o_mercado_da_semana',
    '257_o_numero_do_portal_na_lista',
    '258_leads_com_situacao_real',
    '259_leads_correcoes_da_revisao',
    '270_a_ficha_do_anuncio',
    '274_a_ia_le_a_ficha_do_anuncio',
    '275_a_decisao_lembra_uma_vez',
    '277_os_modelos_da_retomada',
    '278_o_esquema_analitico',
  ],
};

const TRAVA_DA_IMOVA = /raise exception 'pgTAP \d+ é da Imova/;

/* ---------------------------------------------------------------------------------------------
 * O QUE O `db lint` ACUSA E NÃO É DEFEITO
 *
 * O lint lê a função inteira, sem saber que um `if` de empresa impede o trecho de rodar. Só
 * entra aqui função conferida à mão, com o porquê. O resto reprova o CI.
 * ------------------------------------------------------------------------------------------- */
const LINT_CONFERIDO = {
  komune: {
    'app.avisos_push_rodar':
      'só chama avisos_push_varrer_leads quando a empresa é a imova e a função existe',
    'app.ia_vantagens_de_mercado': 'devolve vazio na primeira linha quando a empresa não é a imova',
  },
  imova: {},
};

function parar(mensagem) {
  console.error(`✋ ${mensagem}`);
  process.exit(1);
}

/** 'komune', 'imova' ou 'as duas', para cada arquivo de teste. Para se uma lista estiver velha. */
function donoDeCadaTeste() {
  const nomes = readdirSync(join(RAIZ, 'supabase/tests'))
    .filter((f) => f.endsWith('.sql'))
    .map((f) => f.slice(0, -'.sql'.length));
  const donos = new Map(nomes.map((n) => [n, 'as duas']));
  const marcar = (nome, dono, onde) => {
    if (!donos.has(nome))
      parar(`${onde}: "${nome}" não existe em supabase/tests (mudou de nome?).`);
    if (donos.get(nome) !== 'as duas')
      parar(`${onde}: "${nome}" já está marcado (${donos.get(nome)}).`);
    donos.set(nome, dono);
  };
  for (const n of nomes) {
    if (TRAVA_DA_IMOVA.test(readFileSync(join(RAIZ, `supabase/tests/${n}.sql`), 'utf8'))) {
      marcar(n, 'imova', 'trava');
    }
  }
  for (const n of Object.values(SO_DA_KOMUNE).flat()) marcar(n, 'komune', 'SO_DA_KOMUNE');
  for (const n of Object.values(SO_DA_IMOVA).flat()) marcar(n, 'imova', 'SO_DA_IMOVA');
  return donos;
}

/** O `config.toml` do repositório com o que muda neste banco. Para se uma linha sumir de lá. */
function configuracao(empresa) {
  const { seed, portas } = EMPRESAS[empresa];
  let texto = readFileSync(join(RAIZ, 'supabase/config.toml'), 'utf8');
  const trocar = (de, para) => {
    if (!de.test(texto))
      parar(`supabase/config.toml: não achei ${de}. Ajuste scripts/banco-de-teste.mjs.`);
    texto = texto.replace(de, para);
  };
  trocar(/^project_id = .*$/m, `project_id = "teste-${empresa}"`);
  // Todas as portas (543xx) saem do caminho do banco de desenvolvimento.
  texto = texto.replace(/^((?:\w+_)?port = )\d{3}(\d\d)$/gm, `$1${portas}$2`);
  trocar(/^sql_paths = .*$/m, `sql_paths = ["${seed}"]`);
  // O retrato do esquema que o CLI tira depois do seed (pg-delta, para `db diff`) leva quase
  // dois minutos no CI, e nada aqui o usa.
  trocar(/^(\[experimental\.pgdelta\]\nenabled = )true$/m, '$1false');
  return texto;
}

function preparar(empresa, pasta) {
  if (!pasta) parar('Diga a pasta: preparar <komune|imova> <pasta nova>.');
  const destino = join(resolve(pasta), 'supabase');
  if (existsSync(destino)) parar(`${destino} já existe. Use uma pasta nova.`);
  const donos = donoDeCadaTeste();
  const config = configuracao(empresa);

  mkdirSync(destino, { recursive: true });
  for (const parte of ['migrations', 'empresas', 'seed.sql']) {
    cpSync(join(RAIZ, 'supabase', parte), join(destino, parte), { recursive: true });
  }
  writeFileSync(join(destino, 'config.toml'), config);

  const versoes = readdirSync(join(destino, 'migrations')).map((f) => f.split('_')[0]);
  if (!versoes.includes(MIGRACAO_DA_IDENTIDADE) || versoes.includes(LOGO_DEPOIS)) {
    parar(`supabase/migrations: esperava ${MIGRACAO_DA_IDENTIDADE} e nada em ${LOGO_DEPOIS}.`);
  }
  writeFileSync(
    join(destino, `migrations/${LOGO_DEPOIS}_identidade_do_banco_de_teste.sql`),
    `-- Escrito por scripts/banco-de-teste.mjs: em produção, é aqui que o banco soube de quem é.\nselect app.definir_identidade('${empresa}');\n`,
  );

  mkdirSync(join(destino, 'tests'));
  const daqui = [...donos].filter(([, dono]) => dono === empresa || dono === 'as duas');
  for (const [nome] of daqui) {
    cpSync(join(RAIZ, `supabase/tests/${nome}.sql`), join(destino, `tests/${nome}.sql`));
  }
  const so = daqui.filter(([, dono]) => dono === empresa).length;
  console.log(
    `Banco de teste da ${empresa} em ${destino}: ${versoes.length} migrações, ` +
      `${daqui.length} arquivos de teste (${so} só dela, ${daqui.length - so} das duas empresas).`,
  );
}

/** Lê a saída JSON do `supabase db lint` e reprova o erro que não foi conferido. */
function esquema(empresa, arquivo) {
  if (!arquivo) parar('Diga o arquivo: esquema <komune|imova> <saída do db lint>.');
  const bruto = readFileSync(arquivo, 'utf8');
  const inicio = bruto.search(/[[{]/);
  if (inicio < 0) parar(`${arquivo} não tem a saída JSON do db lint.`);
  const lido = JSON.parse(bruto.slice(inicio));
  const funcoes = Array.isArray(lido) ? lido : lido.results;
  if (!Array.isArray(funcoes)) parar(`${arquivo}: não reconheci o formato da saída do db lint.`);

  const conferidas = LINT_CONFERIDO[empresa];
  const comErro = new Set();
  let avisos = 0;
  let erros = 0;
  for (const f of funcoes) {
    for (const i of f.issues ?? []) {
      if (i.level !== 'error') {
        avisos += 1;
        continue;
      }
      comErro.add(f.function);
      if (conferidas[f.function]) continue;
      erros += 1;
      console.log(`::error::${f.function}: ${i.message}`);
    }
  }
  for (const nome of Object.keys(conferidas)) {
    if (!comErro.has(nome)) {
      console.log(
        `::warning::${nome} não dá mais erro: tire de LINT_CONFERIDO (scripts/banco-de-teste.mjs).`,
      );
    }
  }
  const poupadas = Object.keys(conferidas).filter((n) => comErro.has(n));
  console.log(
    `db lint da ${empresa}: ${erros} erro(s), ${avisos} aviso(s)` +
      (poupadas.length ? `; já conferidas à mão: ${poupadas.join(', ')}.` : '.'),
  );
  if (erros) process.exit(1);
}

const [comando, empresa, alvo] = process.argv.slice(2);
if (!EMPRESAS[empresa])
  parar('Uso: node scripts/banco-de-teste.mjs <preparar|esquema> <komune|imova> <pasta|arquivo>');
if (comando === 'preparar') preparar(empresa, alvo);
else if (comando === 'esquema') esquema(empresa, alvo);
else parar(`Comando "${comando}" não existe: preparar ou esquema.`);
