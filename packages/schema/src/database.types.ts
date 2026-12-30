export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  app: {
    Tables: {
      identidade: {
        Row: {
          definida_em: string
          empresa: string
          unica: boolean
        }
        Insert: {
          definida_em?: string
          empresa: string
          unica?: boolean
        }
        Update: {
          definida_em?: string
          empresa?: string
          unica?: boolean
        }
        Relationships: []
      }
      mercado_sorteio_trabalho: {
        Row: {
          anuncio: string | null
          chave: number | null
          estrato: string | null
          fonte: string | null
          item_ref: string | null
          item_tipo: string | null
          link: string | null
          peso: number | null
          preco: number | null
          resumo: Json | null
        }
        Insert: {
          anuncio?: string | null
          chave?: number | null
          estrato?: string | null
          fonte?: string | null
          item_ref?: string | null
          item_tipo?: string | null
          link?: string | null
          peso?: number | null
          preco?: number | null
          resumo?: Json | null
        }
        Update: {
          anuncio?: string | null
          chave?: number | null
          estrato?: string | null
          fonte?: string | null
          item_ref?: string | null
          item_tipo?: string | null
          link?: string | null
          peso?: number | null
          preco?: number | null
          resumo?: Json | null
        }
        Relationships: []
      }
      mercado_verificar_anc: {
        Row: {
          area_ref: number | null
          foto: unknown
          id: string
          lat: number | null
          lng: number | null
          loc: string | null
          membros: number | null
          modo: string | null
          preco: number | null
          quartos: number | null
          regiao_id: string | null
          rua: string | null
          sub: string | null
        }
        Insert: {
          area_ref?: number | null
          foto?: unknown
          id: string
          lat?: number | null
          lng?: number | null
          loc?: string | null
          membros?: number | null
          modo?: string | null
          preco?: number | null
          quartos?: number | null
          regiao_id?: string | null
          rua?: string | null
          sub?: string | null
        }
        Update: {
          area_ref?: number | null
          foto?: unknown
          id?: string
          lat?: number | null
          lng?: number | null
          loc?: string | null
          membros?: number | null
          modo?: string | null
          preco?: number | null
          quartos?: number | null
          regiao_id?: string | null
          rua?: string | null
          sub?: string | null
        }
        Relationships: []
      }
      mercado_verificar_v: {
        Row: {
          estado: string | null
          grupo: string | null
          id: string
          marcas: string[] | null
          motivo: string | null
          nosso: string | null
          possivel: boolean | null
        }
        Insert: {
          estado?: string | null
          grupo?: string | null
          id: string
          marcas?: string[] | null
          motivo?: string | null
          nosso?: string | null
          possivel?: boolean | null
        }
        Update: {
          estado?: string | null
          grupo?: string | null
          id?: string
          marcas?: string[] | null
          motivo?: string | null
          nosso?: string | null
          possivel?: boolean | null
        }
        Relationships: []
      }
    }
    Views: {
      deal_cards: {
        Row: {
          card: Json | null
          deal_id: string | null
          next_action_at: string | null
          next_action_state: string | null
          org_deleted_at: string | null
          organization_id: string | null
          organization_name: string | null
          owner_id: string | null
          pipeline_id: number | null
          search_name: string | null
          stage_id: number | null
        }
        Relationships: []
      }
      portas: {
        Row: {
          aberta: boolean | null
          activity_id: string | null
          batida: boolean | null
          channel: Database["app"]["Enums"]["channel"] | null
          deal_id: string | null
          desfecho: string | null
          dia: string | null
          hora: number | null
          occurred_at: string | null
          organization_id: string | null
          outcome_id: number | null
          sem_desfecho: boolean | null
          superficie: Database["app"]["Enums"]["interaction_surface"] | null
          type: Database["app"]["Enums"]["activity_type"] | null
          user_id: string | null
        }
        Relationships: [
          {
            foreignKeyName: "activities_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deal_cards"
            referencedColumns: ["deal_id"]
          },
        ]
      }
      portas_contadas: {
        Row: {
          aberta: boolean | null
          aberta_conta: boolean | null
          activity_id: string | null
          batida: boolean | null
          batida_conta: boolean | null
          channel: Database["app"]["Enums"]["channel"] | null
          deal_id: string | null
          desfecho: string | null
          dia: string | null
          hora: number | null
          occurred_at: string | null
          organization_id: string | null
          outcome_id: number | null
          sem_desfecho: boolean | null
          superficie: Database["app"]["Enums"]["interaction_surface"] | null
          type: Database["app"]["Enums"]["activity_type"] | null
          user_id: string | null
        }
        Relationships: [
          {
            foreignKeyName: "activities_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deal_cards"
            referencedColumns: ["deal_id"]
          },
        ]
      }
    }
    Functions: {
      aberturas_do_dia: {
        Args: {
          p_channel: Database["app"]["Enums"]["channel"]
          p_dia: string
          p_numero?: string
        }
        Returns: number
      }
      abrir_proximo_toque: { Args: { p_enrollment: string }; Returns: Json }
      acompanha: { Args: { p_alvo: string }; Returns: boolean }
      admin_ou_gestor: { Args: never; Returns: boolean }
      ai_alerta_orcamento: { Args: never; Returns: Json }
      ai_custo: {
        Args: {
          p_batch?: boolean
          p_cache_read?: number
          p_cache_write?: number
          p_model: string
          p_tokens_in: number
          p_tokens_out: number
        }
        Returns: number
      }
      ai_gasto_do_mes: { Args: { p_ref?: string }; Returns: Json }
      anuncio_editavel: {
        Args: { a: Database["public"]["Tables"]["anuncios"]["Row"] }
        Returns: boolean
      }
      anuncio_pendencias: { Args: { p_id: string }; Returns: string[] }
      anuncio_proximo_codigo: { Args: { p_tag: string }; Returns: string }
      anuncio_tag_do_codigo: { Args: { p_codigo: string }; Returns: string }
      anuncio_tag_do_tipo: { Args: { p_tipo: string }; Returns: string }
      anuncio_tag_valida: { Args: { p: string }; Returns: boolean }
      anuncio_tipo: {
        Args: { p_tipo: string }
        Returns: {
          area: string
          pede_banheiros: boolean
          pede_quartos: boolean
          uso: string
          vrsync: string
        }[]
      }
      anuncio_tipo_existe: { Args: { p_tipo: string }; Returns: boolean }
      aplicar_retencao: { Args: never; Returns: Json }
      aposentar_etapa: {
        Args: { p_etapa: string; p_funil: string; p_sucessora: string }
        Returns: number
      }
      atendimento_liga: { Args: { p_chave: string }; Returns: boolean }
      atitude_calcular: {
        Args: { p_agora?: string; p_conversation_id: string }
        Returns: {
          antes_de_esfriar: string
          decai_em: string
          desde: string
          etiqueta: string
          motivo: string
        }[]
      }
      atitude_config: { Args: never; Returns: Json }
      atitude_dia: { Args: { p_em: string }; Returns: string }
      atitude_gravar: {
        Args: { p_agora?: string; p_conversation_id: string; p_por?: string }
        Returns: undefined
      }
      atitude_rotulo: { Args: { p_etiqueta: string }; Returns: string }
      atitudes_recalcular: { Args: { p_limite?: number }; Returns: number }
      ausencia_responder: { Args: { p_message_id: string }; Returns: Json }
      aviso_da_conversa: {
        Args: { p_ate?: string; p_conversation_id: string }
        Returns: Database["public"]["Tables"]["messages"]["Row"]
        SetofOptions: {
          from: "*"
          to: "messages"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      aviso_ligacao_ativo: { Args: never; Returns: boolean }
      aviso_ligacao_enfileirar: {
        Args: { p_attempt_id: string }
        Returns: Json
      }
      aviso_ligacao_lote: { Args: never; Returns: string }
      aviso_ligacao_motivo: { Args: { p_attempt_id: string }; Returns: string }
      aviso_ligacao_pede: {
        Args: { p_resultado: Database["app"]["Enums"]["call_result"] }
        Returns: boolean
      }
      aviso_ligacao_vencer: { Args: never; Returns: number }
      binomial_acumulada: {
        Args: { n: number; p: number; x: number }
        Returns: number
      }
      business_days: { Args: { p_ate: string; p_de: string }; Returns: number }
      cadencias_agendar: { Args: never; Returns: number }
      cadencias_encerrar_silencio: { Args: never; Returns: number }
      call_batch_is_mine: { Args: { p_batch: string }; Returns: boolean }
      call_batch_is_visible: { Args: { p_batch: string }; Returns: boolean }
      call_candidates: {
        Args: {
          p_categoria_ids: number[]
          p_ordem: Database["app"]["Enums"]["call_order"]
          p_pipeline_id: number
          p_seed: number
          p_temperatura_origem: Database["app"]["Enums"]["temperature"]
        }
        Returns: {
          contact_id: string
          deal_id: string
          motivo: string
          ordem: number
          organization_id: string
          phone_e164: string
          stage_id: number
        }[]
      }
      call_window: { Args: { p_at?: string }; Returns: Json }
      call_window_hours: {
        Args: { p_dow: number }
        Returns: {
          ate: number
          de: number
        }[]
      }
      can_write: { Args: never; Returns: boolean }
      categoria_na_fonte_do_candidato: {
        Args: { p_candidate_id: string }
        Returns: string
      }
      categoria_por_radical: { Args: { p_nome: string }; Returns: number }
      chave_catalogo: { Args: { t: string }; Returns: string }
      clopper_pearson_sup: {
        Args: { alfa?: number; n: number; x: number }
        Returns: number
      }
      cnpj_is_valid: { Args: { c: string }; Returns: boolean }
      compute_temperature: {
        Args: {
          p_last_activity_at: string
          p_last_intent: string
          p_override: number
          p_stage_temperature: Database["app"]["Enums"]["temperature"]
          p_status: Database["app"]["Enums"]["deal_status"]
        }
        Returns: Record<string, unknown>
      }
      condicao_do_passo: {
        Args: { p_enrollment_id: string; p_step_id: number }
        Returns: Json
      }
      contact_is_visible: { Args: { p_contact: string }; Returns: boolean }
      conversa_visivel: {
        Args: { p_conversation_id: string }
        Returns: boolean
      }
      conversas_esperando_gente: {
        Args: { p_de_quem?: string }
        Returns: {
          conversation_id: string
          de_quem: string
          deal_id: string
          desde: string
          janela_expira_em: string
          organization_id: string
        }[]
      }
      corpo_fixo_de_optout: { Args: { p_body: string }; Returns: string }
      cpf_is_valid: { Args: { c: string }; Returns: boolean }
      cumprimento_lote: { Args: never; Returns: string }
      cumprimento_na_fila: { Args: never; Returns: number }
      data_pt: { Args: { p_data: string }; Returns: string }
      ddd_br_valido: { Args: { p: string }; Returns: boolean }
      ddd_da_regiao: { Args: { p_phone: string }; Returns: boolean }
      deal_set_intent: {
        Args: {
          p_at: string
          p_claim?: boolean
          p_deal_id: string
          p_intent: string
        }
        Returns: boolean
      }
      definir_identidade: {
        Args: { p_banco_com_dados?: boolean; p_empresa: string }
        Returns: string
      }
      dia_util_de_operacao: { Args: { p_at?: string }; Returns: boolean }
      dlq_drenar: { Args: { p_qty?: number }; Returns: Json }
      e_o_worker: { Args: never; Returns: boolean }
      eh_dia_util: { Args: { p_dia: string }; Returns: boolean }
      email_de: { Args: { p_user_id: string }; Returns: string }
      empresa_texto: { Args: { p_chave: string }; Returns: string }
      encerrar_lotes_avulsos: { Args: never; Returns: number }
      encerrar_matricula: {
        Args: {
          p_enrollment: string
          p_motivo: string
          p_status?: Database["app"]["Enums"]["cadence_status"]
        }
        Returns: undefined
      }
      encerrar_por_silencio: {
        Args: { p_enrollment: string }
        Returns: undefined
      }
      endereco_br: { Args: { t: string }; Returns: Json }
      entrada_da_ligacao: {
        Args: { p_stage_id: number; p_variante: string }
        Returns: string
      }
      envio_acoes_validas: {
        Args: { p_acoes: Json; p_botoes: Json }
        Returns: boolean
      }
      envio_assinante: {
        Args: {
          p_atendentes: string[]
          p_dono: string
          p_modo: string
          p_posicao: number
          p_quem_cria: string
        }
        Returns: string
      }
      envio_campos_da_ficha: {
        Args: { p_organization_id: string }
        Returns: Json
      }
      envio_contagem: { Args: { p_id: string }; Returns: Json }
      envio_montar: {
        Args: {
          p_assinante: string
          p_modelo_id: number
          p_organization_id: string
          p_texto: string
          p_tipo: string
          p_variaveis: Json
        }
        Returns: Json
      }
      envio_motivo_de_espera: { Args: { p_motivo: string }; Returns: boolean }
      envio_publico: {
        Args: { p_filtro: Json }
        Returns: {
          bloqueio: string
          cadastrado_komune: boolean
          categoria: string
          cidade: string
          etapa: string
          nome: string
          organization_id: string
          responsavel: string
          situacao: string
          temperatura: string
          tipo: string
          ultimo_envio: string
        }[]
      }
      envio_resposta_ao_botao: { Args: { p_message_id: string }; Returns: Json }
      envio_um: {
        Args: {
          p_envio: Database["public"]["Tables"]["envios_em_massa"]["Row"]
          p_item: Database["public"]["Tables"]["envios_em_massa_itens"]["Row"]
        }
        Returns: Json
      }
      envios_em_massa_rodar: { Args: never; Returns: number }
      esteira_concluir: {
        Args: { p_key: string; p_msg_id: number; p_queue: string }
        Returns: boolean
      }
      esteira_enfileirar: {
        Args: {
          p_batch_id?: string
          p_delay?: number
          p_key: string
          p_payload: Json
          p_queue: string
        }
        Returns: Json
      }
      esteira_falhar: {
        Args: {
          p_erro: string
          p_key: string
          p_msg_id: number
          p_queue: string
        }
        Returns: Json
      }
      esteira_ler: {
        Args: { p_qty?: number; p_queue: string }
        Returns: unknown[]
        SetofOptions: {
          from: "*"
          to: "message_record"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      esvaziar_quadro: { Args: { p_motivo: string }; Returns: Json }
      exigir_empresa: { Args: { p_empresa: string }; Returns: undefined }
      expirar_reservas: { Args: never; Returns: number }
      ficha_para_busca_de_telefone: {
        Args: { p_organization_id: string }
        Returns: Json
      }
      find_org_matches: {
        Args: { n: Json; p_threshold?: number }
        Returns: {
          confidence: number
          organization_id: string
          reason: string
        }[]
      }
      flags_externas: { Args: never; Returns: string[] }
      frase_variacao_semanal: { Args: { p_numero: Json }; Returns: string }
      goal_bounds: {
        Args: {
          p_period: Database["app"]["Enums"]["goal_period"]
          p_ref: string
        }
        Returns: {
          period_end: string
          period_start: string
        }[]
      }
      gravar_segredo: {
        Args: { p_descricao?: string; p_nome: string; p_valor: string }
        Returns: undefined
      }
      grupo_janela_aberta: { Args: { p_grupo_id: string }; Returns: boolean }
      grupo_linha_de_sistema: {
        Args: {
          p_evento: string
          p_grupo_id: string
          p_quando: string
          p_wa_id: string
        }
        Returns: undefined
      }
      grupo_pedir: {
        Args: { p_dados?: Json; p_grupo_id: string; p_tipo: string }
        Returns: number
      }
      grupo_posso: { Args: never; Returns: boolean }
      ia_alvo_do_trabalho: {
        Args: { p_payload: Json }
        Returns: {
          contact_id: string
          organization_id: string
        }[]
      }
      ia_campo_vazio: {
        Args: { p_campo: string; p_org: string }
        Returns: boolean
      }
      ia_cancelar_trabalhos: {
        Args: { p_organization_id: string }
        Returns: number
      }
      ia_candidatos_para_triar: { Args: { p_limite?: number }; Returns: Json }
      ia_conversas_para_analisar: {
        Args: { p_limite?: number }
        Returns: {
          conversation_id: string
          mensagens_novas: number
          pendente_desde: string
        }[]
      }
      ia_dia_por_extenso: { Args: { p_dia: string }; Returns: string }
      ia_enfileirar: {
        Args: { p_key: string; p_payload: Json; p_purpose: string }
        Returns: Json
      }
      ia_enfileirar_analises: { Args: { p_limite?: number }; Returns: number }
      ia_enfileirar_pulso: { Args: { p_dia?: string }; Returns: number }
      ia_enfileirar_resumo: { Args: { p_attempt_id: string }; Returns: Json }
      ia_entrada_da_ficha: {
        Args: { p_conversation_id: string }
        Returns: Json
      }
      ia_gasto_bloqueado_para: { Args: never; Returns: string[] }
      ia_gravar_ficha: {
        Args: {
          p_ai_run_id?: number
          p_ate_message_id?: string
          p_conversation_id: string
          p_prompt_version?: string
          p_saida: Json
        }
        Returns: Json
      }
      ia_gravar_pulso: {
        Args: {
          p_ai_run_id?: number
          p_dia: string
          p_escopo: string
          p_metricas: Json
          p_prompt_version?: string
          p_saida: Json
          p_user: string
        }
        Returns: string
      }
      ia_mensagem_da_conversa: {
        Args: { p_conversation: string; p_message: string }
        Returns: boolean
      }
      ia_pode_gastar: { Args: { p_purpose: string }; Returns: Json }
      ia_prazo: { Args: { p_texto: string }; Returns: string }
      ia_pulso_entrada: {
        Args: { p_dia?: string; p_escopo?: string; p_user?: string }
        Returns: Json
      }
      ia_retomar_adiados: { Args: { p_limite?: number }; Returns: number }
      ia_trabalho_suprimido: {
        Args: { p_payload: Json; p_purpose: string }
        Returns: Json
      }
      ia_uuid: { Args: { p_texto: string }; Returns: string }
      ia_vantagens_de_mercado: {
        Args: { p_conversation_id: string }
        Returns: Json
      }
      importacao_canal: {
        Args: { t: string }
        Returns: Database["app"]["Enums"]["channel"]
      }
      importacao_categoria: { Args: { t: string }; Returns: Json }
      importacao_cidade: { Args: { t: string }; Returns: Json }
      importacao_data: { Args: { t: string }; Returns: string }
      importacao_etapa: {
        Args: { p_pipeline: number; t: string }
        Returns: Json
      }
      importacao_fonte: { Args: { t: string }; Returns: Json }
      importacao_normalizar: { Args: { p: Json }; Returns: Json }
      importacao_pessoa: { Args: { t: string }; Returns: Json }
      iniciadas_pela_empresa: {
        Args: { p_ate: string; p_de: string; p_numero: string }
        Returns: number
      }
      instante_local: {
        Args: { p_dia: string; p_hora: number }
        Returns: string
      }
      interaction_surface: {
        Args: {
          p_channel: Database["app"]["Enums"]["channel"]
          p_type: Database["app"]["Enums"]["activity_type"]
        }
        Returns: Database["app"]["Enums"]["interaction_surface"]
      }
      is_admin: { Args: never; Returns: boolean }
      is_manager: { Args: never; Returns: boolean }
      is_shared_web_host: { Args: { d: string }; Returns: boolean }
      is_suppressed: {
        Args: { p_cnpj?: string; p_instagram?: string; p_phone?: string }
        Returns: boolean
      }
      is_suppressed_target: {
        Args: { p_contact_id?: string; p_organization_id: string }
        Returns: boolean
      }
      itens_restantes_do_lote: { Args: { p_batch: string }; Returns: number }
      ja_respondeu: { Args: { p_organization_id: string }; Returns: boolean }
      janela_de_24h_aberta: {
        Args: { p_conversation_id: string; p_quando?: string }
        Returns: boolean
      }
      janela_do_canal: {
        Args: {
          p_at?: string
          p_channel: Database["app"]["Enums"]["channel"]
          p_respondeu?: boolean
        }
        Returns: Json
      }
      k_max_sinal: { Args: { alfa?: number; n: number }; Returns: number }
      komune_aplicar_evento: {
        Args: { p_delivery_id: string; p_payload: Json }
        Returns: Json
      }
      komune_descartar: {
        Args: { p_motivo: string; p_msg_id: number; p_outbox_id: string }
        Returns: boolean
      }
      komune_enfileirar: {
        Args: { p_motivo?: string; p_pre_registration_id: string }
        Returns: Json
      }
      komune_falha: {
        Args: {
          p_erro: string
          p_http_status?: number
          p_msg_id: number
          p_outbox_id: string
        }
        Returns: Json
      }
      komune_motivo_de_recusa: {
        Args: { p_outbox_id: string }
        Returns: string
      }
      komune_payload: { Args: { p_pre_registration_id: string }; Returns: Json }
      komune_proximos: { Args: { p_qty?: number }; Returns: Json }
      komune_push_disparar: { Args: never; Returns: Json }
      komune_sucesso: {
        Args: {
          p_http_status: number
          p_komune_supplier_id?: string
          p_msg_id: number
          p_outbox_id: string
        }
        Returns: Json
      }
      lead_automatico: { Args: { p_conversation_id: string }; Returns: Json }
      lgpd_dossie: { Args: { p_organization_id: string }; Returns: Json }
      limpar_fichas_de_teste: { Args: { p_motivo: string }; Returns: Json }
      limpar_sem_numero: { Args: { p_motivo: string }; Returns: Json }
      lista_da_base: { Args: { p_base: Json }; Returns: string }
      lista_de_etapas: { Args: { p_lista: Json }; Returns: string }
      mask_phone: { Args: { p: string }; Returns: string }
      mercado_amostra_em_dia: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      mercado_argumentos_suspender: {
        Args: { p_anuncio: string; p_item: string; p_motivo: string }
        Returns: number
      }
      mercado_argumentos_vencer: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      mercado_bruto_permitido: {
        Args: { p_bruto: Json; p_nivel?: number }
        Returns: Json
      }
      mercado_carteira: {
        Args: Record<PropertyKey, never>
        Returns: {
          anuncio_id: string
          area_ref: number
          area_total: number
          area_util: number
          bairro: string
          cidade: string
          codigo: string
          logradouro: string
          negocio: string
          origem: string
          preco_aluguel: number
          preco_venda: number
          quartos: number
          regiao_id: string
          situacao: string
          sub: string
          tipo: string
        }[]
      }
      mercado_coleta_enfileirar: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      mercado_config: { Args: Record<PropertyKey, never>; Returns: Json }
      mercado_confrontar_celulas: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      mercado_confronto_fipezap: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      mercado_ficha: { Args: { p_codigo: string }; Returns: Json }
      mercado_ficha_hash: { Args: { p_codigo: string }; Returns: string }
      mercado_fontes_em_quarentena: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      mercado_hoje: { Args: Record<PropertyKey, never>; Returns: string }
      mercado_ia_clientes: { Args: Record<PropertyKey, never>; Returns: boolean }
      mercado_ligado: { Args: Record<PropertyKey, never>; Returns: boolean }
      mercado_limpar_texto: { Args: { p_texto: string }; Returns: string }
      mercado_liquidez: {
        Args: {
          p_dias?: number
          p_modo?: string
          p_regiao: string
          p_sub: string
        }
        Returns: {
          acompanhados: number
          ativos: number
          baixaram_preco: number
          coletas: number
          desde: string
          leitura: string
          mediana_dias_ate_sair: number
          queda_media_pct: number
          sairam: number
        }[]
      }
      mercado_m2: {
        Args: {
          p_area_max?: number
          p_area_min?: number
          p_modo?: string
          p_regiao: string
          p_sub: string
          p_vizinhos?: boolean
        }
        Returns: {
          amostra: string
          maximo: number
          media: number
          mediana: number
          minimo: number
          n: number
          n_suspeitos: number
          q1: number
          q3: number
          regioes: string[]
        }[]
      }
      mercado_menciona: {
        Args: { p_nomes: Json; p_texto: string }
        Returns: boolean
      }
      mercado_nomeia_fonte: { Args: { p_texto: string }; Returns: boolean }
      mercado_numeros_perto: {
        Args: { p_lim: number; p_novo: Json; p_ref: Json }
        Returns: boolean
      }
      mercado_obra_valida_ate: {
        Args: { p_fase: string; p_publicado_em: string; p_tipo: string }
        Returns: string
      }
      mercado_par_vigente: {
        Args: {
          p_decisao: string
          p_preco_atual: number
          p_preco_decisao: number
        }
        Returns: boolean
      }
      mercado_preco_bloqueado: { Args: { p_codigo: string }; Returns: boolean }
      mercado_proximidade_usavel: {
        Args: { p: Database["public"]["Tables"]["mercado_proximidades"]["Row"] }
        Returns: boolean
      }
      mercado_regiao_do_bairro: {
        Args: { p_bairro: string; p_cidade: string }
        Returns: string
      }
      mercado_regioes_da_conta: {
        Args: { p_regiao: string; p_vizinhos: boolean }
        Returns: string[]
      }
      mercado_regra_num: {
        Args: { p_caminho: string[]; p_padrao?: number }
        Returns: number
      }
      mercado_regras: { Args: Record<PropertyKey, never>; Returns: Json }
      mercado_rodada: { Args: Record<PropertyKey, never>; Returns: string }
      mercado_rotina_diaria: { Args: Record<PropertyKey, never>; Returns: Json }
      mercado_saude_fontes: {
        Args: { p_semana?: string }
        Returns: {
          conferidos_8s: number
          conferidos_semana: number
          cp_sup_8s: number
          desatualizados_semana: number
          erros_8s: number
          erros_semana: number
          estado: string
          fonte: string
          semana: string
          taxa_8s: number
        }[]
      }
      mercado_semana: { Args: { p_data?: string }; Returns: string }
      mercado_sortear_amostra: { Args: { p_semana?: string }; Returns: number }
      mercado_sorteio_u: { Args: { p_semente: string }; Returns: number }
      mercado_sub: {
        Args: {
          p_area_ref: number
          p_atributos: Json
          p_subtipo: string
          p_tipo: string
          p_titulo: string
        }
        Returns: string
      }
      mercado_tem_link_bloqueado: { Args: { p_item: Json }; Returns: boolean }
      mercado_texto_chave: { Args: { p_texto: string }; Returns: string }
      mercado_texto_molde: { Args: { p_texto: string }; Returns: string }
      mercado_texto_proibido: { Args: { p_texto: string }; Returns: boolean }
      mercado_tipo_base: { Args: { p_tipo: string }; Returns: string }
      mercado_url_bloqueada: { Args: { p_url: string }; Returns: boolean }
      mercado_url_canonica: { Args: { p_url: string }; Returns: string }
      mercado_validade_anuncios: {
        Args: { p_base: string; p_regiao: string }
        Returns: string
      }
      mercado_vantagens_do_imovel: { Args: { p_codigo: string }; Returns: Json }
      mercado_vantagens_para_ia: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      mercado_verificar: { Args: Record<PropertyKey, never>; Returns: Json }
      mesclar_candidato: {
        Args: {
          p_batch_id?: string
          p_candidate_id: string
          p_category_id?: number
          p_organization_id: string
          p_reason?: string
        }
        Returns: Json
      }
      modelo_botoes_validos: { Args: { p_botoes: Json }; Returns: boolean }
      modelo_corpo_invalido: { Args: { p_corpo: string }; Returns: string }
      modelo_da_hora: {
        Args: { p_modelo_id: number; p_quando?: string }
        Returns: number
      }
      modelo_parametro_limpo: { Args: { p_valor: string }; Returns: string }
      modelo_renderizar: {
        Args: { p_body: string; p_parametros: Json }
        Returns: string
      }
      modelo_teto_da_variavel: { Args: { p_variavel: string }; Returns: number }
      modelo_variaveis: { Args: { p_body: string }; Returns: string[] }
      motivo_da_fila_vazia: { Args: { p_batch: string }; Returns: Json }
      next_business_day: {
        Args: { p_days?: number; p_from: string }
        Returns: string
      }
      no_vale_na_variante: {
        Args: { p_escopo: string; p_variante: string }
        Returns: boolean
      }
      normalize_cnpj: { Args: { c: string }; Returns: string }
      normalize_instagram: { Args: { h: string }; Returns: string }
      normalize_phone_br: { Args: { p: string }; Returns: string }
      numero_pt: { Args: { p_valor: number }; Returns: string }
      org_is_editable: { Args: { p_org: string }; Returns: boolean }
      org_is_mine: { Args: { p_org: string }; Returns: boolean }
      org_is_visible: { Args: { p_org: string }; Returns: boolean }
      org_na_komune: { Args: { p_org: string }; Returns: boolean }
      outcome_for_call_result: {
        Args: { p_result: Database["app"]["Enums"]["call_result"] }
        Returns: string
      }
      parceiro_excluir_interno: {
        Args: { p_motivo: string; p_organization_id: string; p_por: string }
        Returns: Json
      }
      payload_e_permitido: { Args: { p: Json }; Returns: boolean }
      payload_hash: { Args: { p: Json }; Returns: string }
      percentual_pt: { Args: { p_valor: number }; Returns: string }
      plural_pt: {
        Args: { p_muitos: string; p_n: number; p_um: string }
        Returns: string
      }
      pode_enviar: {
        Args: {
          p_conversation_id: string
          p_primeiro_contato?: boolean
          p_quando?: string
          p_tem_template?: boolean
        }
        Returns: Json
      }
      pode_enviar_confirmacao_optout: {
        Args: {
          p_com_teto?: boolean
          p_conversation_id: string
          p_quando?: string
        }
        Returns: Json
      }
      pode_marcar_para: { Args: { p_alvo: string }; Returns: boolean }
      pode_matricular: { Args: never; Returns: boolean }
      pode_tocar: {
        Args: {
          p_channel: Database["app"]["Enums"]["channel"]
          p_contact: string
          p_org: string
          p_quando?: string
        }
        Returns: Json
      }
      posso_mexer_na_conversa: {
        Args: { p_conversation_id: string }
        Returns: boolean
      }
      prazo_do_lote: {
        Args: { p_inicio: string; p_max_tentativas: number }
        Returns: string
      }
      precadastros_expirar: { Args: never; Returns: number }
      precadastros_lembrete: { Args: never; Returns: number }
      prefill_da_organizacao: {
        Args: { p_organization_id: string }
        Returns: Json
      }
      prefilled_ok: { Args: { p: Json }; Returns: boolean }
      primeiro_nome: { Args: { p_profile: string }; Returns: string }
      primeiros_contatos_do_dia: {
        Args: {
          p_channel: Database["app"]["Enums"]["channel"]
          p_dia: string
          p_numero?: string
        }
        Returns: number
      }
      promover_candidato: {
        Args: {
          p_batch_id?: string
          p_candidate_id: string
          p_category_id?: number
          p_next_action?: string
          p_next_action_at?: string
          p_owner_id?: string
          p_stage_id?: number
        }
        Returns: Json
      }
      propor_categoria_da_fonte: {
        Args: {
          p_agora?: boolean
          p_category_id: number
          p_quem: string
          p_source_id: number
          p_texto: string
        }
        Returns: Json
      }
      proxima_abertura: { Args: { p_dia: string }; Returns: string }
      proxima_abertura_do_canal: {
        Args: {
          p_channel: Database["app"]["Enums"]["channel"]
          p_dia: string
          p_respondeu?: boolean
        }
        Returns: string
      }
      radar_pontuar: {
        Args: {
          p_cand: Database["public"]["Tables"]["supplier_candidates"]["Row"]
        }
        Returns: Json
      }
      rascunhos_expirar: { Args: never; Returns: Json }
      reads_base_pii: { Args: never; Returns: boolean }
      recompute_temperatures: { Args: never; Returns: number }
      recusa_clara: { Args: { p_texto: string }; Returns: boolean }
      recusa_de_matricula: {
        Args: {
          p_cadence_slug: string
          p_deal_id?: string
          p_gancho?: string
          p_organization_id: string
        }
        Returns: Json
      }
      recusa_de_tabulacao: {
        Args: {
          p_contato: string
          p_detalhe: string
          p_evidencia: string
          p_motivo: string
          p_optout: boolean
          p_org: string
        }
        Returns: Json
      }
      recusar_candidato: {
        Args: {
          p_candidate_id: string
          p_nao_contatar?: boolean
          p_reason: string
        }
        Returns: Json
      }
      registrar_busca_de_telefone: {
        Args: {
          p_achou: boolean
          p_organization_id: string
          p_place_id: string
        }
        Returns: Json
      }
      registrar_optout_de_contato: {
        Args: {
          p_canal?: Database["app"]["Enums"]["channel"]
          p_contact_id?: string
          p_evidencia?: string
          p_organization_id: string
        }
        Returns: Json
      }
      registrar_proveniencia: {
        Args: {
          p_action: string
          p_batch_id?: string
          p_collected_at?: string
          p_collector?: string
          p_field: string
          p_lia_version?: string
          p_previous_value?: string
          p_reason?: string
          p_record_id: string
          p_record_type: string
          p_source_id?: number
          p_source_url?: string
          p_tool?: string
        }
        Returns: number
      }
      relatorio_semanal_catalogo: {
        Args: never
        Returns: {
          ajuda: string
          chave: string
          ordem: number
          proxy: boolean
          rotulo: string
        }[]
      }
      relatorio_semanal_comparavel_minimo: { Args: never; Returns: number }
      relatorio_semanal_cron: { Args: never; Returns: string }
      relatorio_semanal_fatos: {
        Args: { p_semana_inicio: string }
        Returns: Json
      }
      relatorio_semanal_gravar: {
        Args: { p_por: string; p_por_id?: string; p_semana_inicio: string }
        Returns: string
      }
      relatorio_semanal_numeros: {
        Args: { p_ate: string; p_de: string }
        Returns: Json
      }
      relatorio_semanal_texto: { Args: { p_fatos: Json }; Returns: string }
      resolver_source_record: {
        Args: { p_source_record_id: string }
        Returns: Json
      }
      reuniao_cancelar_interno: {
        Args: { p_id: string; p_motivo?: string }
        Returns: Json
      }
      reuniao_config: { Args: never; Returns: Json }
      reuniao_gravar:
        | {
            Args: {
              p_conversation_id: string
              p_deal_id: string
              p_formato: string
              p_inicio: string
              p_local: string
              p_observacao: string
              p_por: string
              p_por_id: string
            }
            Returns: Json
          }
        | {
            Args: {
              p_conversation_id: string
              p_deal_id: string
              p_dono: string
              p_formato: string
              p_inicio: string
              p_local: string
              p_observacao: string
              p_por: string
              p_por_id: string
            }
            Returns: Json
          }
      reuniao_horarios_livres: {
        Args: { p_ate: string; p_de: string; p_dono: string; p_limite?: number }
        Returns: {
          fim: string
          inicio: string
        }[]
      }
      reuniao_lembretes_da_vespera: { Args: never; Returns: number }
      reuniao_opcoes: {
        Args: { p_dono: string; p_limite?: number }
        Returns: Json
      }
      reuniao_pode_mexer: {
        Args: { r: Database["public"]["Tables"]["reunioes"]["Row"] }
        Returns: boolean
      }
      reuniao_por_extenso: { Args: { p_inicio: string }; Returns: string }
      reuniao_rampa_adiar: { Args: never; Returns: string }
      reuniao_rampa_ativa: { Args: never; Returns: boolean }
      role: { Args: never; Returns: Database["app"]["Enums"]["user_role"] }
      rota_alvos: {
        Args: { p_assignee: string; p_dia: string }
        Returns: {
          bairro: string
          categoria: string
          cidade: string
          deal_id: string
          due_at: string
          elegivel: boolean
          endereco: string
          etapa: string
          lat: number
          lng: number
          motivo: string
          organizacao: string
          organization_id: string
          precisao: Database["app"]["Enums"]["geo_precision"]
          raio_m: number
          task_id: string
          temperatura: Database["app"]["Enums"]["temperature"]
          titulo: string
        }[]
      }
      saudacao_do_momento: { Args: { p_quando?: string }; Returns: string }
      search_name: { Args: { n: string }; Returns: string }
      sees_all: { Args: never; Returns: boolean }
      segmento_da_ficha: {
        Args: { p_organization_id: string }
        Returns: string
      }
      segredo: { Args: { p_nome: string }; Returns: string }
      sem_assinatura: { Args: { p_texto: string }; Returns: string }
      sem_cpf: { Args: { t: string }; Returns: string }
      setor_da_opcao_do_bot: { Args: { p_chave: string }; Returns: number }
      setor_padrao: { Args: never; Returns: number }
      setor_por_slug: { Args: { p_slug: string }; Returns: number }
      setor_quem_recebe: { Args: { p_setor: number }; Returns: string }
      sha256_hex: { Args: { t: string }; Returns: string }
      stage_for: {
        Args: { p_pipeline_id: number; p_slug: string }
        Returns: Database["public"]["Tables"]["stages"]["Row"][]
        SetofOptions: {
          from: "*"
          to: "stages"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      suppress: {
        Args: {
          p_channel: Database["app"]["Enums"]["channel"]
          p_event_id: string
          p_kind: string
          p_reason: string
          p_value: string
        }
        Returns: undefined
      }
      telefone_legivel: { Args: { p_e164: string }; Returns: string }
      tem_autorizacao_vigente: {
        Args: { p_organization_id: string }
        Returns: boolean
      }
      tem_cpf: { Args: { t: string }; Returns: boolean }
      tem_toque_pendente: {
        Args: { p_contact?: string; p_org: string }
        Returns: boolean
      }
      teto_do_canal: {
        Args: { p_channel: Database["app"]["Enums"]["channel"]; p_dia: string }
        Returns: number
      }
      titulo_da_tentativa: {
        Args: {
          p_feitas: number
          p_label: string
          p_max: number
          p_task: string
        }
        Returns: undefined
      }
      toques_do_dia: {
        Args: { p_channel: Database["app"]["Enums"]["channel"]; p_dia: string }
        Returns: number
      }
      uuid_seguro: { Args: { p_valor: string }; Returns: string }
      validar_roteiro: { Args: { p_arvore: Json }; Returns: string[] }
      variante_da_ligacao: {
        Args: {
          p_batch_id: string
          p_kind: Database["app"]["Enums"]["org_kind"]
        }
        Returns: string
      }
      voz_ativa: { Args: never; Returns: boolean }
      voz_fechar_orfas: { Args: never; Returns: number }
      wa_acao_efeito: {
        Args: {
          a: Database["public"]["Tables"]["wa_acoes"]["Row"]
          p_ok: boolean
          p_resultado: Json
        }
        Returns: undefined
      }
      wa_atraso_do_envio: { Args: { p_message_id: string }; Returns: number }
      wa_avancar_negocio: {
        Args: { p_de: string[]; p_deal_id: string; p_para: string }
        Returns: boolean
      }
      wa_bot_config: { Args: never; Returns: Json }
      wa_bot_de_entrada: { Args: { p_message_id: string }; Returns: Json }
      wa_bot_dizer: {
        Args: { p_codigo: string; p_conversation_id: string }
        Returns: string
      }
      wa_bot_escolha: { Args: { p_texto: string }; Returns: Json }
      wa_bot_falas: {
        Args: { p_conversation_id: string; p_desde: string }
        Returns: number
      }
      wa_bot_freiar: {
        Args: { p_conversation_id: string; p_motivo: string }
        Returns: Json
      }
      wa_bot_pode_falar: {
        Args: { p_conversation_id: string; p_quando?: string }
        Returns: Json
      }
      wa_confirmacao_de_optout: {
        Args: { p_conversation_id: string }
        Returns: Json
      }
      wa_confirmacao_proxima_em: {
        Args: { p_tentativas: number; p_ultima_falha: string }
        Returns: string
      }
      wa_confirmacao_teto: { Args: never; Returns: number }
      wa_confirmacoes_reenfileirar: { Args: { p_qty?: number }; Returns: Json }
      wa_destino_da_ficha: {
        Args: { p_organization_id: string }
        Returns: {
          contact_id: string
          primeiro_nome: string
          telefone: string
        }[]
      }
      wa_enfileirar_envio: { Args: { p_message_id: string }; Returns: Json }
      wa_entrada_completar: {
        Args: { p_extra: Json; p_message_id: string }
        Returns: undefined
      }
      wa_envio_no_funil: {
        Args: { p_organization_id: string; p_template_code: string }
        Returns: Json
      }
      wa_expirar_fila: {
        Args: { p_horas?: number; p_horas_confirmacao?: number }
        Returns: Json
      }
      wa_falha: {
        Args: {
          p_codigo?: string
          p_erro: string
          p_message_id: string
          p_msg_id: number
        }
        Returns: Json
      }
      wa_introduzir: { Args: { p_message_id: string }; Returns: Json }
      wa_komune_abrir: {
        Args: { p_organization_id: string; p_template_id: number }
        Returns: Json
      }
      wa_modelo_ausencia: { Args: never; Returns: number }
      wa_modelo_da_meta: { Args: { p_template_id: number }; Returns: Json }
      wa_modelo_humano: { Args: never; Returns: number }
      wa_modelo_introducao: { Args: never; Returns: number }
      wa_modelos_de_cumprimento: { Args: never; Returns: number[] }
      wa_motivo_de_recusa: {
        Args: {
          p_contact_id?: string
          p_organization_id: string
          p_phone_e164?: string
        }
        Returns: string
      }
      wa_motivo_legivel: {
        Args: { p_motivo: string; p_quando?: string }
        Returns: string
      }
      wa_negocio_da_ficha: {
        Args: { p_organization_id: string }
        Returns: string
      }
      wa_numero_dos_grupos: { Args: never; Returns: string }
      wa_numero_padrao: { Args: never; Returns: string }
      wa_opcao: { Args: { p_chave: string }; Returns: boolean }
      wa_parece_optout: { Args: { p_texto: string }; Returns: boolean }
      wa_proximos: { Args: { p_qty?: number }; Returns: Json }
      wa_registrar_entrada: {
        Args: {
          p_body?: string
          p_business_number: string
          p_media_id?: string
          p_media_mime?: string
          p_occurred_at?: string
          p_peer_nome?: string
          p_peer_phone: string
          p_peer_user_id?: string
          p_type?: Database["app"]["Enums"]["msg_type"]
          p_wamid: string
        }
        Returns: Json
      }
      wa_resposta_ao_aviso: { Args: { p_message_id: string }; Returns: Json }
      wa_resposta_no_funil: { Args: { p_message_id: string }; Returns: Json }
      wa_robo_teto: { Args: never; Returns: Json }
      wa_so_o_cumprimento_saiu: {
        Args: { p_ate?: string; p_conversation_id: string }
        Returns: boolean
      }
      wa_sucesso: {
        Args: {
          p_categoria?: string
          p_custo?: number
          p_message_id: string
          p_msg_id: number
          p_wamid: string
        }
        Returns: boolean
      }
      wa_teto_da_meta: {
        Args: { p_numero?: string; p_quando?: string }
        Returns: Json
      }
      wa_tipo_da_meta: {
        Args: { p_type: string }
        Returns: Database["app"]["Enums"]["msg_type"]
      }
      wa_ultima_recebida: {
        Args: { p_conversation_id: string }
        Returns: string
      }
      website_domain: { Args: { u: string }; Returns: string }
      wilson: { Args: { k: number; n: number; z?: number }; Returns: unknown }
    }
    Enums: {
      activity_type:
        | "call"
        | "visit"
        | "meeting"
        | "message"
        | "note"
        | "email"
        | "stage_change"
        | "system"
      cadence_status: "ativa" | "pausada" | "concluida" | "encerrada"
      call_batch_status: "rascunho" | "ativo" | "pausado" | "encerrado"
      call_item_status: "fila" | "em_andamento" | "concluido" | "devolvido"
      call_order: "prioridade" | "mais_parado" | "aleatorio"
      call_provider: "manual" | "twilio"
      call_result:
        | "atendida_humano"
        | "nao_atendeu"
        | "caixa_postal"
        | "ocupado"
        | "numero_invalido"
        | "chamada_muda"
        | "queda_de_linha"
      candidate_status: "novo" | "aprovado" | "recusado" | "mesclado"
      channel:
        | "whatsapp"
        | "instagram"
        | "email"
        | "phone"
        | "presencial"
        | "other"
      consent_kind:
        | "contact_optin"
        | "contact_optout"
        | "data_use_authorized"
        | "photo_use_authorized"
        | "data_use_revoked"
        | "access_request"
        | "erasure_request"
        | "erasure_done"
      deal_status: "open" | "won" | "lost" | "paused" | "nurturing"
      door_kind: "aberta" | "batida" | "nenhuma"
      geo_precision: "logradouro" | "bairro" | "cidade" | "incerta"
      goal_metric:
        | "new_targets"
        | "doors_knocked"
        | "doors_opened"
        | "calls_made"
        | "replies"
        | "meetings_booked"
        | "meetings_done"
        | "visits_done"
        | "pre_registrations"
        | "published"
      goal_period: "day" | "week" | "month"
      interaction_surface:
        | "whatsapp"
        | "ligacao"
        | "visita"
        | "reuniao"
        | "instagram_dm"
        | "triagem"
      msg_direction: "in" | "out"
      msg_status:
        | "queued"
        | "sent"
        | "delivered"
        | "read"
        | "failed"
        | "received"
      msg_type:
        | "text"
        | "audio"
        | "image"
        | "video"
        | "document"
        | "template"
        | "interactive"
        | "reaction"
        | "system"
        | "location"
        | "contacts"
      org_kind:
        | "fornecedor"
        | "produtor"
        | "cerimonialista"
        | "espaco"
        | "empresa"
        | "outro"
      prereg_status:
        | "pending"
        | "draft_created"
        | "link_sent"
        | "in_progress"
        | "completed"
        | "published"
        | "rejected"
        | "expired"
      review_status: "new" | "approved" | "rejected" | "merged" | "duplicate"
      route_status: "enfileirada" | "pronta" | "falhou"
      source_kind: "scrape" | "import" | "manual" | "api" | "referral"
      task_kind:
        | "call"
        | "visit"
        | "meeting"
        | "message"
        | "follow_up"
        | "other"
      task_status: "todo" | "doing" | "done" | "cancelled"
      temperature: "frio" | "morno" | "quente" | "cliente" | "cliente_ativo"
      touch_status: "pendente" | "feito" | "pulado" | "cancelado"
      user_role:
        | "admin"
        | "gestor"
        | "sdr"
        | "embaixador"
        | "leitura"
        | "financeiro"
        | "bot"
      voice_call_status:
        | "preparando"
        | "chamando"
        | "tocando"
        | "em_ligacao"
        | "finalizada"
        | "nao_atendida"
        | "ocupado"
        | "falha"
        | "cancelada"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      acesso_a_outras_empresas: {
        Row: {
          created_at: string
          created_by: string | null
          empresa: string
          id: number
          user_id: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          empresa: string
          id?: number
          user_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          empresa?: string
          id?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "acesso_a_outras_empresas_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "acesso_a_outras_empresas_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "acesso_a_outras_empresas_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "acesso_a_outras_empresas_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
        ]
      }
      activities: {
        Row: {
          author_kind: string
          body: string | null
          channel: Database["app"]["Enums"]["channel"] | null
          contact_id: string | null
          created_at: string
          deal_id: string | null
          duration_min: number | null
          id: string
          message_id: string | null
          metadata: Json
          occurred_at: string
          organization_id: string | null
          outcome_id: number | null
          type: Database["app"]["Enums"]["activity_type"]
          user_id: string | null
        }
        Insert: {
          author_kind?: string
          body?: string | null
          channel?: Database["app"]["Enums"]["channel"] | null
          contact_id?: string | null
          created_at?: string
          deal_id?: string | null
          duration_min?: number | null
          id?: string
          message_id?: string | null
          metadata?: Json
          occurred_at?: string
          organization_id?: string | null
          outcome_id?: number | null
          type: Database["app"]["Enums"]["activity_type"]
          user_id?: string | null
        }
        Update: {
          author_kind?: string
          body?: string | null
          channel?: Database["app"]["Enums"]["channel"] | null
          contact_id?: string | null
          created_at?: string
          deal_id?: string | null
          duration_min?: number | null
          id?: string
          message_id?: string | null
          metadata?: Json
          occurred_at?: string
          organization_id?: string | null
          outcome_id?: number | null
          type?: Database["app"]["Enums"]["activity_type"]
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "activities_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activities_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activities_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activities_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activities_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activities_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activities_outcome_id_fkey"
            columns: ["outcome_id"]
            isOneToOne: false
            referencedRelation: "interaction_outcomes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activities_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activities_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
        ]
      }
      agenda_avisos: {
        Row: {
          criado_em: string
          detalhe: string | null
          dono_id: string
          id: string
          marcado_por: string | null
          origem: string
          quando: string
          reuniao_id: string | null
          task_id: string | null
          tipo: string
          titulo: string
          visto_em: string | null
        }
        Insert: {
          criado_em?: string
          detalhe?: string | null
          dono_id: string
          id?: string
          marcado_por?: string | null
          origem?: string
          quando: string
          reuniao_id?: string | null
          task_id?: string | null
          tipo: string
          titulo: string
          visto_em?: string | null
        }
        Update: {
          criado_em?: string
          detalhe?: string | null
          dono_id?: string
          id?: string
          marcado_por?: string | null
          origem?: string
          quando?: string
          reuniao_id?: string | null
          task_id?: string | null
          tipo?: string
          titulo?: string
          visto_em?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "agenda_avisos_dono_id_fkey"
            columns: ["dono_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agenda_avisos_dono_id_fkey"
            columns: ["dono_id"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agenda_avisos_marcado_por_fkey"
            columns: ["marcado_por"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agenda_avisos_marcado_por_fkey"
            columns: ["marcado_por"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agenda_avisos_reuniao_id_fkey"
            columns: ["reuniao_id"]
            isOneToOne: false
            referencedRelation: "reunioes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agenda_avisos_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      agenda_convites: {
        Row: {
          anuncio_id: string | null
          calendly_agendamento_id: string | null
          conversation_id: string
          criado_em: string
          criado_por: string | null
          endereco: string | null
          expira_em: string
          id: string
          imovel_codigo: string | null
          link: string
          mensagem_id: string | null
          organization_id: string | null
          pela_ia: boolean
          tipo: string
          token: string
          usado_em: string | null
        }
        Insert: {
          anuncio_id?: string | null
          calendly_agendamento_id?: string | null
          conversation_id: string
          criado_em?: string
          criado_por?: string | null
          endereco?: string | null
          expira_em?: string
          id?: string
          imovel_codigo?: string | null
          link: string
          mensagem_id?: string | null
          organization_id?: string | null
          pela_ia?: boolean
          tipo: string
          token: string
          usado_em?: string | null
        }
        Update: {
          anuncio_id?: string | null
          calendly_agendamento_id?: string | null
          conversation_id?: string
          criado_em?: string
          criado_por?: string | null
          endereco?: string | null
          expira_em?: string
          id?: string
          imovel_codigo?: string | null
          link?: string
          mensagem_id?: string | null
          organization_id?: string | null
          pela_ia?: boolean
          tipo?: string
          token?: string
          usado_em?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "agenda_convites_anuncio_id_fkey"
            columns: ["anuncio_id"]
            isOneToOne: false
            referencedRelation: "anuncios"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agenda_convites_anuncio_id_fkey"
            columns: ["anuncio_id"]
            isOneToOne: false
            referencedRelation: "anuncios_na_lista"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agenda_convites_calendly_agendamento_id_fkey"
            columns: ["calendly_agendamento_id"]
            isOneToOne: false
            referencedRelation: "calendly_agendamentos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agenda_convites_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agenda_convites_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agenda_convites_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agenda_convites_mensagem_id_fkey"
            columns: ["mensagem_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agenda_convites_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agenda_convites_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations_view"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_budget_alerts: {
        Row: {
          created_at: string
          gasto_usd: number
          mes: string
          orcamento_usd: number
          projecao_usd: number
          situacao: string
          task_id: string | null
        }
        Insert: {
          created_at?: string
          gasto_usd: number
          mes: string
          orcamento_usd: number
          projecao_usd: number
          situacao: string
          task_id?: string | null
        }
        Update: {
          created_at?: string
          gasto_usd?: number
          mes?: string
          orcamento_usd?: number
          projecao_usd?: number
          situacao?: string
          task_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ai_budget_alerts_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_model_prices: {
        Row: {
          entrada: number
          escrita_de_cache: number
          leitura_de_cache: number
          model: string
          rotulo: string
          saida: number
          updated_at: string
          vigente_desde: string
        }
        Insert: {
          entrada: number
          escrita_de_cache: number
          leitura_de_cache: number
          model: string
          rotulo: string
          saida: number
          updated_at?: string
          vigente_desde?: string
        }
        Update: {
          entrada?: number
          escrita_de_cache?: number
          leitura_de_cache?: number
          model?: string
          rotulo?: string
          saida?: number
          updated_at?: string
          vigente_desde?: string
        }
        Relationships: []
      }
      ai_runs: {
        Row: {
          activity_id: string | null
          batch: boolean
          conversation_id: string | null
          cost_usd: number
          created_at: string
          error: string | null
          id: number
          latency_ms: number | null
          model: string
          organization_id: string | null
          output: Json | null
          prompt_version: string
          purpose: string
          status: string
          tokens_cache_read: number
          tokens_cache_write: number
          tokens_in: number
          tokens_out: number
        }
        Insert: {
          activity_id?: string | null
          batch?: boolean
          conversation_id?: string | null
          cost_usd?: number
          created_at?: string
          error?: string | null
          id?: number
          latency_ms?: number | null
          model: string
          organization_id?: string | null
          output?: Json | null
          prompt_version: string
          purpose: string
          status?: string
          tokens_cache_read?: number
          tokens_cache_write?: number
          tokens_in?: number
          tokens_out?: number
        }
        Update: {
          activity_id?: string | null
          batch?: boolean
          conversation_id?: string | null
          cost_usd?: number
          created_at?: string
          error?: string | null
          id?: number
          latency_ms?: number | null
          model?: string
          organization_id?: string | null
          output?: Json | null
          prompt_version?: string
          purpose?: string
          status?: string
          tokens_cache_read?: number
          tokens_cache_write?: number
          tokens_in?: number
          tokens_out?: number
        }
        Relationships: [
          {
            foreignKeyName: "ai_runs_activity_id_fkey"
            columns: ["activity_id"]
            isOneToOne: false
            referencedRelation: "activities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_runs_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_runs_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "wa_confirmacoes_devidas"
            referencedColumns: ["conversation_id"]
          },
          {
            foreignKeyName: "ai_runs_model_fkey"
            columns: ["model"]
            isOneToOne: false
            referencedRelation: "ai_model_prices"
            referencedColumns: ["model"]
          },
          {
            foreignKeyName: "ai_runs_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_runs_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations_view"
            referencedColumns: ["id"]
          },
        ]
      }
      allowed_domains: {
        Row: {
          created_at: string
          default_role: Database["app"]["Enums"]["user_role"]
          domain: string
          id: number
          is_active: boolean
        }
        Insert: {
          created_at?: string
          default_role?: Database["app"]["Enums"]["user_role"]
          domain: string
          id?: number
          is_active?: boolean
        }
        Update: {
          created_at?: string
          default_role?: Database["app"]["Enums"]["user_role"]
          domain?: string
          id?: number
          is_active?: boolean
        }
        Relationships: []
      }
      allowed_users: {
        Row: {
          created_at: string
          created_by: string | null
          email: string
          id: number
          note: string | null
          role: Database["app"]["Enums"]["user_role"]
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          email: string
          id?: number
          note?: string | null
          role?: Database["app"]["Enums"]["user_role"]
        }
        Update: {
          created_at?: string
          created_by?: string | null
          email?: string
          id?: number
          note?: string | null
          role?: Database["app"]["Enums"]["user_role"]
        }
        Relationships: [
          {
            foreignKeyName: "allowed_users_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "allowed_users_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
        ]
      }
      anuncio_fotos: {
        Row: {
          anuncio_id: string
          caminho: string
          criada_em: string
          criada_por: string | null
          id: string
          posicao: number
        }
        Insert: {
          anuncio_id: string
          caminho: string
          criada_em?: string
          criada_por?: string | null
          id?: string
          posicao?: number
        }
        Update: {
          anuncio_id?: string
          caminho?: string
          criada_em?: string
          criada_por?: string | null
          id?: string
          posicao?: number
        }
        Relationships: [
          {
            foreignKeyName: "anuncio_fotos_anuncio_id_fkey"
            columns: ["anuncio_id"]
            isOneToOne: false
            referencedRelation: "anuncios"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "anuncio_fotos_anuncio_id_fkey"
            columns: ["anuncio_id"]
            isOneToOne: false
            referencedRelation: "anuncios_na_lista"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "anuncio_fotos_criada_por_fkey"
            columns: ["criada_por"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "anuncio_fotos_criada_por_fkey"
            columns: ["criada_por"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
        ]
      }
      anuncios: {
        Row: {
          area_total: number | null
          area_util: number | null
          atualizado_por: string | null
          bairro: string | null
          banheiros: number | null
          caracteristicas: string[]
          cep: string | null
          cidade: string | null
          codigo: string
          complemento: string | null
          comprimento_terreno: number | null
          condominio: number | null
          coordenadas_lidas_em: string | null
          criado_em: string
          criado_por: string | null
          descricao: string
          destaque: string
          endereco: string | null
          estado: string | null
          excluido_em: string | null
          excluido_por: string | null
          id: string
          importado_em: string | null
          iptu: number | null
          iptu_periodo: string
          largura_terreno: number | null
          latitude: number | null
          longitude: number | null
          mostrar_endereco: string
          motivo_exclusao: string | null
          negocio: string
          numero: string | null
          origem: string
          periodo_aluguel: string
          preco_aluguel: number | null
          preco_venda: number | null
          proprietario_id: string | null
          publicado_em: string | null
          publicado_por: string | null
          quartos: number | null
          saiu_do_ar_em: string | null
          situacao: string
          suites: number | null
          tipo: string
          titulo: string
          updated_at: string
          vagas: number | null
          vendido_em: string | null
          vendido_por: string | null
          video_youtube: string | null
        }
        Insert: {
          area_total?: number | null
          area_util?: number | null
          atualizado_por?: string | null
          bairro?: string | null
          banheiros?: number | null
          caracteristicas?: string[]
          cep?: string | null
          cidade?: string | null
          codigo?: string
          complemento?: string | null
          comprimento_terreno?: number | null
          condominio?: number | null
          coordenadas_lidas_em?: string | null
          criado_em?: string
          criado_por?: string | null
          descricao?: string
          destaque?: string
          endereco?: string | null
          estado?: string | null
          excluido_em?: string | null
          excluido_por?: string | null
          id?: string
          importado_em?: string | null
          iptu?: number | null
          iptu_periodo?: string
          largura_terreno?: number | null
          latitude?: number | null
          longitude?: number | null
          mostrar_endereco?: string
          motivo_exclusao?: string | null
          negocio?: string
          numero?: string | null
          origem?: string
          periodo_aluguel?: string
          preco_aluguel?: number | null
          preco_venda?: number | null
          proprietario_id?: string | null
          publicado_em?: string | null
          publicado_por?: string | null
          quartos?: number | null
          saiu_do_ar_em?: string | null
          situacao?: string
          suites?: number | null
          tipo?: string
          titulo?: string
          updated_at?: string
          vagas?: number | null
          vendido_em?: string | null
          vendido_por?: string | null
          video_youtube?: string | null
        }
        Update: {
          area_total?: number | null
          area_util?: number | null
          atualizado_por?: string | null
          bairro?: string | null
          banheiros?: number | null
          caracteristicas?: string[]
          cep?: string | null
          cidade?: string | null
          codigo?: string
          complemento?: string | null
          comprimento_terreno?: number | null
          condominio?: number | null
          coordenadas_lidas_em?: string | null
          criado_em?: string
          criado_por?: string | null
          descricao?: string
          destaque?: string
          endereco?: string | null
          estado?: string | null
          excluido_em?: string | null
          excluido_por?: string | null
          id?: string
          importado_em?: string | null
          iptu?: number | null
          iptu_periodo?: string
          largura_terreno?: number | null
          latitude?: number | null
          longitude?: number | null
          mostrar_endereco?: string
          motivo_exclusao?: string | null
          negocio?: string
          numero?: string | null
          origem?: string
          periodo_aluguel?: string
          preco_aluguel?: number | null
          preco_venda?: number | null
          proprietario_id?: string | null
          publicado_em?: string | null
          publicado_por?: string | null
          quartos?: number | null
          saiu_do_ar_em?: string | null
          situacao?: string
          suites?: number | null
          tipo?: string
          titulo?: string
          updated_at?: string
          vagas?: number | null
          vendido_em?: string | null
          vendido_por?: string | null
          video_youtube?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "anuncios_atualizado_por_fkey"
            columns: ["atualizado_por"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "anuncios_atualizado_por_fkey"
            columns: ["atualizado_por"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "anuncios_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "anuncios_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "anuncios_excluido_por_fkey"
            columns: ["excluido_por"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "anuncios_excluido_por_fkey"
            columns: ["excluido_por"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "anuncios_proprietario_id_fkey"
            columns: ["proprietario_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "anuncios_proprietario_id_fkey"
            columns: ["proprietario_id"]
            isOneToOne: false
            referencedRelation: "organizations_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "anuncios_publicado_por_fkey"
            columns: ["publicado_por"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "anuncios_publicado_por_fkey"
            columns: ["publicado_por"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "anuncios_vendido_por_fkey"
            columns: ["vendido_por"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "anuncios_vendido_por_fkey"
            columns: ["vendido_por"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
        ]
      }
      anuncios_no_canal_pro: {
        Row: {
          anuncio_id: string | null
          area: number | null
          bairro: string | null
          cidade: string | null
          codigo: string
          destaque: string | null
          endereco: string | null
          excluido_em: string | null
          excluido_por: string | null
          id: string
          linha: NonNullable<Json>
          link: string | null
          marcado_excluido_em: string | null
          negocio: string | null
          no_relatorio: boolean
          preco_aluguel: number | null
          preco_venda: number | null
          quartos: number | null
          situacao: string | null
          tipo: string | null
          tipo_crm: string | null
          titulo: string | null
          visto_em: string
          canal_pro_parece_com: string | null
        }
        Insert: {
          anuncio_id?: string | null
          area?: number | null
          bairro?: string | null
          cidade?: string | null
          codigo: string
          destaque?: string | null
          endereco?: string | null
          excluido_em?: string | null
          excluido_por?: string | null
          id?: string
          linha?: NonNullable<Json>
          link?: string | null
          marcado_excluido_em?: string | null
          negocio?: string | null
          no_relatorio?: boolean
          preco_aluguel?: number | null
          preco_venda?: number | null
          quartos?: number | null
          situacao?: string | null
          tipo?: string | null
          tipo_crm?: string | null
          titulo?: string | null
          visto_em?: string
        }
        Update: {
          anuncio_id?: string | null
          area?: number | null
          bairro?: string | null
          cidade?: string | null
          codigo?: string
          destaque?: string | null
          endereco?: string | null
          excluido_em?: string | null
          excluido_por?: string | null
          id?: string
          linha?: NonNullable<Json>
          link?: string | null
          marcado_excluido_em?: string | null
          negocio?: string | null
          no_relatorio?: boolean
          preco_aluguel?: number | null
          preco_venda?: number | null
          quartos?: number | null
          situacao?: string | null
          tipo?: string | null
          tipo_crm?: string | null
          titulo?: string | null
          visto_em?: string
        }
        Relationships: [
          {
            foreignKeyName: "anuncios_no_canal_pro_anuncio_id_fkey"
            columns: ["anuncio_id"]
            isOneToOne: true
            referencedRelation: "anuncios"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "anuncios_no_canal_pro_anuncio_id_fkey"
            columns: ["anuncio_id"]
            isOneToOne: true
            referencedRelation: "anuncios_na_lista"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "anuncios_no_canal_pro_excluido_por_fkey"
            columns: ["excluido_por"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "anuncios_no_canal_pro_excluido_por_fkey"
            columns: ["excluido_por"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
        ]
      }
      app_settings: {
        Row: {
          description: string | null
          key: string
          updated_at: string
          updated_by: string | null
          value: Json
        }
        Insert: {
          description?: string | null
          key: string
          updated_at?: string
          updated_by?: string | null
          value: Json
        }
        Update: {
          description?: string | null
          key?: string
          updated_at?: string
          updated_by?: string | null
          value?: Json
        }
        Relationships: [
          {
            foreignKeyName: "app_settings_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "app_settings_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
        ]
      }
      atitude_historico: {
        Row: {
          conversation_id: string
          de: string | null
          em: string
          id: number
          motivo: string
          para: string | null
          por: string | null
          tipo: string
        }
        Insert: {
          conversation_id: string
          de?: string | null
          em?: string
          id?: never
          motivo: string
          para?: string | null
          por?: string | null
          tipo: string
        }
        Update: {
          conversation_id?: string
          de?: string | null
          em?: string
          id?: never
          motivo?: string
          para?: string | null
          por?: string | null
          tipo?: string
        }
        Relationships: [
          {
            foreignKeyName: "atitude_historico_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "atitude_historico_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "wa_confirmacoes_devidas"
            referencedColumns: ["conversation_id"]
          },
          {
            foreignKeyName: "atitude_historico_por_fkey"
            columns: ["por"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "atitude_historico_por_fkey"
            columns: ["por"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
        ]
      }
      atitudes: {
        Row: {
          antes_de_esfriar: string | null
          calculada_em: string
          conversation_id: string
          decai_em: string | null
          desde: string
          etiqueta: string | null
          marcada: string | null
          marcada_em: string | null
          marcada_por: string | null
          motivo: string | null
        }
        Insert: {
          antes_de_esfriar?: string | null
          calculada_em?: string
          conversation_id: string
          decai_em?: string | null
          desde?: string
          etiqueta?: string | null
          marcada?: string | null
          marcada_em?: string | null
          marcada_por?: string | null
          motivo?: string | null
        }
        Update: {
          antes_de_esfriar?: string | null
          calculada_em?: string
          conversation_id?: string
          decai_em?: string | null
          desde?: string
          etiqueta?: string | null
          marcada?: string | null
          marcada_em?: string | null
          marcada_por?: string | null
          motivo?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "atitudes_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: true
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "atitudes_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: true
            referencedRelation: "wa_confirmacoes_devidas"
            referencedColumns: ["conversation_id"]
          },
          {
            foreignKeyName: "atitudes_marcada_por_fkey"
            columns: ["marcada_por"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "atitudes_marcada_por_fkey"
            columns: ["marcada_por"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
        ]
      }
      audio_assets: {
        Row: {
          context: string | null
          created_at: string
          duration_sec: number | null
          id: string
          is_active: boolean
          recorded_by: string | null
          segment: string | null
          slug: string
          storage_path: string | null
          title: string
          transcript: string | null
          updated_at: string
          version: number
        }
        Insert: {
          context?: string | null
          created_at?: string
          duration_sec?: number | null
          id?: string
          is_active?: boolean
          recorded_by?: string | null
          segment?: string | null
          slug: string
          storage_path?: string | null
          title: string
          transcript?: string | null
          updated_at?: string
          version?: number
        }
        Update: {
          context?: string | null
          created_at?: string
          duration_sec?: number | null
          id?: string
          is_active?: boolean
          recorded_by?: string | null
          segment?: string | null
          slug?: string
          storage_path?: string | null
          title?: string
          transcript?: string | null
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "audio_assets_recorded_by_fkey"
            columns: ["recorded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "audio_assets_recorded_by_fkey"
            columns: ["recorded_by"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_log: {
        Row: {
          action: string
          actor_id: string | null
          actor_role: string | null
          created_at: string
          id: number
          new_data: Json | null
          old_data: Json | null
          row_id: string
          table_name: string
        }
        Insert: {
          action: string
          actor_id?: string | null
          actor_role?: string | null
          created_at?: string
          id?: number
          new_data?: Json | null
          old_data?: Json | null
          row_id: string
          table_name: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          actor_role?: string | null
          created_at?: string
          id?: number
          new_data?: Json | null
          old_data?: Json | null
          row_id?: string
          table_name?: string
        }
        Relationships: []
      }
      cadence_enrollments: {
        Row: {
          assignee_id: string | null
          cadence_id: number
          contact_id: string | null
          created_at: string
          created_by: string | null
          current_position: number
          deal_id: string | null
          end_reason: string | null
          ended_at: string | null
          enrolled_at: string
          gancho: string | null
          id: string
          next_due_at: string | null
          organization_id: string
          status: Database["app"]["Enums"]["cadence_status"]
          updated_at: string
        }
        Insert: {
          assignee_id?: string | null
          cadence_id: number
          contact_id?: string | null
          created_at?: string
          created_by?: string | null
          current_position?: number
          deal_id?: string | null
          end_reason?: string | null
          ended_at?: string | null
          enrolled_at?: string
          gancho?: string | null
          id?: string
          next_due_at?: string | null
          organization_id: string
          status?: Database["app"]["Enums"]["cadence_status"]
          updated_at?: string
        }
        Update: {
          assignee_id?: string | null
          cadence_id?: number
          contact_id?: string | null
          created_at?: string
          created_by?: string | null
          current_position?: number
          deal_id?: string | null
          end_reason?: string | null
          ended_at?: string | null
          enrolled_at?: string
          gancho?: string | null
          id?: string
          next_due_at?: string | null
          organization_id?: string
          status?: Database["app"]["Enums"]["cadence_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "cadence_enrollments_assignee_id_fkey"
            columns: ["assignee_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cadence_enrollments_assignee_id_fkey"
            columns: ["assignee_id"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cadence_enrollments_cadence_id_fkey"
            columns: ["cadence_id"]
            isOneToOne: false
            referencedRelation: "cadences"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cadence_enrollments_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cadence_enrollments_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cadence_enrollments_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cadence_enrollments_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cadence_enrollments_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cadence_enrollments_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cadence_enrollments_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations_view"
            referencedColumns: ["id"]
          },
        ]
      }
      cadence_steps: {
        Row: {
          audio_slug: string | null
          cadence_id: number
          channel: Database["app"]["Enums"]["channel"]
          condition: Json
          created_at: string
          delay_days: number
          delay_from: string
          id: number
          is_last_automatic: boolean
          position: number
          task_kind: Database["app"]["Enums"]["task_kind"]
          template_code: string | null
          tiers: string[]
          title: string
          window_hint: string | null
        }
        Insert: {
          audio_slug?: string | null
          cadence_id: number
          channel: Database["app"]["Enums"]["channel"]
          condition?: Json
          created_at?: string
          delay_days?: number
          delay_from?: string
          id?: number
          is_last_automatic?: boolean
          position: number
          task_kind: Database["app"]["Enums"]["task_kind"]
          template_code?: string | null
          tiers?: string[]
          title: string
          window_hint?: string | null
        }
        Update: {
          audio_slug?: string | null
          cadence_id?: number
          channel?: Database["app"]["Enums"]["channel"]
          condition?: Json
          created_at?: string
          delay_days?: number
          delay_from?: string
          id?: number
          is_last_automatic?: boolean
          position?: number
          task_kind?: Database["app"]["Enums"]["task_kind"]
          template_code?: string | null
          tiers?: string[]
          title?: string
          window_hint?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "cadence_steps_audio_slug_fkey"
            columns: ["audio_slug"]
            isOneToOne: false
            referencedRelation: "audio_assets"
            referencedColumns: ["slug"]
          },
          {
            foreignKeyName: "cadence_steps_cadence_id_fkey"
            columns: ["cadence_id"]
            isOneToOne: false
            referencedRelation: "cadences"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cadence_steps_template_code_fkey"
            columns: ["template_code"]
            isOneToOne: false
            referencedRelation: "message_templates"
            referencedColumns: ["template_code"]
          },
        ]
      }
      cadence_touches: {
        Row: {
          activity_id: string | null
          channel: Database["app"]["Enums"]["channel"]
          contact_id: string | null
          created_at: string
          done_at: string | null
          due_at: string
          enrollment_id: string
          id: string
          organization_id: string
          position: number
          skip_reason: string | null
          status: Database["app"]["Enums"]["touch_status"]
          step_id: number
          task_id: string | null
        }
        Insert: {
          activity_id?: string | null
          channel: Database["app"]["Enums"]["channel"]
          contact_id?: string | null
          created_at?: string
          done_at?: string | null
          due_at: string
          enrollment_id: string
          id?: string
          organization_id: string
          position: number
          skip_reason?: string | null
          status?: Database["app"]["Enums"]["touch_status"]
          step_id: number
          task_id?: string | null
        }
        Update: {
          activity_id?: string | null
          channel?: Database["app"]["Enums"]["channel"]
          contact_id?: string | null
          created_at?: string
          done_at?: string | null
          due_at?: string
          enrollment_id?: string
          id?: string
          organization_id?: string
          position?: number
          skip_reason?: string | null
          status?: Database["app"]["Enums"]["touch_status"]
          step_id?: number
          task_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "cadence_touches_activity_id_fkey"
            columns: ["activity_id"]
            isOneToOne: false
            referencedRelation: "activities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cadence_touches_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cadence_touches_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cadence_touches_enrollment_id_fkey"
            columns: ["enrollment_id"]
            isOneToOne: false
            referencedRelation: "cadence_enrollments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cadence_touches_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cadence_touches_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cadence_touches_step_id_fkey"
            columns: ["step_id"]
            isOneToOne: false
            referencedRelation: "cadence_steps"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cadence_touches_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      cadences: {
        Row: {
          created_at: string
          description: string | null
          end_stage_slug: string | null
          entry_note: string | null
          id: number
          is_active: boolean
          limite_dias: number
          max_touches: number
          name: string
          pipeline_slug: string
          requires_authorization: boolean
          requires_gancho: boolean
          slug: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          description?: string | null
          end_stage_slug?: string | null
          entry_note?: string | null
          id?: number
          is_active?: boolean
          limite_dias?: number
          max_touches?: number
          name: string
          pipeline_slug?: string
          requires_authorization?: boolean
          requires_gancho?: boolean
          slug: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          description?: string | null
          end_stage_slug?: string | null
          entry_note?: string | null
          id?: number
          is_active?: boolean
          limite_dias?: number
          max_touches?: number
          name?: string
          pipeline_slug?: string
          requires_authorization?: boolean
          requires_gancho?: boolean
          slug?: string
          updated_at?: string
        }
        Relationships: []
      }
      calendly_agendamentos: {
        Row: {
          anuncio_id: string | null
          atualizado_em: string
          aviso_id: string | null
          cancelado_em: string | null
          cancelado_no_calendly_em: string | null
          cancelado_por: string | null
          cancelar_depois_de: string | null
          cancelar_erro: string | null
          cancelar_resolvido_em: string | null
          cancelar_resolvido_por: string | null
          cancelar_tentativas: number
          conflitos: Json
          convidado_uri: string
          deal_id: string | null
          dono_id: string | null
          evento_uri: string
          ficha: string | null
          fim: string | null
          formato: string | null
          id: string
          inicio: string | null
          link: string | null
          link_cancelar: string | null
          link_remarcar: string | null
          local: string | null
          motivo_cancelamento: string | null
          motivo_recusa: string | null
          natureza: string | null
          organization_id: string | null
          recebido_em: string
          remarcado_de: string | null
          respostas: Json
          reuniao_id: string | null
          situacao: string
          task_id: string | null
          tipo_de_evento: string | null
        }
        Insert: {
          anuncio_id?: string | null
          atualizado_em?: string
          aviso_id?: string | null
          cancelado_em?: string | null
          cancelado_no_calendly_em?: string | null
          cancelado_por?: string | null
          cancelar_depois_de?: string | null
          cancelar_erro?: string | null
          cancelar_resolvido_em?: string | null
          cancelar_resolvido_por?: string | null
          cancelar_tentativas?: number
          conflitos?: Json
          convidado_uri: string
          deal_id?: string | null
          dono_id?: string | null
          evento_uri: string
          ficha?: string | null
          fim?: string | null
          formato?: string | null
          id?: string
          inicio?: string | null
          link?: string | null
          link_cancelar?: string | null
          link_remarcar?: string | null
          local?: string | null
          motivo_cancelamento?: string | null
          motivo_recusa?: string | null
          natureza?: string | null
          organization_id?: string | null
          recebido_em?: string
          remarcado_de?: string | null
          respostas?: Json
          reuniao_id?: string | null
          situacao: string
          task_id?: string | null
          tipo_de_evento?: string | null
        }
        Update: {
          anuncio_id?: string | null
          atualizado_em?: string
          aviso_id?: string | null
          cancelado_em?: string | null
          cancelado_no_calendly_em?: string | null
          cancelado_por?: string | null
          cancelar_depois_de?: string | null
          cancelar_erro?: string | null
          cancelar_resolvido_em?: string | null
          cancelar_resolvido_por?: string | null
          cancelar_tentativas?: number
          conflitos?: Json
          convidado_uri?: string
          deal_id?: string | null
          dono_id?: string | null
          evento_uri?: string
          ficha?: string | null
          fim?: string | null
          formato?: string | null
          id?: string
          inicio?: string | null
          link?: string | null
          link_cancelar?: string | null
          link_remarcar?: string | null
          local?: string | null
          motivo_cancelamento?: string | null
          motivo_recusa?: string | null
          natureza?: string | null
          organization_id?: string | null
          recebido_em?: string
          remarcado_de?: string | null
          respostas?: Json
          reuniao_id?: string | null
          situacao?: string
          task_id?: string | null
          tipo_de_evento?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "calendly_agendamentos_anuncio_id_fkey"
            columns: ["anuncio_id"]
            isOneToOne: false
            referencedRelation: "anuncios"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calendly_agendamentos_aviso_id_fkey"
            columns: ["aviso_id"]
            isOneToOne: false
            referencedRelation: "agenda_avisos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calendly_agendamentos_cancelar_resolvido_por_fkey"
            columns: ["cancelar_resolvido_por"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calendly_agendamentos_cancelar_resolvido_por_fkey"
            columns: ["cancelar_resolvido_por"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calendly_agendamentos_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calendly_agendamentos_dono_id_fkey"
            columns: ["dono_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calendly_agendamentos_dono_id_fkey"
            columns: ["dono_id"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calendly_agendamentos_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calendly_agendamentos_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calendly_agendamentos_remarcado_de_fkey"
            columns: ["remarcado_de"]
            isOneToOne: false
            referencedRelation: "calendly_agendamentos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calendly_agendamentos_reuniao_id_fkey"
            columns: ["reuniao_id"]
            isOneToOne: false
            referencedRelation: "reunioes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calendly_agendamentos_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      call_attempts: {
        Row: {
          activity_id: string | null
          atendida_em: string | null
          batch_id: string
          caminho_script: string[]
          capturas: Json
          client_key: string | null
          contact_id: string | null
          created_at: string
          duracao_seg: number | null
          encerrada_em: string | null
          id: string
          iniciada_em: string
          item_id: string
          organization_id: string
          outcome_id: number | null
          provedor: Database["app"]["Enums"]["call_provider"]
          resultado: Database["app"]["Enums"]["call_result"] | null
          script_id: string | null
          script_version: number | null
          user_id: string
          variante: string | null
        }
        Insert: {
          activity_id?: string | null
          atendida_em?: string | null
          batch_id: string
          caminho_script?: string[]
          capturas?: Json
          client_key?: string | null
          contact_id?: string | null
          created_at?: string
          duracao_seg?: number | null
          encerrada_em?: string | null
          id?: string
          iniciada_em?: string
          item_id: string
          organization_id: string
          outcome_id?: number | null
          provedor?: Database["app"]["Enums"]["call_provider"]
          resultado?: Database["app"]["Enums"]["call_result"] | null
          script_id?: string | null
          script_version?: number | null
          user_id: string
          variante?: string | null
        }
        Update: {
          activity_id?: string | null
          atendida_em?: string | null
          batch_id?: string
          caminho_script?: string[]
          capturas?: Json
          client_key?: string | null
          contact_id?: string | null
          created_at?: string
          duracao_seg?: number | null
          encerrada_em?: string | null
          id?: string
          iniciada_em?: string
          item_id?: string
          organization_id?: string
          outcome_id?: number | null
          provedor?: Database["app"]["Enums"]["call_provider"]
          resultado?: Database["app"]["Enums"]["call_result"] | null
          script_id?: string | null
          script_version?: number | null
          user_id?: string
          variante?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "call_attempts_activity_id_fkey"
            columns: ["activity_id"]
            isOneToOne: false
            referencedRelation: "activities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "call_attempts_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "call_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "call_attempts_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "call_attempts_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "call_attempts_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "call_batch_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "call_attempts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "call_attempts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "call_attempts_outcome_id_fkey"
            columns: ["outcome_id"]
            isOneToOne: false
            referencedRelation: "interaction_outcomes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "call_attempts_script_id_fkey"
            columns: ["script_id"]
            isOneToOne: false
            referencedRelation: "call_scripts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "call_attempts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "call_attempts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
        ]
      }
      call_batch_items: {
        Row: {
          attempts: number
          batch_id: string
          contact_id: string | null
          created_at: string
          deal_id: string | null
          id: string
          last_attempt_at: string | null
          note: string | null
          organization_id: string
          phone_e164: string
          position: number
          reserved_by: string | null
          reserved_until: string | null
          scheduled_at: string | null
          stage_id: number | null
          status: Database["app"]["Enums"]["call_item_status"]
          updated_at: string
        }
        Insert: {
          attempts?: number
          batch_id: string
          contact_id?: string | null
          created_at?: string
          deal_id?: string | null
          id?: string
          last_attempt_at?: string | null
          note?: string | null
          organization_id: string
          phone_e164: string
          position: number
          reserved_by?: string | null
          reserved_until?: string | null
          scheduled_at?: string | null
          stage_id?: number | null
          status?: Database["app"]["Enums"]["call_item_status"]
          updated_at?: string
        }
        Update: {
          attempts?: number
          batch_id?: string
          contact_id?: string | null
          created_at?: string
          deal_id?: string | null
          id?: string
          last_attempt_at?: string | null
          note?: string | null
          organization_id?: string
          phone_e164?: string
          position?: number
          reserved_by?: string | null
          reserved_until?: string | null
          scheduled_at?: string | null
          stage_id?: number | null
          status?: Database["app"]["Enums"]["call_item_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "call_batch_items_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "call_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "call_batch_items_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "call_batch_items_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "call_batch_items_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "call_batch_items_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "call_batch_items_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "call_batch_items_reserved_by_fkey"
            columns: ["reserved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "call_batch_items_reserved_by_fkey"
            columns: ["reserved_by"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "call_batch_items_stage_id_fkey"
            columns: ["stage_id"]
            isOneToOne: false
            referencedRelation: "stages"
            referencedColumns: ["id"]
          },
        ]
      }
      call_batches: {
        Row: {
          avulso: boolean
          created_at: string
          delete_reason: string | null
          deleted_at: string | null
          deleted_by: string | null
          ends_on: string
          id: string
          max_attempts: number
          min_hours_between_attempts: number
          nome: string
          order_mode: Database["app"]["Enums"]["call_order"]
          owner_id: string
          pending: number
          pipeline_id: number
          script_id: string
          script_version: number
          seed: number
          starts_on: string
          status: Database["app"]["Enums"]["call_batch_status"]
          talked: number
          target_calls: number | null
          temperature_origin: Database["app"]["Enums"]["temperature"]
          total: number
          updated_at: string
        }
        Insert: {
          avulso?: boolean
          created_at?: string
          delete_reason?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          ends_on: string
          id?: string
          max_attempts?: number
          min_hours_between_attempts?: number
          nome: string
          order_mode?: Database["app"]["Enums"]["call_order"]
          owner_id: string
          pending?: number
          pipeline_id: number
          script_id: string
          script_version: number
          seed?: number
          starts_on: string
          status?: Database["app"]["Enums"]["call_batch_status"]
          talked?: number
          target_calls?: number | null
          temperature_origin: Database["app"]["Enums"]["temperature"]
          total?: number
          updated_at?: string
        }
        Update: {
          avulso?: boolean
          created_at?: string
          delete_reason?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          ends_on?: string
          id?: string
          max_attempts?: number
          min_hours_between_attempts?: number
          nome?: string
          order_mode?: Database["app"]["Enums"]["call_order"]
          owner_id?: string
          pending?: number
          pipeline_id?: number
          script_id?: string
          script_version?: number
          seed?: number
          starts_on?: string
          status?: Database["app"]["Enums"]["call_batch_status"]
          talked?: number
          target_calls?: number | null
          temperature_origin?: Database["app"]["Enums"]["temperature"]
          total?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "call_batches_deleted_by_fkey"
            columns: ["deleted_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "call_batches_deleted_by_fkey"
            columns: ["deleted_by"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "call_batches_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "call_batches_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "call_batches_pipeline_id_fkey"
            columns: ["pipeline_id"]
            isOneToOne: false
            referencedRelation: "pipelines"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "call_batches_script_id_fkey"
            columns: ["script_id"]
            isOneToOne: false
            referencedRelation: "call_scripts"
            referencedColumns: ["id"]
          },
        ]
      }
      call_scripts: {
        Row: {
          arvore: Json
          created_at: string
          created_by: string | null
          id: string
          is_published: boolean
          nome: string
          published_at: string | null
          slug: string
          versao: number
        }
        Insert: {
          arvore: Json
          created_at?: string
          created_by?: string | null
          id?: string
          is_published?: boolean
          nome: string
          published_at?: string | null
          slug: string
          versao: number
        }
        Update: {
          arvore?: Json
          created_at?: string
          created_by?: string | null
          id?: string
          is_published?: boolean
          nome?: string
          published_at?: string | null
          slug?: string
          versao?: number
        }
        Relationships: [
          {
            foreignKeyName: "call_scripts_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "call_scripts_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
        ]
      }
      canal_pro: {
        Row: {
          atualizado_em: string
          atualizado_por: string | null
          chave: string
          email: string | null
          importado_em: string | null
          importado_por: string | null
          importados: number | null
          limite_anuncios: number | null
          limite_destaques: number | null
          nome: string | null
          sistema_atual_lido_em: string | null
          sistema_atual_url: string | null
          site: string | null
          telefone: string | null
          um: boolean
        }
        Insert: {
          atualizado_em?: string
          atualizado_por?: string | null
          chave?: string
          email?: string | null
          importado_em?: string | null
          importado_por?: string | null
          importados?: number | null
          limite_anuncios?: number | null
          limite_destaques?: number | null
          nome?: string | null
          sistema_atual_lido_em?: string | null
          sistema_atual_url?: string | null
          site?: string | null
          telefone?: string | null
          um?: boolean
        }
        Update: {
          atualizado_em?: string
          atualizado_por?: string | null
          chave?: string
          email?: string | null
          importado_em?: string | null
          importado_por?: string | null
          importados?: number | null
          limite_anuncios?: number | null
          limite_destaques?: number | null
          nome?: string | null
          sistema_atual_lido_em?: string | null
          sistema_atual_url?: string | null
          site?: string | null
          telefone?: string | null
          um?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "canal_pro_atualizado_por_fkey"
            columns: ["atualizado_por"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "canal_pro_atualizado_por_fkey"
            columns: ["atualizado_por"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "canal_pro_importado_por_fkey"
            columns: ["importado_por"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "canal_pro_importado_por_fkey"
            columns: ["importado_por"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
        ]
      }
      canal_pro_leituras: {
        Row: {
          anuncios: number
          do_grupo_olx: boolean
          em: string
          id: number
          user_agent: string | null
        }
        Insert: {
          anuncios: number
          do_grupo_olx: boolean
          em?: string
          id?: never
          user_agent?: string | null
        }
        Update: {
          anuncios?: number
          do_grupo_olx?: boolean
          em?: string
          id?: never
          user_agent?: string | null
        }
        Relationships: []
      }
      categories: {
        Row: {
          created_at: string
          group: string
          id: number
          is_active: boolean
          komune_category_key: string | null
          name: string
          position: number
          priority: number
          slug: string
        }
        Insert: {
          created_at?: string
          group: string
          id?: number
          is_active?: boolean
          komune_category_key?: string | null
          name: string
          position?: number
          priority?: number
          slug: string
        }
        Update: {
          created_at?: string
          group?: string
          id?: number
          is_active?: boolean
          komune_category_key?: string | null
          name?: string
          position?: number
          priority?: number
          slug?: string
        }
        Relationships: []
      }
      channel_windows: {
        Row: {
          ate: number
          channel: Database["app"]["Enums"]["channel"]
          de: number
          dow: number
          id: number
          note: string | null
          position: number
          requires_reply: boolean
        }
        Insert: {
          ate: number
          channel: Database["app"]["Enums"]["channel"]
          de: number
          dow: number
          id?: number
          note?: string | null
          position?: number
          requires_reply?: boolean
        }
        Update: {
          ate?: number
          channel?: Database["app"]["Enums"]["channel"]
          de?: number
          dow?: number
          id?: number
          note?: string | null
          position?: number
          requires_reply?: boolean
        }
        Relationships: []
      }
      chegadas: {
        Row: {
          ai_run_id: number | null
          canal: string | null
          canal_automatico: string | null
          canal_marcado: string | null
          codigo_do_anuncio: string | null
          confianca: number | null
          conversation_id: string
          created_at: string
          decidido_por: string | null
          evidencias: Json
          fecha_em: string
          fechada_em: string | null
          foto: Json | null
          fotos_indisponiveis: number
          ia_lida_ate: string | null
          ia_pedida_em: string | null
          id: string
          inicio_em: string
          leituras_da_ia: number
          marcado_em: string | null
          marcado_por: string | null
          motivo: string | null
          primeira_mensagem_id: string
          regra_slug: string | null
          situacao: string
          subcanal_automatico: string | null
          subcanal_marcado: string | null
          sugestao_da_ia: Json | null
          ultima_olhada_em: string | null
        }
        Insert: {
          ai_run_id?: number | null
          canal?: string | null
          canal_automatico?: string | null
          canal_marcado?: string | null
          codigo_do_anuncio?: string | null
          confianca?: number | null
          conversation_id?: string
          created_at?: string
          decidido_por?: string | null
          evidencias?: Json
          fecha_em?: string
          fechada_em?: string | null
          foto?: Json | null
          fotos_indisponiveis?: number
          ia_lida_ate?: string | null
          ia_pedida_em?: string | null
          id?: string
          inicio_em?: string
          leituras_da_ia?: number
          marcado_em?: string | null
          marcado_por?: string | null
          motivo?: string | null
          primeira_mensagem_id?: string
          regra_slug?: string | null
          situacao?: string
          subcanal_automatico?: string | null
          subcanal_marcado?: string | null
          sugestao_da_ia?: Json | null
          ultima_olhada_em?: string | null
        }
        Update: {
          ai_run_id?: number | null
          canal?: string | null
          canal_automatico?: string | null
          canal_marcado?: string | null
          codigo_do_anuncio?: string | null
          confianca?: number | null
          conversation_id?: string
          created_at?: string
          decidido_por?: string | null
          evidencias?: Json
          fecha_em?: string
          fechada_em?: string | null
          foto?: Json | null
          fotos_indisponiveis?: number
          ia_lida_ate?: string | null
          ia_pedida_em?: string | null
          id?: string
          inicio_em?: string
          leituras_da_ia?: number
          marcado_em?: string | null
          marcado_por?: string | null
          motivo?: string | null
          primeira_mensagem_id?: string
          regra_slug?: string | null
          situacao?: string
          subcanal_automatico?: string | null
          subcanal_marcado?: string | null
          sugestao_da_ia?: Json | null
          ultima_olhada_em?: string | null
        }
        Relationships: []
      }
      cities: {
        Row: {
          created_at: string
          ibge_code: string | null
          id: number
          is_metro_natal: boolean
          name: string
          state: string
        }
        Insert: {
          created_at?: string
          ibge_code?: string | null
          id?: number
          is_metro_natal?: boolean
          name: string
          state: string
        }
        Update: {
          created_at?: string
          ibge_code?: string | null
          id?: number
          is_metro_natal?: boolean
          name?: string
          state?: string
        }
        Relationships: []
      }
      compromissos_da_conversa: {
        Row: {
          conversation_id: string
          created_at: string
          cumprido_em: string | null
          cumprido_message_id: string | null
          id: string
          message_id: string | null
          o_que: string
          organization_id: string | null
          prazo: string | null
          quem: string
          status: string
          task_id: string | null
          updated_at: string
        }
        Insert: {
          conversation_id: string
          created_at?: string
          cumprido_em?: string | null
          cumprido_message_id?: string | null
          id?: string
          message_id?: string | null
          o_que: string
          organization_id?: string | null
          prazo?: string | null
          quem: string
          status?: string
          task_id?: string | null
          updated_at?: string
        }
        Update: {
          conversation_id?: string
          created_at?: string
          cumprido_em?: string | null
          cumprido_message_id?: string | null
          id?: string
          message_id?: string | null
          o_que?: string
          organization_id?: string | null
          prazo?: string | null
          quem?: string
          status?: string
          task_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "compromissos_da_conversa_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "compromissos_da_conversa_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "wa_confirmacoes_devidas"
            referencedColumns: ["conversation_id"]
          },
          {
            foreignKeyName: "compromissos_da_conversa_cumprido_message_id_fkey"
            columns: ["cumprido_message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "compromissos_da_conversa_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "compromissos_da_conversa_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "compromissos_da_conversa_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "compromissos_da_conversa_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      consent_events: {
        Row: {
          channel: Database["app"]["Enums"]["channel"] | null
          contact_id: string | null
          created_at: string
          evidence_message_id: string | null
          evidence_text: string | null
          evidence_url: string | null
          id: string
          kind: Database["app"]["Enums"]["consent_kind"]
          occurred_at: string
          organization_id: string | null
          recorded_by: string | null
        }
        Insert: {
          channel?: Database["app"]["Enums"]["channel"] | null
          contact_id?: string | null
          created_at?: string
          evidence_message_id?: string | null
          evidence_text?: string | null
          evidence_url?: string | null
          id?: string
          kind: Database["app"]["Enums"]["consent_kind"]
          occurred_at?: string
          organization_id?: string | null
          recorded_by?: string | null
        }
        Update: {
          channel?: Database["app"]["Enums"]["channel"] | null
          contact_id?: string | null
          created_at?: string
          evidence_message_id?: string | null
          evidence_text?: string | null
          evidence_url?: string | null
          id?: string
          kind?: Database["app"]["Enums"]["consent_kind"]
          occurred_at?: string
          organization_id?: string | null
          recorded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "consent_events_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "consent_events_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "consent_events_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "consent_events_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "consent_events_recorded_by_fkey"
            columns: ["recorded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "consent_events_recorded_by_fkey"
            columns: ["recorded_by"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
        ]
      }
      consultoria: {
        Row: {
          anuncio_id: string | null
          desde: string
          organization_id: string
          por: string | null
          tipo: string | null
        }
        Insert: {
          anuncio_id?: string | null
          desde?: string
          organization_id: string
          por?: string | null
          tipo?: string | null
        }
        Update: {
          anuncio_id?: string | null
          desde?: string
          organization_id?: string
          por?: string | null
          tipo?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "consultoria_anuncio_id_fkey"
            columns: ["anuncio_id"]
            isOneToOne: false
            referencedRelation: "anuncios"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "consultoria_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "consultoria_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "organizations_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "consultoria_por_fkey"
            columns: ["por"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "consultoria_por_fkey"
            columns: ["por"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
        ]
      }
      contacts: {
        Row: {
          anonymized_at: string | null
          created_at: string
          deleted_at: string | null
          do_not_contact: boolean
          email: string | null
          first_name: string | null
          full_name: string
          id: string
          instagram_handle: string | null
          is_decision_maker: boolean
          notes: string | null
          phone_e164: string | null
          preferred_channel: Database["app"]["Enums"]["channel"]
          role_title: string | null
          source_id: number | null
          updated_at: string
        }
        Insert: {
          anonymized_at?: string | null
          created_at?: string
          deleted_at?: string | null
          do_not_contact?: boolean
          email?: string | null
          first_name?: string | null
          full_name: string
          id?: string
          instagram_handle?: string | null
          is_decision_maker?: boolean
          notes?: string | null
          phone_e164?: string | null
          preferred_channel?: Database["app"]["Enums"]["channel"]
          role_title?: string | null
          source_id?: number | null
          updated_at?: string
        }
        Update: {
          anonymized_at?: string | null
          created_at?: string
          deleted_at?: string | null
          do_not_contact?: boolean
          email?: string | null
          first_name?: string | null
          full_name?: string
          id?: string
          instagram_handle?: string | null
          is_decision_maker?: boolean
          notes?: string | null
          phone_e164?: string | null
          preferred_channel?: Database["app"]["Enums"]["channel"]
          role_title?: string | null
          source_id?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "contacts_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "sources"
            referencedColumns: ["id"]
          },
        ]
      }
      conversa_objecoes: {
        Row: {
          conversation_id: string
          marcada_em: string
          marcada_por: string | null
          objecao_id: number
          resolvida_em: string | null
          resolvida_por: string | null
        }
        Insert: {
          conversation_id: string
          marcada_em?: string
          marcada_por?: string | null
          objecao_id: number
          resolvida_em?: string | null
          resolvida_por?: string | null
        }
        Update: {
          conversation_id?: string
          marcada_em?: string
          marcada_por?: string | null
          objecao_id?: number
          resolvida_em?: string | null
          resolvida_por?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "conversa_objecoes_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversa_objecoes_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "wa_confirmacoes_devidas"
            referencedColumns: ["conversation_id"]
          },
          {
            foreignKeyName: "conversa_objecoes_marcada_por_fkey"
            columns: ["marcada_por"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversa_objecoes_marcada_por_fkey"
            columns: ["marcada_por"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversa_objecoes_objecao_id_fkey"
            columns: ["objecao_id"]
            isOneToOne: false
            referencedRelation: "objecoes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversa_objecoes_resolvida_por_fkey"
            columns: ["resolvida_por"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversa_objecoes_resolvida_por_fkey"
            columns: ["resolvida_por"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
        ]
      }
      conversa_preferencias: {
        Row: {
          atualizada_em: string
          conversation_id: string
          fixada_em: string | null
          profile_id: string
          silenciada_ate: string | null
        }
        Insert: {
          atualizada_em?: string
          conversation_id: string
          fixada_em?: string | null
          profile_id: string
          silenciada_ate?: string | null
        }
        Update: {
          atualizada_em?: string
          conversation_id?: string
          fixada_em?: string | null
          profile_id?: string
          silenciada_ate?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "conversa_preferencias_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversa_preferencias_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "wa_confirmacoes_devidas"
            referencedColumns: ["conversation_id"]
          },
          {
            foreignKeyName: "conversa_preferencias_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversa_preferencias_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
        ]
      }
      conversa_transferencias: {
        Row: {
          conversation_id: string
          de_pessoa: string | null
          de_setor: number | null
          feita_em: string
          feita_por: string
          id: number
          nota: string | null
          para_pessoa: string | null
          para_setor: number | null
        }
        Insert: {
          conversation_id: string
          de_pessoa?: string | null
          de_setor?: number | null
          feita_em?: string
          feita_por: string
          id?: never
          nota?: string | null
          para_pessoa?: string | null
          para_setor?: number | null
        }
        Update: {
          conversation_id?: string
          de_pessoa?: string | null
          de_setor?: number | null
          feita_em?: string
          feita_por?: string
          id?: never
          nota?: string | null
          para_pessoa?: string | null
          para_setor?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "conversa_transferencias_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversa_transferencias_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "wa_confirmacoes_devidas"
            referencedColumns: ["conversation_id"]
          },
          {
            foreignKeyName: "conversa_transferencias_de_pessoa_fkey"
            columns: ["de_pessoa"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversa_transferencias_de_pessoa_fkey"
            columns: ["de_pessoa"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversa_transferencias_de_setor_fkey"
            columns: ["de_setor"]
            isOneToOne: false
            referencedRelation: "setores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversa_transferencias_feita_por_fkey"
            columns: ["feita_por"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversa_transferencias_feita_por_fkey"
            columns: ["feita_por"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversa_transferencias_para_pessoa_fkey"
            columns: ["para_pessoa"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversa_transferencias_para_pessoa_fkey"
            columns: ["para_pessoa"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversa_transferencias_para_setor_fkey"
            columns: ["para_setor"]
            isOneToOne: false
            referencedRelation: "setores"
            referencedColumns: ["id"]
          },
        ]
      }
      conversations: {
        Row: {
          ai_confidence: number | null
          ai_intent: string | null
          ai_summary: string | null
          arquivada_em: string | null
          arquivada_por: string | null
          assignee_id: string
          bloqueada_em: string | null
          bloqueada_por: string | null
          bloqueio_erro: string | null
          bloqueio_na_meta: string | null
          bot_estado: string | null
          bot_opcao: string | null
          bot_paused: boolean
          business_number: string
          channel: Database["app"]["Enums"]["channel"]
          contact_id: string | null
          created_at: string
          deal_id: string | null
          ia_analisada_em: string | null
          ia_pendente_desde: string | null
          id: string
          introducao_em: string | null
          last_inbound_at: string | null
          last_message_at: string | null
          last_outbound_at: string | null
          organization_id: string | null
          peer_nome: string | null
          peer_phone_e164: string
          peer_user_id: string | null
          setor_id: number | null
          snoozed_until: string | null
          status: string
          unread_count: number
          updated_at: string
          window_expires_at: string | null
        }
        Insert: {
          ai_confidence?: number | null
          ai_intent?: string | null
          ai_summary?: string | null
          arquivada_em?: string | null
          arquivada_por?: string | null
          assignee_id: string
          bloqueada_em?: string | null
          bloqueada_por?: string | null
          bloqueio_erro?: string | null
          bloqueio_na_meta?: string | null
          bot_estado?: string | null
          bot_opcao?: string | null
          bot_paused?: boolean
          business_number: string
          channel?: Database["app"]["Enums"]["channel"]
          contact_id?: string | null
          created_at?: string
          deal_id?: string | null
          ia_analisada_em?: string | null
          ia_pendente_desde?: string | null
          id?: string
          introducao_em?: string | null
          last_inbound_at?: string | null
          last_message_at?: string | null
          last_outbound_at?: string | null
          organization_id?: string | null
          peer_nome?: string | null
          peer_phone_e164: string
          peer_user_id?: string | null
          setor_id?: number | null
          snoozed_until?: string | null
          status?: string
          unread_count?: number
          updated_at?: string
          window_expires_at?: string | null
        }
        Update: {
          ai_confidence?: number | null
          ai_intent?: string | null
          ai_summary?: string | null
          arquivada_em?: string | null
          arquivada_por?: string | null
          assignee_id?: string
          bloqueada_em?: string | null
          bloqueada_por?: string | null
          bloqueio_erro?: string | null
          bloqueio_na_meta?: string | null
          bot_estado?: string | null
          bot_opcao?: string | null
          bot_paused?: boolean
          business_number?: string
          channel?: Database["app"]["Enums"]["channel"]
          contact_id?: string | null
          created_at?: string
          deal_id?: string | null
          ia_analisada_em?: string | null
          ia_pendente_desde?: string | null
          id?: string
          introducao_em?: string | null
          last_inbound_at?: string | null
          last_message_at?: string | null
          last_outbound_at?: string | null
          organization_id?: string | null
          peer_nome?: string | null
          peer_phone_e164?: string
          peer_user_id?: string | null
          setor_id?: number | null
          snoozed_until?: string | null
          status?: string
          unread_count?: number
          updated_at?: string
          window_expires_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "conversations_arquivada_por_fkey"
            columns: ["arquivada_por"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_arquivada_por_fkey"
            columns: ["arquivada_por"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_assignee_id_fkey"
            columns: ["assignee_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_assignee_id_fkey"
            columns: ["assignee_id"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_bloqueada_por_fkey"
            columns: ["bloqueada_por"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_bloqueada_por_fkey"
            columns: ["bloqueada_por"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_setor_id_fkey"
            columns: ["setor_id"]
            isOneToOne: false
            referencedRelation: "setores"
            referencedColumns: ["id"]
          },
        ]
      }
      dead_letters: {
        Row: {
          drenada_em: string
          erro: string | null
          fila: string
          fila_de_origem: string | null
          id: number
          idempotency_key: string | null
          lida_em: string | null
          lida_por: string | null
          morreu_em: string
          msg_id: number | null
          payload: Json
          task_id: string | null
          tentativas: number | null
        }
        Insert: {
          drenada_em?: string
          erro?: string | null
          fila: string
          fila_de_origem?: string | null
          id?: number
          idempotency_key?: string | null
          lida_em?: string | null
          lida_por?: string | null
          morreu_em?: string
          msg_id?: number | null
          payload?: Json
          task_id?: string | null
          tentativas?: number | null
        }
        Update: {
          drenada_em?: string
          erro?: string | null
          fila?: string
          fila_de_origem?: string | null
          id?: number
          idempotency_key?: string | null
          lida_em?: string | null
          lida_por?: string | null
          morreu_em?: string
          msg_id?: number | null
          payload?: Json
          task_id?: string | null
          tentativas?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "dead_letters_lida_por_fkey"
            columns: ["lida_por"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dead_letters_lida_por_fkey"
            columns: ["lida_por"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dead_letters_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      deal_stage_history: {
        Row: {
          changed_at: string
          changed_by: string | null
          deal_id: string
          from_stage_id: number | null
          id: number
          reason: string | null
          to_stage_id: number
        }
        Insert: {
          changed_at?: string
          changed_by?: string | null
          deal_id: string
          from_stage_id?: number | null
          id?: number
          reason?: string | null
          to_stage_id: number
        }
        Update: {
          changed_at?: string
          changed_by?: string | null
          deal_id?: string
          from_stage_id?: number | null
          id?: number
          reason?: string | null
          to_stage_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "deal_stage_history_changed_by_fkey"
            columns: ["changed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deal_stage_history_changed_by_fkey"
            columns: ["changed_by"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deal_stage_history_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deal_stage_history_from_stage_id_fkey"
            columns: ["from_stage_id"]
            isOneToOne: false
            referencedRelation: "stages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deal_stage_history_to_stage_id_fkey"
            columns: ["to_stage_id"]
            isOneToOne: false
            referencedRelation: "stages"
            referencedColumns: ["id"]
          },
        ]
      }
      deals: {
        Row: {
          ai_next_action: Json | null
          ai_summary: string | null
          created_at: string
          entered_stage_at: string
          id: string
          import_batch_id: string | null
          last_activity_at: string | null
          last_channel: Database["app"]["Enums"]["channel"] | null
          last_intent: string | null
          last_intent_at: string | null
          lost_at: string | null
          lost_reason_id: number | null
          needs_attention: boolean
          next_action: string | null
          next_action_at: string | null
          organization_id: string
          owner_id: string | null
          paused_until: string | null
          pipeline_id: number
          primary_contact_id: string | null
          score: number | null
          score_breakdown: Json | null
          source_id: number | null
          stage_change_reason: string | null
          stage_id: number
          status: Database["app"]["Enums"]["deal_status"]
          temperature: Database["app"]["Enums"]["temperature"]
          tier: string | null
          updated_at: string
          won_at: string | null
        }
        Insert: {
          ai_next_action?: Json | null
          ai_summary?: string | null
          created_at?: string
          entered_stage_at?: string
          id?: string
          import_batch_id?: string | null
          last_activity_at?: string | null
          last_channel?: Database["app"]["Enums"]["channel"] | null
          last_intent?: string | null
          last_intent_at?: string | null
          lost_at?: string | null
          lost_reason_id?: number | null
          needs_attention?: boolean
          next_action?: string | null
          next_action_at?: string | null
          organization_id: string
          owner_id?: string | null
          paused_until?: string | null
          pipeline_id: number
          primary_contact_id?: string | null
          score?: number | null
          score_breakdown?: Json | null
          source_id?: number | null
          stage_change_reason?: string | null
          stage_id: number
          status?: Database["app"]["Enums"]["deal_status"]
          temperature?: Database["app"]["Enums"]["temperature"]
          tier?: string | null
          updated_at?: string
          won_at?: string | null
        }
        Update: {
          ai_next_action?: Json | null
          ai_summary?: string | null
          created_at?: string
          entered_stage_at?: string
          id?: string
          import_batch_id?: string | null
          last_activity_at?: string | null
          last_channel?: Database["app"]["Enums"]["channel"] | null
          last_intent?: string | null
          last_intent_at?: string | null
          lost_at?: string | null
          lost_reason_id?: number | null
          needs_attention?: boolean
          next_action?: string | null
          next_action_at?: string | null
          organization_id?: string
          owner_id?: string | null
          paused_until?: string | null
          pipeline_id?: number
          primary_contact_id?: string | null
          score?: number | null
          score_breakdown?: Json | null
          source_id?: number | null
          stage_change_reason?: string | null
          stage_id?: number
          status?: Database["app"]["Enums"]["deal_status"]
          temperature?: Database["app"]["Enums"]["temperature"]
          tier?: string | null
          updated_at?: string
          won_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "deals_import_batch_id_fkey"
            columns: ["import_batch_id"]
            isOneToOne: false
            referencedRelation: "import_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deals_lost_reason_id_fkey"
            columns: ["lost_reason_id"]
            isOneToOne: false
            referencedRelation: "lost_reasons"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deals_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deals_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deals_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deals_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deals_pipeline_id_fkey"
            columns: ["pipeline_id"]
            isOneToOne: false
            referencedRelation: "pipelines"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deals_primary_contact_id_fkey"
            columns: ["primary_contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deals_primary_contact_id_fkey"
            columns: ["primary_contact_id"]
            isOneToOne: false
            referencedRelation: "contacts_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deals_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "sources"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deals_stage_id_fkey"
            columns: ["stage_id"]
            isOneToOne: false
            referencedRelation: "stages"
            referencedColumns: ["id"]
          },
        ]
      }
      envios_em_massa: {
        Row: {
          acoes: Json
          assinatura: string
          atendentes: string[]
          atualizado_em: string
          concluido_em: string | null
          contar_desde: string
          continuo: boolean
          criado_em: string
          criado_por: string | null
          filtro: Json
          finalidade: string | null
          id: string
          inicio: string
          link_destino: string | null
          modelo_id: number | null
          motivo_parada: string | null
          nome: string
          por_hora: number
          proximo_em: string
          status: string
          texto: string | null
          tipo: string
          variaveis: Json
        }
        Insert: {
          acoes?: Json
          assinatura: string
          atendentes?: string[]
          atualizado_em?: string
          concluido_em?: string | null
          contar_desde?: string
          continuo?: boolean
          criado_em?: string
          criado_por?: string | null
          filtro?: Json
          finalidade?: string | null
          id?: string
          inicio?: string
          link_destino?: string | null
          modelo_id?: number | null
          motivo_parada?: string | null
          nome: string
          por_hora: number
          proximo_em?: string
          status?: string
          texto?: string | null
          tipo: string
          variaveis?: Json
        }
        Update: {
          acoes?: Json
          assinatura?: string
          atendentes?: string[]
          atualizado_em?: string
          concluido_em?: string | null
          contar_desde?: string
          continuo?: boolean
          criado_em?: string
          criado_por?: string | null
          filtro?: Json
          finalidade?: string | null
          id?: string
          inicio?: string
          link_destino?: string | null
          modelo_id?: number | null
          motivo_parada?: string | null
          nome?: string
          por_hora?: number
          proximo_em?: string
          status?: string
          texto?: string | null
          tipo?: string
          variaveis?: Json
        }
        Relationships: [
          {
            foreignKeyName: "envios_em_massa_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "envios_em_massa_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "envios_em_massa_modelo_id_fkey"
            columns: ["modelo_id"]
            isOneToOne: false
            referencedRelation: "message_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      envios_em_massa_itens: {
        Row: {
          assinante_id: string | null
          botao_em: string | null
          botao_tocado: string | null
          call_attempt_id: string | null
          clicou_em: string | null
          codigo: string
          envio_id: string
          id: number
          ja_na_komune: boolean
          message_id: string | null
          motivo: string | null
          organization_id: string
          posicao: number
          processado_em: string | null
          status: string
        }
        Insert: {
          assinante_id?: string | null
          botao_em?: string | null
          botao_tocado?: string | null
          call_attempt_id?: string | null
          clicou_em?: string | null
          codigo?: string
          envio_id: string
          id?: never
          ja_na_komune?: boolean
          message_id?: string | null
          motivo?: string | null
          organization_id: string
          posicao: number
          processado_em?: string | null
          status?: string
        }
        Update: {
          assinante_id?: string | null
          botao_em?: string | null
          botao_tocado?: string | null
          call_attempt_id?: string | null
          clicou_em?: string | null
          codigo?: string
          envio_id?: string
          id?: never
          ja_na_komune?: boolean
          message_id?: string | null
          motivo?: string | null
          organization_id?: string
          posicao?: number
          processado_em?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "envios_em_massa_itens_assinante_id_fkey"
            columns: ["assinante_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "envios_em_massa_itens_assinante_id_fkey"
            columns: ["assinante_id"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "envios_em_massa_itens_call_attempt_id_fkey"
            columns: ["call_attempt_id"]
            isOneToOne: false
            referencedRelation: "call_attempts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "envios_em_massa_itens_call_attempt_id_fkey"
            columns: ["call_attempt_id"]
            isOneToOne: false
            referencedRelation: "v_call_script_steps"
            referencedColumns: ["attempt_id"]
          },
          {
            foreignKeyName: "envios_em_massa_itens_envio_id_fkey"
            columns: ["envio_id"]
            isOneToOne: false
            referencedRelation: "envios_em_massa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "envios_em_massa_itens_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "envios_em_massa_itens_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "envios_em_massa_itens_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations_view"
            referencedColumns: ["id"]
          },
        ]
      }
      esperas_resolvidas: {
        Row: {
          compromissos: string[]
          conversation_id: string
          desfeita_em: string | null
          id: string
          resolvida_em: string
          resolvida_por: string | null
        }
        Insert: {
          compromissos?: string[]
          conversation_id: string
          desfeita_em?: string | null
          id?: string
          resolvida_em?: string
          resolvida_por?: string | null
        }
        Update: {
          compromissos?: string[]
          conversation_id?: string
          desfeita_em?: string | null
          id?: string
          resolvida_em?: string
          resolvida_por?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "esperas_resolvidas_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "esperas_resolvidas_resolvida_por_fkey"
            columns: ["resolvida_por"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      feedback_da_ia: {
        Row: {
          comentario: string | null
          conversation_id: string | null
          created_at: string
          id: string
          prompt_version: string | null
          tipo: string
          user_id: string | null
          valor_da_ia: string | null
          valor_humano: string | null
        }
        Insert: {
          comentario?: string | null
          conversation_id?: string | null
          created_at?: string
          id?: string
          prompt_version?: string | null
          tipo: string
          user_id?: string | null
          valor_da_ia?: string | null
          valor_humano?: string | null
        }
        Update: {
          comentario?: string | null
          conversation_id?: string | null
          created_at?: string
          id?: string
          prompt_version?: string | null
          tipo?: string
          user_id?: string | null
          valor_da_ia?: string | null
          valor_humano?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "feedback_da_ia_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "feedback_da_ia_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "wa_confirmacoes_devidas"
            referencedColumns: ["conversation_id"]
          },
          {
            foreignKeyName: "feedback_da_ia_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "feedback_da_ia_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
        ]
      }
      ficha_da_conversa: {
        Row: {
          ai_run_id: number | null
          alertas: string[]
          analisada_em: string | null
          analise_completa_em: string | null
          analises_incrementais: number
          confianca: number | null
          conversation_id: string
          created_at: string
          dados_extraidos: Json
          dados_insuficientes: boolean
          intencao: string | null
          motivo: string | null
          objecoes: string[]
          organization_id: string | null
          prompt_version: string | null
          proxima_acao: string | null
          proxima_acao_em: string | null
          resumo: string | null
          score_intencao: number | null
          sentimento: string | null
          sinais: Json
          ultima_mensagem_analisada: string | null
          updated_at: string
        }
        Insert: {
          ai_run_id?: number | null
          alertas?: string[]
          analisada_em?: string | null
          analise_completa_em?: string | null
          analises_incrementais?: number
          confianca?: number | null
          conversation_id: string
          created_at?: string
          dados_extraidos?: Json
          dados_insuficientes?: boolean
          intencao?: string | null
          motivo?: string | null
          objecoes?: string[]
          organization_id?: string | null
          prompt_version?: string | null
          proxima_acao?: string | null
          proxima_acao_em?: string | null
          resumo?: string | null
          score_intencao?: number | null
          sentimento?: string | null
          sinais?: Json
          ultima_mensagem_analisada?: string | null
          updated_at?: string
        }
        Update: {
          ai_run_id?: number | null
          alertas?: string[]
          analisada_em?: string | null
          analise_completa_em?: string | null
          analises_incrementais?: number
          confianca?: number | null
          conversation_id?: string
          created_at?: string
          dados_extraidos?: Json
          dados_insuficientes?: boolean
          intencao?: string | null
          motivo?: string | null
          objecoes?: string[]
          organization_id?: string | null
          prompt_version?: string | null
          proxima_acao?: string | null
          proxima_acao_em?: string | null
          resumo?: string | null
          score_intencao?: number | null
          sentimento?: string | null
          sinais?: Json
          ultima_mensagem_analisada?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "ficha_da_conversa_ai_run_id_fkey"
            columns: ["ai_run_id"]
            isOneToOne: false
            referencedRelation: "ai_runs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ficha_da_conversa_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: true
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ficha_da_conversa_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: true
            referencedRelation: "wa_confirmacoes_devidas"
            referencedColumns: ["conversation_id"]
          },
          {
            foreignKeyName: "ficha_da_conversa_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ficha_da_conversa_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ficha_da_conversa_ultima_mensagem_analisada_fkey"
            columns: ["ultima_mensagem_analisada"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
        ]
      }
      field_provenance: {
        Row: {
          action: string
          batch_id: string | null
          collected_at: string
          collector: string | null
          created_at: string
          field: string
          id: number
          legal_basis: string
          lia_version: string | null
          previous_value_hash: string | null
          reason: string | null
          record_id: string
          record_type: string
          source_id: number | null
          source_url: string | null
          tool: string | null
        }
        Insert: {
          action: string
          batch_id?: string | null
          collected_at?: string
          collector?: string | null
          created_at?: string
          field: string
          id?: number
          legal_basis?: string
          lia_version?: string | null
          previous_value_hash?: string | null
          reason?: string | null
          record_id: string
          record_type: string
          source_id?: number | null
          source_url?: string | null
          tool?: string | null
        }
        Update: {
          action?: string
          batch_id?: string | null
          collected_at?: string
          collector?: string | null
          created_at?: string
          field?: string
          id?: number
          legal_basis?: string
          lia_version?: string | null
          previous_value_hash?: string | null
          reason?: string | null
          record_id?: string
          record_type?: string
          source_id?: number | null
          source_url?: string | null
          tool?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "field_provenance_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "import_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "field_provenance_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "sources"
            referencedColumns: ["id"]
          },
        ]
      }
      geo_places: {
        Row: {
          buscado_em: string
          city_id: number | null
          consulta: string
          consulta_norm: string
          created_at: string
          display_name: string | null
          encontrado: boolean
          escopo: Database["app"]["Enums"]["geo_precision"]
          fonte: string
          id: number
          lat: number | null
          licenca: string
          lng: number | null
          neighborhood: string | null
          osm_addresstype: string | null
          osm_class: string | null
          osm_id: number | null
          osm_type: string | null
          precisao: Database["app"]["Enums"]["geo_precision"] | null
          raio_m: number | null
          updated_at: string
        }
        Insert: {
          buscado_em?: string
          city_id?: number | null
          consulta: string
          consulta_norm: string
          created_at?: string
          display_name?: string | null
          encontrado?: boolean
          escopo: Database["app"]["Enums"]["geo_precision"]
          fonte?: string
          id?: never
          lat?: number | null
          licenca?: string
          lng?: number | null
          neighborhood?: string | null
          osm_addresstype?: string | null
          osm_class?: string | null
          osm_id?: number | null
          osm_type?: string | null
          precisao?: Database["app"]["Enums"]["geo_precision"] | null
          raio_m?: number | null
          updated_at?: string
        }
        Update: {
          buscado_em?: string
          city_id?: number | null
          consulta?: string
          consulta_norm?: string
          created_at?: string
          display_name?: string | null
          encontrado?: boolean
          escopo?: Database["app"]["Enums"]["geo_precision"]
          fonte?: string
          id?: never
          lat?: number | null
          licenca?: string
          lng?: number | null
          neighborhood?: string | null
          osm_addresstype?: string | null
          osm_class?: string | null
          osm_id?: number | null
          osm_type?: string | null
          precisao?: Database["app"]["Enums"]["geo_precision"] | null
          raio_m?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "geo_places_city_id_fkey"
            columns: ["city_id"]
            isOneToOne: false
            referencedRelation: "cities"
            referencedColumns: ["id"]
          },
        ]
      }
      goals: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          metric: Database["app"]["Enums"]["goal_metric"]
          note: string | null
          period: Database["app"]["Enums"]["goal_period"]
          period_start: string
          target: number
          team_id: number | null
          updated_at: string
          user_id: string | null
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          metric: Database["app"]["Enums"]["goal_metric"]
          note?: string | null
          period: Database["app"]["Enums"]["goal_period"]
          period_start: string
          target: number
          team_id?: number | null
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          metric?: Database["app"]["Enums"]["goal_metric"]
          note?: string | null
          period?: Database["app"]["Enums"]["goal_period"]
          period_start?: string
          target?: number
          team_id?: number | null
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "goals_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "goals_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "goals_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "goals_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "goals_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
        ]
      }
      holidays: {
        Row: {
          date: string
          id: number
          name: string
          scope: string
        }
        Insert: {
          date: string
          id?: number
          name: string
          scope?: string
        }
        Update: {
          date?: string
          id?: number
          name?: string
          scope?: string
        }
        Relationships: []
      }
      ia_trabalho_adiado: {
        Row: {
          adiado_em: string
          chave: string
          chave_crua: string
          motivo: string
          payload: Json
          purpose: string
          retomado_em: string | null
          tentativas: number
        }
        Insert: {
          adiado_em?: string
          chave: string
          chave_crua: string
          motivo: string
          payload?: Json
          purpose: string
          retomado_em?: string | null
          tentativas?: number
        }
        Update: {
          adiado_em?: string
          chave?: string
          chave_crua?: string
          motivo?: string
          payload?: Json
          purpose?: string
          retomado_em?: string | null
          tentativas?: number
        }
        Relationships: []
      }
      import_batches: {
        Row: {
          can_undo_until: string
          created_at: string
          error: string | null
          finished_at: string | null
          id: string
          kind: string
          label: string
          license_path: string | null
          params: Json
          source_id: number
          started_at: string | null
          stats: Json
          status: string
          triggered_by: string | null
          updated_at: string
        }
        Insert: {
          can_undo_until?: string
          created_at?: string
          error?: string | null
          finished_at?: string | null
          id?: string
          kind: string
          label: string
          license_path?: string | null
          params?: Json
          source_id: number
          started_at?: string | null
          stats?: Json
          status?: string
          triggered_by?: string | null
          updated_at?: string
        }
        Update: {
          can_undo_until?: string
          created_at?: string
          error?: string | null
          finished_at?: string | null
          id?: string
          kind?: string
          label?: string
          license_path?: string | null
          params?: Json
          source_id?: number
          started_at?: string | null
          stats?: Json
          status?: string
          triggered_by?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "import_batches_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "sources"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "import_batches_triggered_by_fkey"
            columns: ["triggered_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "import_batches_triggered_by_fkey"
            columns: ["triggered_by"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
        ]
      }
      ingest_dedup: {
        Row: {
          attempts: number
          batch_id: string | null
          first_seen_at: string
          idempotency_key: string
          last_error: string | null
          msg_id: number | null
          processed_at: string | null
          queue: string
        }
        Insert: {
          attempts?: number
          batch_id?: string | null
          first_seen_at?: string
          idempotency_key: string
          last_error?: string | null
          msg_id?: number | null
          processed_at?: string | null
          queue: string
        }
        Update: {
          attempts?: number
          batch_id?: string | null
          first_seen_at?: string
          idempotency_key?: string
          last_error?: string | null
          msg_id?: number | null
          processed_at?: string | null
          queue?: string
        }
        Relationships: [
          {
            foreignKeyName: "ingest_dedup_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "import_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ingest_dedup_queue_fkey"
            columns: ["queue"]
            isOneToOne: false
            referencedRelation: "ingest_queues"
            referencedColumns: ["name"]
          },
        ]
      }
      ingest_queues: {
        Row: {
          description: string | null
          dlq: string | null
          max_attempts: number
          name: string
          visibility_seconds: number
          worker: string
        }
        Insert: {
          description?: string | null
          dlq?: string | null
          max_attempts?: number
          name: string
          visibility_seconds: number
          worker?: string
        }
        Update: {
          description?: string | null
          dlq?: string | null
          max_attempts?: number
          name?: string
          visibility_seconds?: number
          worker?: string
        }
        Relationships: [
          {
            foreignKeyName: "ingest_queues_dlq_fkey"
            columns: ["dlq"]
            isOneToOne: false
            referencedRelation: "ingest_queues"
            referencedColumns: ["name"]
          },
        ]
      }
      interaction_outcomes: {
        Row: {
          can_reactivate: boolean
          cooldown_days: number
          counts_as: Database["app"]["Enums"]["door_kind"]
          created_at: string
          id: number
          is_active: boolean
          name: string
          next_action_kind: Database["app"]["Enums"]["task_kind"] | null
          next_action_label: string | null
          next_action_offset_days: number | null
          position: number
          requires_answer: boolean
          requires_lost_reason: boolean
          sets_temperature: Database["app"]["Enums"]["temperature"] | null
          slug: string
          surfaces: Database["app"]["Enums"]["interaction_surface"][]
          target_stage_slug: string | null
        }
        Insert: {
          can_reactivate?: boolean
          cooldown_days?: number
          counts_as?: Database["app"]["Enums"]["door_kind"]
          created_at?: string
          id?: number
          is_active?: boolean
          name: string
          next_action_kind?: Database["app"]["Enums"]["task_kind"] | null
          next_action_label?: string | null
          next_action_offset_days?: number | null
          position?: number
          requires_answer?: boolean
          requires_lost_reason?: boolean
          sets_temperature?: Database["app"]["Enums"]["temperature"] | null
          slug: string
          surfaces: Database["app"]["Enums"]["interaction_surface"][]
          target_stage_slug?: string | null
        }
        Update: {
          can_reactivate?: boolean
          cooldown_days?: number
          counts_as?: Database["app"]["Enums"]["door_kind"]
          created_at?: string
          id?: number
          is_active?: boolean
          name?: string
          next_action_kind?: Database["app"]["Enums"]["task_kind"] | null
          next_action_label?: string | null
          next_action_offset_days?: number | null
          position?: number
          requires_answer?: boolean
          requires_lost_reason?: boolean
          sets_temperature?: Database["app"]["Enums"]["temperature"] | null
          slug?: string
          surfaces?: Database["app"]["Enums"]["interaction_surface"][]
          target_stage_slug?: string | null
        }
        Relationships: []
      }
      komune_event_map: {
        Row: {
          atualiza: string | null
          description: string | null
          external: string
          internal: string
        }
        Insert: {
          atualiza?: string | null
          description?: string | null
          external: string
          internal: string
        }
        Update: {
          atualiza?: string | null
          description?: string | null
          external?: string
          internal?: string
        }
        Relationships: []
      }
      komune_outbox: {
        Row: {
          attempts: number
          first_seen_at: string
          http_status: number | null
          id: string
          idempotency_key: string
          komune_supplier_id: string | null
          last_error: string | null
          motivo: string
          msg_id: number | null
          organization_id: string
          payload: Json
          payload_hash: string
          pre_registration_id: string
          sent_at: string | null
          status: string
          updated_at: string
        }
        Insert: {
          attempts?: number
          first_seen_at?: string
          http_status?: number | null
          id?: string
          idempotency_key: string
          komune_supplier_id?: string | null
          last_error?: string | null
          motivo: string
          msg_id?: number | null
          organization_id: string
          payload: Json
          payload_hash: string
          pre_registration_id: string
          sent_at?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          attempts?: number
          first_seen_at?: string
          http_status?: number | null
          id?: string
          idempotency_key?: string
          komune_supplier_id?: string | null
          last_error?: string | null
          motivo?: string
          msg_id?: number | null
          organization_id?: string
          payload?: Json
          payload_hash?: string
          pre_registration_id?: string
          sent_at?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "komune_outbox_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "komune_outbox_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "komune_outbox_pre_registration_id_fkey"
            columns: ["pre_registration_id"]
            isOneToOne: false
            referencedRelation: "pre_registrations"
            referencedColumns: ["id"]
          },
        ]
      }
      lost_reasons: {
        Row: {
          id: number
          is_active: boolean
          name: string
          position: number
          slug: string
        }
        Insert: {
          id?: number
          is_active?: boolean
          name: string
          position?: number
          slug: string
        }
        Update: {
          id?: number
          is_active?: boolean
          name?: string
          position?: number
          slug?: string
        }
        Relationships: []
      }
      mensagens_favoritas: {
        Row: {
          criada_em: string
          message_id: string
          profile_id: string
        }
        Insert: {
          criada_em?: string
          message_id: string
          profile_id: string
        }
        Update: {
          criada_em?: string
          message_id?: string
          profile_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mensagens_favoritas_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mensagens_favoritas_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mensagens_favoritas_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
        ]
      }
      mercado_anuncio_precos: {
        Row: {
          anuncio_id: string
          coleta_id: number | null
          id: number
          preco: number
          visto_em: string
        }
        Insert: {
          anuncio_id: string
          coleta_id?: number | null
          id?: never
          preco: number
          visto_em: string
        }
        Update: {
          anuncio_id?: string
          coleta_id?: number | null
          id?: never
          preco?: number
          visto_em?: string
        }
        Relationships: [
          {
            foreignKeyName: "mercado_anuncio_precos_anuncio_id_fkey"
            columns: ["anuncio_id"]
            isOneToOne: false
            referencedRelation: "mercado_anuncios"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mercado_anuncio_precos_coleta_id_fkey"
            columns: ["coleta_id"]
            isOneToOne: false
            referencedRelation: "mercado_coletas"
            referencedColumns: ["id"]
          },
        ]
      }
      mercado_anuncios: {
        Row: {
          area_ref: number | null
          area_total: number | null
          area_util: number | null
          atributos: NonNullable<Json>
          bairro: string | null
          banheiros: number | null
          bruto: NonNullable<Json>
          cidade: string | null
          consulta_completa: boolean
          consulta_id: string | null
          contestado_em: string | null
          correcao_humana: Json | null
          data_dado: string
          estado: string
          faltas: number
          fonte: string
          foto_hash: unknown
          geog: unknown
          grupo_dup: string | null
          hash_bruto: string | null
          id: string
          id_externo: string
          lat: number | null
          lng: number | null
          loc_precisao: string | null
          localidade: string | null
          logradouro: string | null
          m2: number | null
          marcas: string[]
          marcas_do_coletor: string[]
          modo: string
          motivo: string | null
          nosso_imovel: boolean | null
          nosso_imovel_codigo: string | null
          origem: string
          possivel_mesmo_imovel: boolean
          preco: number | null
          primeira_coleta_id: number
          primeira_vez_visto: string
          quartos: number | null
          regiao_id: string | null
          representante: boolean | null
          saiu_do_ar_em: string | null
          sub: string | null
          subtipo: string | null
          suites: number | null
          tipo: string
          titulo: string | null
          uf: string
          ultima_coleta_id: number
          ultima_vez_visto: string
          url: string
          vagas: number | null
          valor_condominio: number | null
          verificado_em: string | null
        }
        Insert: {
          area_ref?: never
          area_total?: number | null
          area_util?: number | null
          atributos?: NonNullable<Json>
          bairro?: string | null
          banheiros?: number | null
          bruto?: NonNullable<Json>
          cidade?: string | null
          consulta_completa?: boolean
          consulta_id?: string | null
          contestado_em?: string | null
          correcao_humana?: Json | null
          data_dado?: string
          estado?: string
          faltas?: number
          fonte: string
          foto_hash?: unknown
          geog?: never
          grupo_dup?: string | null
          hash_bruto?: string | null
          id?: string
          id_externo: string
          lat?: number | null
          lng?: number | null
          loc_precisao?: string | null
          localidade?: string | null
          logradouro?: string | null
          m2?: never
          marcas?: string[]
          marcas_do_coletor?: string[]
          modo?: string
          motivo?: string | null
          nosso_imovel?: never
          nosso_imovel_codigo?: string | null
          origem?: string
          possivel_mesmo_imovel?: boolean
          preco?: number | null
          primeira_coleta_id: number
          primeira_vez_visto?: string
          quartos?: number | null
          regiao_id?: string | null
          representante?: never
          saiu_do_ar_em?: string | null
          sub?: string | null
          subtipo?: string | null
          suites?: number | null
          tipo: string
          titulo?: string | null
          uf?: string
          ultima_coleta_id: number
          ultima_vez_visto?: string
          url: string
          vagas?: number | null
          valor_condominio?: number | null
          verificado_em?: string | null
        }
        Update: {
          area_ref?: never
          area_total?: number | null
          area_util?: number | null
          atributos?: NonNullable<Json>
          bairro?: string | null
          banheiros?: number | null
          bruto?: NonNullable<Json>
          cidade?: string | null
          consulta_completa?: boolean
          consulta_id?: string | null
          contestado_em?: string | null
          correcao_humana?: Json | null
          data_dado?: string
          estado?: string
          faltas?: number
          fonte?: string
          foto_hash?: unknown
          geog?: never
          grupo_dup?: string | null
          hash_bruto?: string | null
          id?: string
          id_externo?: string
          lat?: number | null
          lng?: number | null
          loc_precisao?: string | null
          localidade?: string | null
          logradouro?: string | null
          m2?: never
          marcas?: string[]
          marcas_do_coletor?: string[]
          modo?: string
          motivo?: string | null
          nosso_imovel?: never
          nosso_imovel_codigo?: string | null
          origem?: string
          possivel_mesmo_imovel?: boolean
          preco?: number | null
          primeira_coleta_id?: number
          primeira_vez_visto?: string
          quartos?: number | null
          regiao_id?: string | null
          representante?: never
          saiu_do_ar_em?: string | null
          sub?: string | null
          subtipo?: string | null
          suites?: number | null
          tipo?: string
          titulo?: string | null
          uf?: string
          ultima_coleta_id?: number
          ultima_vez_visto?: string
          url?: string
          vagas?: number | null
          valor_condominio?: number | null
          verificado_em?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "mercado_anuncios_fonte_fkey"
            columns: ["fonte"]
            isOneToOne: false
            referencedRelation: "mercado_fontes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mercado_anuncios_primeira_coleta_id_fkey"
            columns: ["primeira_coleta_id"]
            isOneToOne: false
            referencedRelation: "mercado_coletas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mercado_anuncios_regiao_id_fkey"
            columns: ["regiao_id"]
            isOneToOne: false
            referencedRelation: "mercado_regioes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mercado_anuncios_ultima_coleta_id_fkey"
            columns: ["ultima_coleta_id"]
            isOneToOne: false
            referencedRelation: "mercado_coletas"
            referencedColumns: ["id"]
          },
        ]
      }
      mercado_argumento_eventos: {
        Row: {
          argumento_id: string
          em: string
          evento: string
          hash_dados: string | null
          id: number
          motivo: string | null
          numeros_antes: Json | null
          numeros_depois: Json | null
          por: string | null
          prova: Json | null
          status_antes: string | null
          status_depois: string
          texto: string | null
        }
        Insert: {
          argumento_id: string
          em?: string
          evento: string
          hash_dados?: string | null
          id?: never
          motivo?: string | null
          numeros_antes?: Json | null
          numeros_depois?: Json | null
          por?: string | null
          prova?: Json | null
          status_antes?: string | null
          status_depois: string
          texto?: string | null
        }
        Update: {
          argumento_id?: string
          em?: string
          evento?: string
          hash_dados?: string | null
          id?: never
          motivo?: string | null
          numeros_antes?: Json | null
          numeros_depois?: Json | null
          por?: string | null
          prova?: Json | null
          status_antes?: string | null
          status_depois?: string
          texto?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "mercado_argumento_eventos_argumento_id_fkey"
            columns: ["argumento_id"]
            isOneToOne: false
            referencedRelation: "mercado_argumentos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mercado_argumento_eventos_por_fkey"
            columns: ["por"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mercado_argumento_eventos_por_fkey"
            columns: ["por"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
        ]
      }
      mercado_argumentos: {
        Row: {
          anel: string | null
          anuncio_id: string | null
          aprovado_em: string | null
          aprovado_marcas: string[] | null
          aprovado_numeros: Json | null
          aprovado_por: string | null
          aprovado_texto: string | null
          atualizado_em: string
          aviso: string | null
          chave: string
          coletado_em: string
          criado_em: string
          data_dado: string
          eixo: string
          explica_preco: boolean
          ficha_hash: string | null
          fonte_texto: string
          fontes: string[]
          forca: string
          hash_dados: string
          id: string
          imovel_codigo: string
          localidade: string | null
          marcas: string[]
          molde: string
          momentos: string[]
          motivo_status: string | null
          motor_versao: string
          numeros: NonNullable<Json>
          objecoes: string[]
          prova: NonNullable<Json>
          recusado_em: string | null
          recusado_numeros: Json | null
          recusado_por: string | null
          regiao_id: string | null
          regra: string
          regras_versao: string | null
          renovacoes: number
          renovado_em: string | null
          rodadas_seguidas: number
          so_com_preco_dito: boolean
          status: string
          sub: string | null
          texto: string
          ultima_execucao_id: number | null
          ultima_rodada: string | null
          ultima_versao_em: string | null
          ultima_versao_numeros: Json | null
          valido_ate: string
        }
        Insert: {
          anel?: string | null
          anuncio_id?: string | null
          aprovado_em?: string | null
          aprovado_marcas?: string[] | null
          aprovado_numeros?: Json | null
          aprovado_por?: string | null
          aprovado_texto?: string | null
          atualizado_em?: string
          aviso?: string | null
          chave: string
          coletado_em: string
          criado_em?: string
          data_dado: string
          eixo: string
          explica_preco?: boolean
          ficha_hash?: string | null
          fonte_texto: string
          fontes?: string[]
          forca: string
          hash_dados: string
          id?: string
          imovel_codigo: string
          localidade?: string | null
          marcas?: string[]
          molde: string
          momentos?: string[]
          motivo_status?: string | null
          motor_versao: string
          numeros?: NonNullable<Json>
          objecoes?: string[]
          prova?: NonNullable<Json>
          recusado_em?: string | null
          recusado_numeros?: Json | null
          recusado_por?: string | null
          regiao_id?: string | null
          regra: string
          regras_versao?: string | null
          renovacoes?: number
          renovado_em?: string | null
          rodadas_seguidas?: number
          so_com_preco_dito?: boolean
          status?: string
          sub?: string | null
          texto: string
          ultima_execucao_id?: number | null
          ultima_rodada?: string | null
          ultima_versao_em?: string | null
          ultima_versao_numeros?: Json | null
          valido_ate: string
        }
        Update: {
          anel?: string | null
          anuncio_id?: string | null
          aprovado_em?: string | null
          aprovado_marcas?: string[] | null
          aprovado_numeros?: Json | null
          aprovado_por?: string | null
          aprovado_texto?: string | null
          atualizado_em?: string
          aviso?: string | null
          chave?: string
          coletado_em?: string
          criado_em?: string
          data_dado?: string
          eixo?: string
          explica_preco?: boolean
          ficha_hash?: string | null
          fonte_texto?: string
          fontes?: string[]
          forca?: string
          hash_dados?: string
          id?: string
          imovel_codigo?: string
          localidade?: string | null
          marcas?: string[]
          molde?: string
          momentos?: string[]
          motivo_status?: string | null
          motor_versao?: string
          numeros?: NonNullable<Json>
          objecoes?: string[]
          prova?: NonNullable<Json>
          recusado_em?: string | null
          recusado_numeros?: Json | null
          recusado_por?: string | null
          regiao_id?: string | null
          regra?: string
          regras_versao?: string | null
          renovacoes?: number
          renovado_em?: string | null
          rodadas_seguidas?: number
          so_com_preco_dito?: boolean
          status?: string
          sub?: string | null
          texto?: string
          ultima_execucao_id?: number | null
          ultima_rodada?: string | null
          ultima_versao_em?: string | null
          ultima_versao_numeros?: Json | null
          valido_ate?: string
        }
        Relationships: [
          {
            foreignKeyName: "mercado_argumentos_anuncio_id_fkey"
            columns: ["anuncio_id"]
            isOneToOne: false
            referencedRelation: "anuncios"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mercado_argumentos_anuncio_id_fkey"
            columns: ["anuncio_id"]
            isOneToOne: false
            referencedRelation: "anuncios_na_lista"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mercado_argumentos_aprovado_por_fkey"
            columns: ["aprovado_por"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mercado_argumentos_aprovado_por_fkey"
            columns: ["aprovado_por"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mercado_argumentos_recusado_por_fkey"
            columns: ["recusado_por"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mercado_argumentos_recusado_por_fkey"
            columns: ["recusado_por"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mercado_argumentos_regiao_id_fkey"
            columns: ["regiao_id"]
            isOneToOne: false
            referencedRelation: "mercado_regioes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mercado_argumentos_ultima_execucao_id_fkey"
            columns: ["ultima_execucao_id"]
            isOneToOne: false
            referencedRelation: "mercado_motor_execucoes"
            referencedColumns: ["id"]
          },
        ]
      }
      mercado_celulas: {
        Row: {
          calculada_em: string
          causa: string | null
          causa_aprovada_em: string | null
          causa_aprovada_por: string | null
          d: number | null
          estado: string
          mediana: number | null
          mediana_anterior: number | null
          modo: string
          n: number
          n_anterior: number | null
          q1: number | null
          q3: number | null
          quarentena_desde: string | null
          referencia_mediana: number | null
          referencia_mes: string | null
          referencia_n: number | null
          referencia_serie: string | null
          regiao_id: string
          rodada_ref: string | null
          salto: boolean
          sub: string
        }
        Insert: {
          calculada_em?: string
          causa?: string | null
          causa_aprovada_em?: string | null
          causa_aprovada_por?: string | null
          d?: number | null
          estado?: string
          mediana?: number | null
          mediana_anterior?: number | null
          modo: string
          n?: number
          n_anterior?: number | null
          q1?: number | null
          q3?: number | null
          quarentena_desde?: string | null
          referencia_mediana?: number | null
          referencia_mes?: string | null
          referencia_n?: number | null
          referencia_serie?: string | null
          regiao_id: string
          rodada_ref?: string | null
          salto?: boolean
          sub: string
        }
        Update: {
          calculada_em?: string
          causa?: string | null
          causa_aprovada_em?: string | null
          causa_aprovada_por?: string | null
          d?: number | null
          estado?: string
          mediana?: number | null
          mediana_anterior?: number | null
          modo?: string
          n?: number
          n_anterior?: number | null
          q1?: number | null
          q3?: number | null
          quarentena_desde?: string | null
          referencia_mediana?: number | null
          referencia_mes?: string | null
          referencia_n?: number | null
          referencia_serie?: string | null
          regiao_id?: string
          rodada_ref?: string | null
          salto?: boolean
          sub?: string
        }
        Relationships: [
          {
            foreignKeyName: "mercado_celulas_causa_aprovada_por_fkey"
            columns: ["causa_aprovada_por"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mercado_celulas_causa_aprovada_por_fkey"
            columns: ["causa_aprovada_por"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mercado_celulas_regiao_id_fkey"
            columns: ["regiao_id"]
            isOneToOne: false
            referencedRelation: "mercado_regioes"
            referencedColumns: ["id"]
          },
        ]
      }
      mercado_coletas: {
        Row: {
          coletor_versao: string
          custo: number | null
          detalhes: NonNullable<Json>
          erro: string | null
          fim: string | null
          fonte: string
          hash_bruto: string | null
          id: number
          inicio: string
          licenca: string | null
          metodo: string
          novos: number
          origem: string
          quantos: number
          recusados: number
          regiao_id: string | null
          situacao: string
        }
        Insert: {
          coletor_versao: string
          custo?: number | null
          detalhes?: NonNullable<Json>
          erro?: string | null
          fim?: string | null
          fonte: string
          hash_bruto?: string | null
          id?: never
          inicio?: string
          licenca?: string | null
          metodo?: string
          novos?: number
          origem?: string
          quantos?: number
          recusados?: number
          regiao_id?: string | null
          situacao?: string
        }
        Update: {
          coletor_versao?: string
          custo?: number | null
          detalhes?: NonNullable<Json>
          erro?: string | null
          fim?: string | null
          fonte?: string
          hash_bruto?: string | null
          id?: never
          inicio?: string
          licenca?: string | null
          metodo?: string
          novos?: number
          origem?: string
          quantos?: number
          recusados?: number
          regiao_id?: string | null
          situacao?: string
        }
        Relationships: [
          {
            foreignKeyName: "mercado_coletas_fonte_fkey"
            columns: ["fonte"]
            isOneToOne: false
            referencedRelation: "mercado_fontes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mercado_coletas_regiao_id_fkey"
            columns: ["regiao_id"]
            isOneToOne: false
            referencedRelation: "mercado_regioes"
            referencedColumns: ["id"]
          },
        ]
      }
      mercado_conferencias: {
        Row: {
          causa: string | null
          causa_em: string | null
          causa_por: string | null
          conferido_em: string | null
          conferido_por: string | null
          estrato: string
          fonte: string
          hash_rodada: string
          id: number
          item_ref: string
          item_tipo: string
          link: string
          mercado_anuncio_id: string | null
          observacao: string | null
          ok: boolean | null
          ordem: number
          peso: number | null
          preco_do_sistema: number | null
          preco_no_sorteio: number | null
          reclassificada: string | null
          resposta: string | null
          resumo: NonNullable<Json>
          semana: string
          sorteado_em: string
          valor_visto: Json | null
          vence_em: string
        }
        Insert: {
          causa?: string | null
          causa_em?: string | null
          causa_por?: string | null
          conferido_em?: string | null
          conferido_por?: string | null
          estrato: string
          fonte: string
          hash_rodada: string
          id?: never
          item_ref: string
          item_tipo: string
          link: string
          mercado_anuncio_id?: string | null
          observacao?: string | null
          ok?: never
          ordem: number
          peso?: number | null
          preco_do_sistema?: number | null
          preco_no_sorteio?: number | null
          reclassificada?: string | null
          resposta?: string | null
          resumo?: NonNullable<Json>
          semana: string
          sorteado_em?: string
          valor_visto?: Json | null
          vence_em: string
        }
        Update: {
          causa?: string | null
          causa_em?: string | null
          causa_por?: string | null
          conferido_em?: string | null
          conferido_por?: string | null
          estrato?: string
          fonte?: string
          hash_rodada?: string
          id?: never
          item_ref?: string
          item_tipo?: string
          link?: string
          mercado_anuncio_id?: string | null
          observacao?: string | null
          ok?: never
          ordem?: number
          peso?: number | null
          preco_do_sistema?: number | null
          preco_no_sorteio?: number | null
          reclassificada?: string | null
          resposta?: string | null
          resumo?: NonNullable<Json>
          semana?: string
          sorteado_em?: string
          valor_visto?: Json | null
          vence_em?: string
        }
        Relationships: [
          {
            foreignKeyName: "mercado_conferencias_causa_por_fkey"
            columns: ["causa_por"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mercado_conferencias_causa_por_fkey"
            columns: ["causa_por"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mercado_conferencias_conferido_por_fkey"
            columns: ["conferido_por"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mercado_conferencias_conferido_por_fkey"
            columns: ["conferido_por"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mercado_conferencias_fonte_fkey"
            columns: ["fonte"]
            isOneToOne: false
            referencedRelation: "mercado_fontes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mercado_conferencias_mercado_anuncio_id_fkey"
            columns: ["mercado_anuncio_id"]
            isOneToOne: false
            referencedRelation: "mercado_anuncios"
            referencedColumns: ["id"]
          },
        ]
      }
      mercado_fontes: {
        Row: {
          atribuicao: string | null
          atualizada_em: string
          auditada_em: string
          coletor: string | null
          condicoes: string[]
          evidencia: NonNullable<Json>
          frequencia: string
          grupo: string
          id: string
          intervalo_min_seg: number | null
          liberada: boolean
          liberada_em: string | null
          liberada_motivo: string | null
          liberada_por: string | null
          licenca: string | null
          max_por_rodada: number | null
          nome: string
          obs: string | null
          pode_coletar: boolean | null
          reconferir: boolean
          regioes: string[]
          ritmo_maximo: string | null
          tipo_de_dado: string | null
          url: string | null
          veredito: string
        }
        Insert: {
          atribuicao?: string | null
          atualizada_em?: string
          auditada_em: string
          coletor?: string | null
          condicoes?: string[]
          evidencia?: NonNullable<Json>
          frequencia?: string
          grupo: string
          id: string
          intervalo_min_seg?: number | null
          liberada?: boolean
          liberada_em?: string | null
          liberada_motivo?: string | null
          liberada_por?: string | null
          licenca?: string | null
          max_por_rodada?: number | null
          nome: string
          obs?: string | null
          pode_coletar?: never
          reconferir?: boolean
          regioes?: string[]
          ritmo_maximo?: string | null
          tipo_de_dado?: string | null
          url?: string | null
          veredito: string
        }
        Update: {
          atribuicao?: string | null
          atualizada_em?: string
          auditada_em?: string
          coletor?: string | null
          condicoes?: string[]
          evidencia?: NonNullable<Json>
          frequencia?: string
          grupo?: string
          id?: string
          intervalo_min_seg?: number | null
          liberada?: boolean
          liberada_em?: string | null
          liberada_motivo?: string | null
          liberada_por?: string | null
          licenca?: string | null
          max_por_rodada?: number | null
          nome?: string
          obs?: string | null
          pode_coletar?: never
          reconferir?: boolean
          regioes?: string[]
          ritmo_maximo?: string | null
          tipo_de_dado?: string | null
          url?: string | null
          veredito?: string
        }
        Relationships: [
          {
            foreignKeyName: "mercado_fontes_liberada_por_fkey"
            columns: ["liberada_por"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mercado_fontes_liberada_por_fkey"
            columns: ["liberada_por"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
        ]
      }
      mercado_ibge: {
        Row: {
          ano: number
          codigo_ibge: string | null
          coleta_id: number
          coletado_em: string
          crescimento_2010_2022_pct: number | null
          dados: NonNullable<Json>
          definicao: string | null
          escopo: string
          fonte: string
          id: number
          idade_mediana: number | null
          municipio: string
          nome: string
          pct_0_14: number | null
          pct_60_mais: number | null
          pct_alugado: number | null
          pct_apartamento: number | null
          pct_casa: number | null
          pct_proprio: number | null
          pct_uso_ocasional: number | null
          pct_vagos: number | null
          populacao: number | null
          regiao_id: string | null
          renda_media_responsavel: number | null
          renda_mediana_responsavel: number | null
          url: string
        }
        Insert: {
          ano?: number
          codigo_ibge?: string | null
          coleta_id: number
          coletado_em?: string
          crescimento_2010_2022_pct?: number | null
          dados?: NonNullable<Json>
          definicao?: string | null
          escopo: string
          fonte?: string
          id?: never
          idade_mediana?: number | null
          municipio: string
          nome: string
          pct_0_14?: number | null
          pct_60_mais?: number | null
          pct_alugado?: number | null
          pct_apartamento?: number | null
          pct_casa?: number | null
          pct_proprio?: number | null
          pct_uso_ocasional?: number | null
          pct_vagos?: number | null
          populacao?: number | null
          regiao_id?: string | null
          renda_media_responsavel?: number | null
          renda_mediana_responsavel?: number | null
          url: string
        }
        Update: {
          ano?: number
          codigo_ibge?: string | null
          coleta_id?: number
          coletado_em?: string
          crescimento_2010_2022_pct?: number | null
          dados?: NonNullable<Json>
          definicao?: string | null
          escopo?: string
          fonte?: string
          id?: never
          idade_mediana?: number | null
          municipio?: string
          nome?: string
          pct_0_14?: number | null
          pct_60_mais?: number | null
          pct_alugado?: number | null
          pct_apartamento?: number | null
          pct_casa?: number | null
          pct_proprio?: number | null
          pct_uso_ocasional?: number | null
          pct_vagos?: number | null
          populacao?: number | null
          regiao_id?: string | null
          renda_media_responsavel?: number | null
          renda_mediana_responsavel?: number | null
          url?: string
        }
        Relationships: [
          {
            foreignKeyName: "mercado_ibge_coleta_id_fkey"
            columns: ["coleta_id"]
            isOneToOne: false
            referencedRelation: "mercado_coletas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mercado_ibge_fonte_fkey"
            columns: ["fonte"]
            isOneToOne: false
            referencedRelation: "mercado_fontes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mercado_ibge_regiao_id_fkey"
            columns: ["regiao_id"]
            isOneToOne: false
            referencedRelation: "mercado_regioes"
            referencedColumns: ["id"]
          },
        ]
      }
      mercado_indices: {
        Row: {
          amostra: number | null
          aproximado: boolean
          coleta_id: number
          coletado_em: string
          fonte: string
          local: string | null
          mes: string
          metodo: string
          modo: string | null
          nome: string
          obs: string | null
          regiao_id: string | null
          serie: string
          sub: string | null
          unidade: string
          url: string
          valor: number
        }
        Insert: {
          amostra?: number | null
          aproximado?: boolean
          coleta_id: number
          coletado_em?: string
          fonte: string
          local?: string | null
          mes: string
          metodo?: string
          modo?: string | null
          nome: string
          obs?: string | null
          regiao_id?: string | null
          serie: string
          sub?: string | null
          unidade: string
          url: string
          valor: number
        }
        Update: {
          amostra?: number | null
          aproximado?: boolean
          coleta_id?: number
          coletado_em?: string
          fonte?: string
          local?: string | null
          mes?: string
          metodo?: string
          modo?: string | null
          nome?: string
          obs?: string | null
          regiao_id?: string | null
          serie?: string
          sub?: string | null
          unidade?: string
          url?: string
          valor?: number
        }
        Relationships: [
          {
            foreignKeyName: "mercado_indices_coleta_id_fkey"
            columns: ["coleta_id"]
            isOneToOne: false
            referencedRelation: "mercado_coletas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mercado_indices_fonte_fkey"
            columns: ["fonte"]
            isOneToOne: false
            referencedRelation: "mercado_fontes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mercado_indices_regiao_id_fkey"
            columns: ["regiao_id"]
            isOneToOne: false
            referencedRelation: "mercado_regioes"
            referencedColumns: ["id"]
          },
        ]
      }
      mercado_motor_execucoes: {
        Row: {
          executado_em: string
          ficha_hash: string | null
          id: number
          imovel_codigo: string
          motor_versao: string
          n_argumentos: number
          nao_use: string[]
          regras_versao: string | null
          rodada: string | null
        }
        Insert: {
          executado_em?: string
          ficha_hash?: string | null
          id?: never
          imovel_codigo: string
          motor_versao: string
          n_argumentos?: number
          nao_use?: string[]
          regras_versao?: string | null
          rodada?: string | null
        }
        Update: {
          executado_em?: string
          ficha_hash?: string | null
          id?: never
          imovel_codigo?: string
          motor_versao?: string
          n_argumentos?: number
          nao_use?: string[]
          regras_versao?: string | null
          rodada?: string | null
        }
        Relationships: []
      }
      mercado_obras: {
        Row: {
          bairro: string | null
          cidade: string | null
          coleta_id: number
          coletado_em: string
          contestado_em: string | null
          documento: string | null
          fase: string
          fonte: string
          id: number
          id_externo: string
          lat: number | null
          lng: number | null
          local_texto: string | null
          objeto: string
          orgao: string | null
          precisao_ponto: string | null
          publicado_em: string
          regiao_id: string | null
          tipo: string
          unidades: number | null
          url: string
          valor: number | null
        }
        Insert: {
          bairro?: string | null
          cidade?: string | null
          coleta_id: number
          coletado_em?: string
          contestado_em?: string | null
          documento?: string | null
          fase: string
          fonte: string
          id?: never
          id_externo: string
          lat?: number | null
          lng?: number | null
          local_texto?: string | null
          objeto: string
          orgao?: string | null
          precisao_ponto?: string | null
          publicado_em: string
          regiao_id?: string | null
          tipo: string
          unidades?: number | null
          url: string
          valor?: number | null
        }
        Update: {
          bairro?: string | null
          cidade?: string | null
          coleta_id?: number
          coletado_em?: string
          contestado_em?: string | null
          documento?: string | null
          fase?: string
          fonte?: string
          id?: never
          id_externo?: string
          lat?: number | null
          lng?: number | null
          local_texto?: string | null
          objeto?: string
          orgao?: string | null
          precisao_ponto?: string | null
          publicado_em?: string
          regiao_id?: string | null
          tipo?: string
          unidades?: number | null
          url?: string
          valor?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "mercado_obras_coleta_id_fkey"
            columns: ["coleta_id"]
            isOneToOne: false
            referencedRelation: "mercado_coletas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mercado_obras_fonte_fkey"
            columns: ["fonte"]
            isOneToOne: false
            referencedRelation: "mercado_fontes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mercado_obras_regiao_id_fkey"
            columns: ["regiao_id"]
            isOneToOne: false
            referencedRelation: "mercado_regioes"
            referencedColumns: ["id"]
          },
        ]
      }
      mercado_pares: {
        Row: {
          criado_em: string
          decidido_em: string | null
          decidido_por: string | null
          decisao: string | null
          id: number
          imovel_codigo: string
          mercado_anuncio_id: string
          obs: string | null
          preco_na_decisao: number | null
          preco_na_marca: number | null
          regra: string
          tipo: string
        }
        Insert: {
          criado_em?: string
          decidido_em?: string | null
          decidido_por?: string | null
          decisao?: string | null
          id?: never
          imovel_codigo: string
          mercado_anuncio_id: string
          obs?: string | null
          preco_na_decisao?: number | null
          preco_na_marca?: number | null
          regra: string
          tipo: string
        }
        Update: {
          criado_em?: string
          decidido_em?: string | null
          decidido_por?: string | null
          decisao?: string | null
          id?: never
          imovel_codigo?: string
          mercado_anuncio_id?: string
          obs?: string | null
          preco_na_decisao?: number | null
          preco_na_marca?: number | null
          regra?: string
          tipo?: string
        }
        Relationships: [
          {
            foreignKeyName: "mercado_pares_decidido_por_fkey"
            columns: ["decidido_por"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mercado_pares_decidido_por_fkey"
            columns: ["decidido_por"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mercado_pares_mercado_anuncio_id_fkey"
            columns: ["mercado_anuncio_id"]
            isOneToOne: false
            referencedRelation: "mercado_anuncios"
            referencedColumns: ["id"]
          },
        ]
      }
      mercado_proximidades: {
        Row: {
          atribuicao: string
          categoria: string
          coleta_id: number
          coletado_em: string
          confirmado_equipe_em: string | null
          confirmado_por: string | null
          contestado_em: string | null
          data_dado: string
          distancia_dita_m: number | null
          distancia_m: number
          etiqueta: string
          faixa_praia: string | null
          fonte: string
          id: number
          imovel_codigo: string | null
          lat: number | null
          lng: number | null
          mercado_anuncio_id: string | null
          nome: string | null
          osm_id: number
          osm_timestamp: string | null
          osm_tipo: string
          osm_versao: number | null
          precisao_ponto: string
          segunda_fonte: string | null
          segunda_fonte_ok: boolean | null
          suspenso: boolean
          suspenso_motivo: string | null
          url: string
          valido_ate: string
        }
        Insert: {
          atribuicao?: string
          categoria: string
          coleta_id: number
          coletado_em?: string
          confirmado_equipe_em?: string | null
          confirmado_por?: string | null
          contestado_em?: string | null
          data_dado: string
          distancia_dita_m?: never
          distancia_m: number
          etiqueta: string
          faixa_praia?: never
          fonte: string
          id?: never
          imovel_codigo?: string | null
          lat?: number | null
          lng?: number | null
          mercado_anuncio_id?: string | null
          nome?: string | null
          osm_id: number
          osm_timestamp?: string | null
          osm_tipo: string
          osm_versao?: number | null
          precisao_ponto: string
          segunda_fonte?: string | null
          segunda_fonte_ok?: boolean | null
          suspenso?: boolean
          suspenso_motivo?: string | null
          url: string
          valido_ate: string
        }
        Update: {
          atribuicao?: string
          categoria?: string
          coleta_id?: number
          coletado_em?: string
          confirmado_equipe_em?: string | null
          confirmado_por?: string | null
          contestado_em?: string | null
          data_dado?: string
          distancia_dita_m?: never
          distancia_m?: number
          etiqueta?: string
          faixa_praia?: never
          fonte?: string
          id?: never
          imovel_codigo?: string | null
          lat?: number | null
          lng?: number | null
          mercado_anuncio_id?: string | null
          nome?: string | null
          osm_id?: number
          osm_timestamp?: string | null
          osm_tipo?: string
          osm_versao?: number | null
          precisao_ponto?: string
          segunda_fonte?: string | null
          segunda_fonte_ok?: boolean | null
          suspenso?: boolean
          suspenso_motivo?: string | null
          url?: string
          valido_ate?: string
        }
        Relationships: [
          {
            foreignKeyName: "mercado_proximidades_coleta_id_fkey"
            columns: ["coleta_id"]
            isOneToOne: false
            referencedRelation: "mercado_coletas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mercado_proximidades_confirmado_por_fkey"
            columns: ["confirmado_por"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mercado_proximidades_confirmado_por_fkey"
            columns: ["confirmado_por"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mercado_proximidades_fonte_fkey"
            columns: ["fonte"]
            isOneToOne: false
            referencedRelation: "mercado_fontes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mercado_proximidades_mercado_anuncio_id_fkey"
            columns: ["mercado_anuncio_id"]
            isOneToOne: false
            referencedRelation: "mercado_anuncios"
            referencedColumns: ["id"]
          },
        ]
      }
      mercado_regioes: {
        Row: {
          abrangencia: string
          ativa: boolean
          atualizada_em: string
          chaves: string[]
          cidade: string
          codigo_ibge: string | null
          criada_em: string
          curto: string
          definicao: string | null
          id: string
          lat: number | null
          litoral: boolean
          lng: number | null
          nome: string
          papel: string
          poligono: unknown
          uf: string
          vizinhos: NonNullable<Json>
        }
        Insert: {
          abrangencia?: string
          ativa?: boolean
          atualizada_em?: string
          chaves?: string[]
          cidade: string
          codigo_ibge?: string | null
          criada_em?: string
          curto: string
          definicao?: string | null
          id: string
          lat?: number | null
          litoral?: boolean
          lng?: number | null
          nome: string
          papel?: string
          poligono?: unknown
          uf?: string
          vizinhos?: NonNullable<Json>
        }
        Update: {
          abrangencia?: string
          ativa?: boolean
          atualizada_em?: string
          chaves?: string[]
          cidade?: string
          codigo_ibge?: string | null
          criada_em?: string
          curto?: string
          definicao?: string | null
          id?: string
          lat?: number | null
          litoral?: boolean
          lng?: number | null
          nome?: string
          papel?: string
          poligono?: unknown
          uf?: string
          vizinhos?: NonNullable<Json>
        }
        Relationships: []
      }
      mercado_regras: {
        Row: {
          aprovada_em: string | null
          aprovada_por: string | null
          ativa: boolean
          criada_em: string
          obs: string | null
          regras: NonNullable<Json>
          versao: string
        }
        Insert: {
          aprovada_em?: string | null
          aprovada_por?: string | null
          ativa?: boolean
          criada_em?: string
          obs?: string | null
          regras: NonNullable<Json>
          versao: string
        }
        Update: {
          aprovada_em?: string | null
          aprovada_por?: string | null
          ativa?: boolean
          criada_em?: string
          obs?: string | null
          regras?: NonNullable<Json>
          versao?: string
        }
        Relationships: [
          {
            foreignKeyName: "mercado_regras_aprovada_por_fkey"
            columns: ["aprovada_por"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mercado_regras_aprovada_por_fkey"
            columns: ["aprovada_por"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
        ]
      }
      mercado_temporada: {
        Row: {
          anuncios: number
          coleta_id: number
          coletado_em: string
          data_dado: string
          diaria_mediana: number | null
          fonte: string
          id: number
          janela_fim: string
          janela_inicio: string
          metodo: string
          municipio: string
          obs: string | null
          ocupacao_mediana_pct: number | null
          regiao_id: string | null
          url: string
        }
        Insert: {
          anuncios: number
          coleta_id: number
          coletado_em?: string
          data_dado: string
          diaria_mediana?: number | null
          fonte: string
          id?: never
          janela_fim: string
          janela_inicio: string
          metodo?: string
          municipio: string
          obs?: string | null
          ocupacao_mediana_pct?: number | null
          regiao_id?: string | null
          url: string
        }
        Update: {
          anuncios?: number
          coleta_id?: number
          coletado_em?: string
          data_dado?: string
          diaria_mediana?: number | null
          fonte?: string
          id?: never
          janela_fim?: string
          janela_inicio?: string
          metodo?: string
          municipio?: string
          obs?: string | null
          ocupacao_mediana_pct?: number | null
          regiao_id?: string | null
          url?: string
        }
        Relationships: [
          {
            foreignKeyName: "mercado_temporada_coleta_id_fkey"
            columns: ["coleta_id"]
            isOneToOne: false
            referencedRelation: "mercado_coletas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mercado_temporada_fonte_fkey"
            columns: ["fonte"]
            isOneToOne: false
            referencedRelation: "mercado_fontes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mercado_temporada_regiao_id_fkey"
            columns: ["regiao_id"]
            isOneToOne: false
            referencedRelation: "mercado_regioes"
            referencedColumns: ["id"]
          },
        ]
      }
      message_drafts: {
        Row: {
          ai_run_id: number | null
          channel: Database["app"]["Enums"]["channel"]
          contact_id: string | null
          conversation_id: string | null
          created_at: string
          deal_id: string | null
          discard_reason: string | null
          expires_at: string
          final_body: string | null
          foi_editado: boolean | null
          id: string
          kind: string
          message_id: string | null
          organization_id: string
          prompt_version: string | null
          proposed_audio_slug: string | null
          proposed_body: string
          proposed_claims: Json
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          updated_at: string
          validator: Json
        }
        Insert: {
          ai_run_id?: number | null
          channel?: Database["app"]["Enums"]["channel"]
          contact_id?: string | null
          conversation_id?: string | null
          created_at?: string
          deal_id?: string | null
          discard_reason?: string | null
          expires_at?: string
          final_body?: string | null
          foi_editado?: boolean | null
          id?: string
          kind: string
          message_id?: string | null
          organization_id: string
          prompt_version?: string | null
          proposed_audio_slug?: string | null
          proposed_body: string
          proposed_claims?: Json
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          updated_at?: string
          validator?: Json
        }
        Update: {
          ai_run_id?: number | null
          channel?: Database["app"]["Enums"]["channel"]
          contact_id?: string | null
          conversation_id?: string | null
          created_at?: string
          deal_id?: string | null
          discard_reason?: string | null
          expires_at?: string
          final_body?: string | null
          foi_editado?: boolean | null
          id?: string
          kind?: string
          message_id?: string | null
          organization_id?: string
          prompt_version?: string | null
          proposed_audio_slug?: string | null
          proposed_body?: string
          proposed_claims?: Json
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          updated_at?: string
          validator?: Json
        }
        Relationships: [
          {
            foreignKeyName: "message_drafts_ai_run_id_fkey"
            columns: ["ai_run_id"]
            isOneToOne: false
            referencedRelation: "ai_runs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_drafts_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_drafts_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_drafts_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_drafts_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "wa_confirmacoes_devidas"
            referencedColumns: ["conversation_id"]
          },
          {
            foreignKeyName: "message_drafts_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_drafts_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_drafts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_drafts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_drafts_proposed_audio_slug_fkey"
            columns: ["proposed_audio_slug"]
            isOneToOne: false
            referencedRelation: "audio_assets"
            referencedColumns: ["slug"]
          },
          {
            foreignKeyName: "message_drafts_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_drafts_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
        ]
      }
      message_templates: {
        Row: {
          audio_asset_id: string | null
          body: string
          botoes: Json
          category: string
          channel: Database["app"]["Enums"]["channel"]
          created_at: string
          id: number
          is_active: boolean
          kind: string | null
          language: string
          meta_rejection_reason: string | null
          meta_status: string | null
          meta_status_raw: string | null
          meta_synced_at: string | null
          meta_template_id: string | null
          meta_template_name: string | null
          name: string
          segment: string | null
          template_code: string
          updated_at: string
          variables: Json
          variant: string | null
          version: number
        }
        Insert: {
          audio_asset_id?: string | null
          body: string
          botoes?: Json
          category?: string
          channel?: Database["app"]["Enums"]["channel"]
          created_at?: string
          id?: number
          is_active?: boolean
          kind?: string | null
          language?: string
          meta_rejection_reason?: string | null
          meta_status?: string | null
          meta_status_raw?: string | null
          meta_synced_at?: string | null
          meta_template_id?: string | null
          meta_template_name?: string | null
          name: string
          segment?: string | null
          template_code: string
          updated_at?: string
          variables?: Json
          variant?: string | null
          version?: number
        }
        Update: {
          audio_asset_id?: string | null
          body?: string
          botoes?: Json
          category?: string
          channel?: Database["app"]["Enums"]["channel"]
          created_at?: string
          id?: number
          is_active?: boolean
          kind?: string | null
          language?: string
          meta_rejection_reason?: string | null
          meta_status?: string | null
          meta_status_raw?: string | null
          meta_synced_at?: string | null
          meta_template_id?: string | null
          meta_template_name?: string | null
          name?: string
          segment?: string | null
          template_code?: string
          updated_at?: string
          variables?: Json
          variant?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "message_templates_audio_asset_id_fkey"
            columns: ["audio_asset_id"]
            isOneToOne: false
            referencedRelation: "audio_assets"
            referencedColumns: ["id"]
          },
        ]
      }
      messages: {
        Row: {
          activity_id: string | null
          apagada_em: string | null
          apagada_pelo_contato_em: string | null
          apagada_por: string | null
          approved_by: string | null
          audio_asset_id: string | null
          author_kind: string
          billable_category: string | null
          body: string | null
          business_initiated: boolean
          cadence_touch_id: string | null
          contact_id: string | null
          conteudo: Json | null
          conversation_id: string
          corrige_a: string | null
          cost_usd: number | null
          created_at: string
          delivered_at: string | null
          direction: Database["app"]["Enums"]["msg_direction"]
          draft_id: string | null
          editada_pelo_contato_em: string | null
          encaminhada: boolean
          encaminhada_de: string | null
          error_code: string | null
          error_detail: string | null
          failed_at: string | null
          id: string
          is_first_contact: boolean
          media_id: string | null
          media_mime: string | null
          media_nome: string | null
          media_path: string | null
          optout_confirmation: boolean
          organization_id: string | null
          origin: string
          ouvida_em: string | null
          read_at: string | null
          reage_a: string | null
          reage_a_wamid: string | null
          responde_a: string | null
          responde_a_wamid: string | null
          sent_at: string | null
          sent_by: string | null
          status: Database["app"]["Enums"]["msg_status"]
          template_id: number | null
          template_params: Json
          tipo_na_meta: string | null
          transcript: string | null
          type: Database["app"]["Enums"]["msg_type"]
          wa_message_id: string | null
        }
        Insert: {
          activity_id?: string | null
          apagada_em?: string | null
          apagada_pelo_contato_em?: string | null
          apagada_por?: string | null
          approved_by?: string | null
          audio_asset_id?: string | null
          author_kind?: string
          billable_category?: string | null
          body?: string | null
          business_initiated?: boolean
          cadence_touch_id?: string | null
          contact_id?: string | null
          conteudo?: Json | null
          conversation_id: string
          corrige_a?: string | null
          cost_usd?: number | null
          created_at?: string
          delivered_at?: string | null
          direction: Database["app"]["Enums"]["msg_direction"]
          draft_id?: string | null
          editada_pelo_contato_em?: string | null
          encaminhada?: boolean
          encaminhada_de?: string | null
          error_code?: string | null
          error_detail?: string | null
          failed_at?: string | null
          id?: string
          is_first_contact?: boolean
          media_id?: string | null
          media_mime?: string | null
          media_nome?: string | null
          media_path?: string | null
          optout_confirmation?: boolean
          organization_id?: string | null
          origin?: string
          ouvida_em?: string | null
          read_at?: string | null
          reage_a?: string | null
          reage_a_wamid?: string | null
          responde_a?: string | null
          responde_a_wamid?: string | null
          sent_at?: string | null
          sent_by?: string | null
          status?: Database["app"]["Enums"]["msg_status"]
          template_id?: number | null
          template_params?: Json
          tipo_na_meta?: string | null
          transcript?: string | null
          type?: Database["app"]["Enums"]["msg_type"]
          wa_message_id?: string | null
        }
        Update: {
          activity_id?: string | null
          apagada_em?: string | null
          apagada_pelo_contato_em?: string | null
          apagada_por?: string | null
          approved_by?: string | null
          audio_asset_id?: string | null
          author_kind?: string
          billable_category?: string | null
          body?: string | null
          business_initiated?: boolean
          cadence_touch_id?: string | null
          contact_id?: string | null
          conteudo?: Json | null
          conversation_id?: string
          corrige_a?: string | null
          cost_usd?: number | null
          created_at?: string
          delivered_at?: string | null
          direction?: Database["app"]["Enums"]["msg_direction"]
          draft_id?: string | null
          editada_pelo_contato_em?: string | null
          encaminhada?: boolean
          encaminhada_de?: string | null
          error_code?: string | null
          error_detail?: string | null
          failed_at?: string | null
          id?: string
          is_first_contact?: boolean
          media_id?: string | null
          media_mime?: string | null
          media_nome?: string | null
          media_path?: string | null
          optout_confirmation?: boolean
          organization_id?: string | null
          origin?: string
          ouvida_em?: string | null
          read_at?: string | null
          reage_a?: string | null
          reage_a_wamid?: string | null
          responde_a?: string | null
          responde_a_wamid?: string | null
          sent_at?: string | null
          sent_by?: string | null
          status?: Database["app"]["Enums"]["msg_status"]
          template_id?: number | null
          template_params?: Json
          tipo_na_meta?: string | null
          transcript?: string | null
          type?: Database["app"]["Enums"]["msg_type"]
          wa_message_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "messages_activity_id_fkey"
            columns: ["activity_id"]
            isOneToOne: false
            referencedRelation: "activities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_apagada_por_fkey"
            columns: ["apagada_por"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_apagada_por_fkey"
            columns: ["apagada_por"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_audio_asset_id_fkey"
            columns: ["audio_asset_id"]
            isOneToOne: false
            referencedRelation: "audio_assets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_cadence_touch_id_fkey"
            columns: ["cadence_touch_id"]
            isOneToOne: false
            referencedRelation: "cadence_touches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "wa_confirmacoes_devidas"
            referencedColumns: ["conversation_id"]
          },
          {
            foreignKeyName: "messages_corrige_a_fkey"
            columns: ["corrige_a"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_draft_id_fkey"
            columns: ["draft_id"]
            isOneToOne: false
            referencedRelation: "message_drafts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_encaminhada_de_fkey"
            columns: ["encaminhada_de"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_reage_a_fkey"
            columns: ["reage_a"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_responde_a_fkey"
            columns: ["responde_a"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_sent_by_fkey"
            columns: ["sent_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_sent_by_fkey"
            columns: ["sent_by"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "message_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      midia_tentativas: {
        Row: {
          message_id: string
          motivo: string | null
          tentativas: number
          ultima_em: string
        }
        Insert: {
          message_id: string
          motivo?: string | null
          tentativas?: number
          ultima_em?: string
        }
        Update: {
          message_id?: string
          motivo?: string | null
          tentativas?: number
          ultima_em?: string
        }
        Relationships: [
          {
            foreignKeyName: "midia_tentativas_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: true
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
        ]
      }
      objecoes: {
        Row: {
          ativa: boolean
          id: number
          nome: string
          posicao: number
          slug: string
        }
        Insert: {
          ativa?: boolean
          id?: never
          nome: string
          posicao?: number
          slug: string
        }
        Update: {
          ativa?: boolean
          id?: never
          nome?: string
          posicao?: number
          slug?: string
        }
        Relationships: []
      }
      ofertas_por_email: {
        Row: {
          aceita: boolean
          conversation_id: string | null
          id: string
          message_id: string | null
          ocorrido_em: string
          organization_id: string
          origem: string
          registrado_por: string | null
        }
        Insert: {
          aceita: boolean
          conversation_id?: string | null
          id?: string
          message_id?: string | null
          ocorrido_em?: string
          organization_id: string
          origem: string
          registrado_por?: string | null
        }
        Update: {
          aceita?: boolean
          conversation_id?: string | null
          id?: string
          message_id?: string | null
          ocorrido_em?: string
          organization_id?: string
          origem?: string
          registrado_por?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ofertas_por_email_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ofertas_por_email_registrado_por_fkey"
            columns: ["registrado_por"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      organization_categories: {
        Row: {
          category_id: number
          created_at: string
          is_primary: boolean
          organization_id: string
        }
        Insert: {
          category_id: number
          created_at?: string
          is_primary?: boolean
          organization_id: string
        }
        Update: {
          category_id?: number
          created_at?: string
          is_primary?: boolean
          organization_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "organization_categories_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_categories_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_categories_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations_view"
            referencedColumns: ["id"]
          },
        ]
      }
      organization_contacts: {
        Row: {
          contact_id: string
          created_at: string
          is_primary: boolean
          organization_id: string
          role: string | null
        }
        Insert: {
          contact_id: string
          created_at?: string
          is_primary?: boolean
          organization_id: string
          role?: string | null
        }
        Update: {
          contact_id?: string
          created_at?: string
          is_primary?: boolean
          organization_id?: string
          role?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "organization_contacts_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_contacts_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_contacts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_contacts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations_view"
            referencedColumns: ["id"]
          },
        ]
      }
      organization_tags: {
        Row: {
          organization_id: string
          tag_id: number
        }
        Insert: {
          organization_id: string
          tag_id: number
        }
        Update: {
          organization_id?: string
          tag_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "organization_tags_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_tags_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_tags_tag_id_fkey"
            columns: ["tag_id"]
            isOneToOne: false
            referencedRelation: "tags"
            referencedColumns: ["id"]
          },
        ]
      }
      organizations: {
        Row: {
          address: string | null
          anonymized_at: string | null
          city_id: number | null
          cnpj: string | null
          collected_at: string
          collector: string
          created_at: string
          custom: Json
          deleted_at: string | null
          deleted_by: string | null
          deleted_reason: string | null
          description: string | null
          do_not_contact: boolean
          email: string | null
          geo_place_id: number | null
          geo_precision: Database["app"]["Enums"]["geo_precision"] | null
          geo_radius_m: number | null
          geocoded_at: string | null
          geog: unknown
          id: string
          import_batch_id: string | null
          instagram_handle: string | null
          is_natural_person: boolean
          kind: Database["app"]["Enums"]["org_kind"]
          komune_supplier_id: string | null
          lat: number | null
          legal_name: string | null
          lng: number | null
          name: string
          neighborhood: string | null
          owner_id: string | null
          phone_e164: string | null
          place_id: string | null
          price_range: string | null
          rating: number | null
          reviews_count: number | null
          search_name: string | null
          source_id: number
          source_url: string | null
          temperature: Database["app"]["Enums"]["temperature"]
          temperature_override: number | null
          temperature_override_at: string | null
          temperature_override_by: string | null
          temperature_override_reason: string | null
          updated_at: string
          vip: boolean
          website: string | null
          website_domain: string | null
        }
        Insert: {
          address?: string | null
          anonymized_at?: string | null
          city_id?: number | null
          cnpj?: string | null
          collected_at?: string
          collector: string
          created_at?: string
          custom?: Json
          deleted_at?: string | null
          deleted_by?: string | null
          deleted_reason?: string | null
          description?: string | null
          do_not_contact?: boolean
          email?: string | null
          geo_place_id?: number | null
          geo_precision?: Database["app"]["Enums"]["geo_precision"] | null
          geo_radius_m?: number | null
          geocoded_at?: string | null
          geog?: unknown
          id?: string
          import_batch_id?: string | null
          instagram_handle?: string | null
          is_natural_person?: boolean
          kind?: Database["app"]["Enums"]["org_kind"]
          komune_supplier_id?: string | null
          lat?: number | null
          legal_name?: string | null
          lng?: number | null
          name: string
          neighborhood?: string | null
          owner_id?: string | null
          phone_e164?: string | null
          place_id?: string | null
          price_range?: string | null
          rating?: number | null
          reviews_count?: number | null
          search_name?: string | null
          source_id: number
          source_url?: string | null
          temperature?: Database["app"]["Enums"]["temperature"]
          temperature_override?: number | null
          temperature_override_at?: string | null
          temperature_override_by?: string | null
          temperature_override_reason?: string | null
          updated_at?: string
          vip?: boolean
          website?: string | null
          website_domain?: string | null
        }
        Update: {
          address?: string | null
          anonymized_at?: string | null
          city_id?: number | null
          cnpj?: string | null
          collected_at?: string
          collector?: string
          created_at?: string
          custom?: Json
          deleted_at?: string | null
          deleted_by?: string | null
          deleted_reason?: string | null
          description?: string | null
          do_not_contact?: boolean
          email?: string | null
          geo_place_id?: number | null
          geo_precision?: Database["app"]["Enums"]["geo_precision"] | null
          geo_radius_m?: number | null
          geocoded_at?: string | null
          geog?: unknown
          id?: string
          import_batch_id?: string | null
          instagram_handle?: string | null
          is_natural_person?: boolean
          kind?: Database["app"]["Enums"]["org_kind"]
          komune_supplier_id?: string | null
          lat?: number | null
          legal_name?: string | null
          lng?: number | null
          name?: string
          neighborhood?: string | null
          owner_id?: string | null
          phone_e164?: string | null
          place_id?: string | null
          price_range?: string | null
          rating?: number | null
          reviews_count?: number | null
          search_name?: string | null
          source_id?: number
          source_url?: string | null
          temperature?: Database["app"]["Enums"]["temperature"]
          temperature_override?: number | null
          temperature_override_at?: string | null
          temperature_override_by?: string | null
          temperature_override_reason?: string | null
          updated_at?: string
          vip?: boolean
          website?: string | null
          website_domain?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "organizations_city_id_fkey"
            columns: ["city_id"]
            isOneToOne: false
            referencedRelation: "cities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organizations_deleted_by_fkey"
            columns: ["deleted_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organizations_deleted_by_fkey"
            columns: ["deleted_by"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organizations_geo_place_id_fkey"
            columns: ["geo_place_id"]
            isOneToOne: false
            referencedRelation: "geo_places"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organizations_import_batch_id_fkey"
            columns: ["import_batch_id"]
            isOneToOne: false
            referencedRelation: "import_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organizations_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organizations_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organizations_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "sources"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organizations_temperature_override_by_fkey"
            columns: ["temperature_override_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organizations_temperature_override_by_fkey"
            columns: ["temperature_override_by"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
        ]
      }
      pii_access_log: {
        Row: {
          action: string
          actor_id: string
          actor_role: string | null
          created_at: string
          entity_id: string | null
          entity_type: string | null
          id: number
          scope: Json | null
        }
        Insert: {
          action: string
          actor_id: string
          actor_role?: string | null
          created_at?: string
          entity_id?: string | null
          entity_type?: string | null
          id?: number
          scope?: Json | null
        }
        Update: {
          action?: string
          actor_id?: string
          actor_role?: string | null
          created_at?: string
          entity_id?: string | null
          entity_type?: string | null
          id?: number
          scope?: Json | null
        }
        Relationships: []
      }
      pipelines: {
        Row: {
          created_at: string
          id: number
          kind: Database["app"]["Enums"]["org_kind"]
          name: string
          position: number
          slug: string
        }
        Insert: {
          created_at?: string
          id?: number
          kind: Database["app"]["Enums"]["org_kind"]
          name: string
          position?: number
          slug: string
        }
        Update: {
          created_at?: string
          id?: number
          kind?: Database["app"]["Enums"]["org_kind"]
          name?: string
          position?: number
          slug?: string
        }
        Relationships: []
      }
      portal_lead_contatos: {
        Row: {
          criado_em: string
          email: string | null
          lead_id: string
          nome: string | null
          telefone_e164: string | null
        }
        Insert: {
          criado_em?: string
          email?: string | null
          lead_id: string
          nome?: string | null
          telefone_e164?: string | null
        }
        Update: {
          criado_em?: string
          email?: string | null
          lead_id?: string
          nome?: string | null
          telefone_e164?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "portal_lead_contatos_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: true
            referencedRelation: "portal_leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "portal_lead_contatos_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: true
            referencedRelation: "portal_leads_na_lista"
            referencedColumns: ["id"]
          },
        ]
      }
      portal_leads: {
        Row: {
          anuncio_id: string | null
          anuncio_no_canal_pro_id: string | null
          chegada_id: string | null
          client_listing_id: string | null
          contato_apagado_em: string | null
          conversation_id: string | null
          escondido_em: string | null
          escreveu_em: string | null
          id: string
          lead_certo: boolean
          link_historico: string | null
          mcmv: boolean
          mensagem: string | null
          motivo_descarte: string | null
          motivo_escondido: string | null
          organization_id: string | null
          origem: string
          origem_no_portal: string | null
          origin_lead_id: string
          origin_listing_id: string | null
          payload: NonNullable<Json>
          portal: string | null
          recebido_em: string
          recebido_no_portal_em: string | null
          responsavel_id: string | null
          situacao: string
          situacao_em: string | null
          situacao_por: string | null
          suprimido: boolean
          temperatura: string | null
          tipos: string[]
          transacao: string | null
        }
        Insert: {
          anuncio_id?: string | null
          anuncio_no_canal_pro_id?: string | null
          chegada_id?: string | null
          client_listing_id?: string | null
          contato_apagado_em?: string | null
          conversation_id?: string | null
          escondido_em?: string | null
          escreveu_em?: string | null
          id?: string
          lead_certo?: boolean
          link_historico?: string | null
          mcmv?: boolean
          mensagem?: string | null
          motivo_descarte?: string | null
          motivo_escondido?: string | null
          organization_id?: string | null
          origem?: string
          origem_no_portal?: string | null
          origin_lead_id: string
          origin_listing_id?: string | null
          payload?: NonNullable<Json>
          portal?: string | null
          recebido_em?: string
          recebido_no_portal_em?: string | null
          responsavel_id?: string | null
          situacao?: string
          situacao_em?: string | null
          situacao_por?: string | null
          suprimido?: boolean
          temperatura?: string | null
          tipos?: string[]
          transacao?: string | null
        }
        Update: {
          anuncio_id?: string | null
          anuncio_no_canal_pro_id?: string | null
          chegada_id?: string | null
          client_listing_id?: string | null
          contato_apagado_em?: string | null
          conversation_id?: string | null
          escondido_em?: string | null
          escreveu_em?: string | null
          id?: string
          lead_certo?: boolean
          link_historico?: string | null
          mcmv?: boolean
          mensagem?: string | null
          motivo_descarte?: string | null
          motivo_escondido?: string | null
          organization_id?: string | null
          origem?: string
          origem_no_portal?: string | null
          origin_lead_id?: string
          origin_listing_id?: string | null
          payload?: NonNullable<Json>
          portal?: string | null
          recebido_em?: string
          recebido_no_portal_em?: string | null
          responsavel_id?: string | null
          situacao?: string
          situacao_em?: string | null
          situacao_por?: string | null
          suprimido?: boolean
          temperatura?: string | null
          tipos?: string[]
          transacao?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "portal_leads_anuncio_id_fkey"
            columns: ["anuncio_id"]
            isOneToOne: false
            referencedRelation: "anuncios"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "portal_leads_anuncio_id_fkey"
            columns: ["anuncio_id"]
            isOneToOne: false
            referencedRelation: "anuncios_na_lista"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "portal_leads_anuncio_no_canal_pro_id_fkey"
            columns: ["anuncio_no_canal_pro_id"]
            isOneToOne: false
            referencedRelation: "anuncios_no_canal_pro"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "portal_leads_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "portal_leads_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "portal_leads_responsavel_id_fkey"
            columns: ["responsavel_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "portal_leads_responsavel_id_fkey"
            columns: ["responsavel_id"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "portal_leads_situacao_por_fkey"
            columns: ["situacao_por"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "portal_leads_situacao_por_fkey"
            columns: ["situacao_por"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
        ]
      }
      pre_registration_acceptances: {
        Row: {
          accepted_at: string
          auth_method: string
          consent_event_id: string | null
          created_at: string
          data_authorization: boolean
          id: string
          ip: unknown
          marketing_optin: boolean
          organization_id: string
          photo_import_authorized: boolean
          pre_registration_id: string
          terms_accepted: boolean
          terms_hash: string
          terms_version: string
          user_agent: string
          who_accepted: string
        }
        Insert: {
          accepted_at?: string
          auth_method: string
          consent_event_id?: string | null
          created_at?: string
          data_authorization: boolean
          id?: string
          ip: unknown
          marketing_optin?: boolean
          organization_id: string
          photo_import_authorized?: boolean
          pre_registration_id: string
          terms_accepted: boolean
          terms_hash: string
          terms_version: string
          user_agent: string
          who_accepted: string
        }
        Update: {
          accepted_at?: string
          auth_method?: string
          consent_event_id?: string | null
          created_at?: string
          data_authorization?: boolean
          id?: string
          ip?: unknown
          marketing_optin?: boolean
          organization_id?: string
          photo_import_authorized?: boolean
          pre_registration_id?: string
          terms_accepted?: boolean
          terms_hash?: string
          terms_version?: string
          user_agent?: string
          who_accepted?: string
        }
        Relationships: [
          {
            foreignKeyName: "pre_registration_acceptances_consent_event_id_fkey"
            columns: ["consent_event_id"]
            isOneToOne: false
            referencedRelation: "consent_events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pre_registration_acceptances_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pre_registration_acceptances_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pre_registration_acceptances_pre_registration_id_fkey"
            columns: ["pre_registration_id"]
            isOneToOne: false
            referencedRelation: "pre_registrations"
            referencedColumns: ["id"]
          },
        ]
      }
      pre_registration_events: {
        Row: {
          actor: string
          actor_id: string | null
          created_at: string
          event: string
          id: number
          occurred_at: string
          organization_id: string
          payload: Json
          pre_registration_id: string
        }
        Insert: {
          actor?: string
          actor_id?: string | null
          created_at?: string
          event: string
          id?: number
          occurred_at?: string
          organization_id: string
          payload?: Json
          pre_registration_id: string
        }
        Update: {
          actor?: string
          actor_id?: string | null
          created_at?: string
          event?: string
          id?: number
          occurred_at?: string
          organization_id?: string
          payload?: Json
          pre_registration_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "pre_registration_events_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pre_registration_events_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pre_registration_events_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pre_registration_events_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pre_registration_events_pre_registration_id_fkey"
            columns: ["pre_registration_id"]
            isOneToOne: false
            referencedRelation: "pre_registrations"
            referencedColumns: ["id"]
          },
        ]
      }
      pre_registrations: {
        Row: {
          claim_link_opened_at: string | null
          claim_link_sent_at: string | null
          claim_token_expires_at: string | null
          claim_token_hash: string | null
          claim_token_issued_at: string | null
          claim_token_version: number
          claimed_at: string | null
          claimed_channel: string | null
          completeness_breakdown: Json
          completeness_score: number | null
          contact_id: string | null
          created_at: string
          created_by: string | null
          deal_id: string | null
          expires_at: string
          id: string
          komune_supplier_id: string | null
          organization_id: string
          photos_found_count: number | null
          prefilled: Json
          published: boolean
          purge_after: string | null
          purged_at: string | null
          refused_at: string | null
          refused_reason: string | null
          reminded_at: string | null
          source_label: string | null
          source_url: string | null
          status: Database["app"]["Enums"]["prereg_status"]
          updated_at: string
        }
        Insert: {
          claim_link_opened_at?: string | null
          claim_link_sent_at?: string | null
          claim_token_expires_at?: string | null
          claim_token_hash?: string | null
          claim_token_issued_at?: string | null
          claim_token_version?: number
          claimed_at?: string | null
          claimed_channel?: string | null
          completeness_breakdown?: Json
          completeness_score?: number | null
          contact_id?: string | null
          created_at?: string
          created_by?: string | null
          deal_id?: string | null
          expires_at?: string
          id?: string
          komune_supplier_id?: string | null
          organization_id: string
          photos_found_count?: number | null
          prefilled?: Json
          published?: boolean
          purge_after?: string | null
          purged_at?: string | null
          refused_at?: string | null
          refused_reason?: string | null
          reminded_at?: string | null
          source_label?: string | null
          source_url?: string | null
          status?: Database["app"]["Enums"]["prereg_status"]
          updated_at?: string
        }
        Update: {
          claim_link_opened_at?: string | null
          claim_link_sent_at?: string | null
          claim_token_expires_at?: string | null
          claim_token_hash?: string | null
          claim_token_issued_at?: string | null
          claim_token_version?: number
          claimed_at?: string | null
          claimed_channel?: string | null
          completeness_breakdown?: Json
          completeness_score?: number | null
          contact_id?: string | null
          created_at?: string
          created_by?: string | null
          deal_id?: string | null
          expires_at?: string
          id?: string
          komune_supplier_id?: string | null
          organization_id?: string
          photos_found_count?: number | null
          prefilled?: Json
          published?: boolean
          purge_after?: string | null
          purged_at?: string | null
          refused_at?: string | null
          refused_reason?: string | null
          reminded_at?: string | null
          source_label?: string | null
          source_url?: string | null
          status?: Database["app"]["Enums"]["prereg_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "pre_registrations_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pre_registrations_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pre_registrations_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pre_registrations_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pre_registrations_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pre_registrations_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pre_registrations_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "organizations_view"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          city_id: number | null
          created_at: string
          daily_digest_at: string
          full_name: string
          id: string
          is_active: boolean
          phone_e164: string | null
          role: Database["app"]["Enums"]["user_role"]
          sala_url: string | null
          team_id: number | null
          updated_at: string
        }
        Insert: {
          city_id?: number | null
          created_at?: string
          daily_digest_at?: string
          full_name: string
          id: string
          is_active?: boolean
          phone_e164?: string | null
          role?: Database["app"]["Enums"]["user_role"]
          sala_url?: string | null
          team_id?: number | null
          updated_at?: string
        }
        Update: {
          city_id?: number | null
          created_at?: string
          daily_digest_at?: string
          full_name?: string
          id?: string
          is_active?: boolean
          phone_e164?: string | null
          role?: Database["app"]["Enums"]["user_role"]
          sala_url?: string | null
          team_id?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "profiles_city_id_fkey"
            columns: ["city_id"]
            isOneToOne: false
            referencedRelation: "cities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      proximas_acoes_automaticas: {
        Row: {
          autor: string
          calculada_em: string
          deal_id: string
          em: string | null
          gravada_em: string
          manual_desde: string | null
          manual_texto: string | null
          motivo: string | null
          regra: string
          texto: string
        }
        Insert: {
          autor?: string
          calculada_em?: string
          deal_id: string
          em?: string | null
          gravada_em?: string
          manual_desde?: string | null
          manual_texto?: string | null
          motivo?: string | null
          regra: string
          texto: string
        }
        Update: {
          autor?: string
          calculada_em?: string
          deal_id?: string
          em?: string | null
          gravada_em?: string
          manual_desde?: string | null
          manual_texto?: string | null
          motivo?: string | null
          regra?: string
          texto?: string
        }
        Relationships: [
          {
            foreignKeyName: "proximas_acoes_automaticas_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: true
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
        ]
      }
      publicos_salvos: {
        Row: {
          criado_em: string
          criado_por: string
          filtro: Json
          id: string
          nome: string
        }
        Insert: {
          criado_em?: string
          criado_por?: string
          filtro: Json
          id?: string
          nome: string
        }
        Update: {
          criado_em?: string
          criado_por?: string
          filtro?: Json
          id?: string
          nome?: string
        }
        Relationships: [
          {
            foreignKeyName: "publicos_salvos_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "publicos_salvos_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
        ]
      }
      pulso_do_dia: {
        Row: {
          ai_run_id: number | null
          canais: string[]
          conteudo: Json
          created_at: string
          dia: string
          entregue_em: string | null
          escopo: string
          id: string
          metricas: Json
          texto: string | null
          user_id: string | null
          versao: number
        }
        Insert: {
          ai_run_id?: number | null
          canais?: string[]
          conteudo?: Json
          created_at?: string
          dia: string
          entregue_em?: string | null
          escopo: string
          id?: string
          metricas?: Json
          texto?: string | null
          user_id?: string | null
          versao?: number
        }
        Update: {
          ai_run_id?: number | null
          canais?: string[]
          conteudo?: Json
          created_at?: string
          dia?: string
          entregue_em?: string | null
          escopo?: string
          id?: string
          metricas?: Json
          texto?: string | null
          user_id?: string | null
          versao?: number
        }
        Relationships: [
          {
            foreignKeyName: "pulso_do_dia_ai_run_id_fkey"
            columns: ["ai_run_id"]
            isOneToOne: false
            referencedRelation: "ai_runs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pulso_do_dia_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pulso_do_dia_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
        ]
      }
      raw_capture: {
        Row: {
          batch_id: string
          collector: string
          content_hash: string
          created_at: string
          external_id: string | null
          fetched_at: string
          http_status: number | null
          id: string
          payload: Json
          purge_after: string
          request_key: string
          source_id: number
          source_url: string | null
        }
        Insert: {
          batch_id: string
          collector: string
          content_hash: string
          created_at?: string
          external_id?: string | null
          fetched_at?: string
          http_status?: number | null
          id?: string
          payload: Json
          purge_after?: string
          request_key: string
          source_id: number
          source_url?: string | null
        }
        Update: {
          batch_id?: string
          collector?: string
          content_hash?: string
          created_at?: string
          external_id?: string | null
          fetched_at?: string
          http_status?: number | null
          id?: string
          payload?: Json
          purge_after?: string
          request_key?: string
          source_id?: number
          source_url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "raw_capture_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "import_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "raw_capture_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "sources"
            referencedColumns: ["id"]
          },
        ]
      }
      respostas_rapidas: {
        Row: {
          atalho: string
          ativo: boolean
          criado_em: string
          criado_por: string | null
          id: number
          texto: string
          titulo: string
        }
        Insert: {
          atalho: string
          ativo?: boolean
          criado_em?: string
          criado_por?: string | null
          id?: never
          texto: string
          titulo: string
        }
        Update: {
          atalho?: string
          ativo?: boolean
          criado_em?: string
          criado_por?: string | null
          id?: never
          texto?: string
          titulo?: string
        }
        Relationships: [
          {
            foreignKeyName: "respostas_rapidas_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "respostas_rapidas_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
        ]
      }
      retention_runs: {
        Row: {
          id: number
          ran_at: string
          report: Json
        }
        Insert: {
          id?: number
          ran_at?: string
          report: Json
        }
        Update: {
          id?: number
          ran_at?: string
          report?: Json
        }
        Relationships: []
      }
      reunioes: {
        Row: {
          atualizada_em: string
          aviso_enviado_em: string | null
          confirmada_em: string | null
          confirmada_por: string | null
          contact_id: string | null
          conversation_id: string | null
          criada_em: string
          deal_id: string | null
          dono_id: string
          durante: unknown
          estado: string
          fim: string
          formato: string
          id: string
          inicio: string
          lembrete_em: string | null
          link: string | null
          local: string | null
          marcada_por: string
          marcada_por_id: string | null
          observacao: string | null
          organization_id: string
          remarcada_de: string | null
          task_id: string | null
          titulo: string
        }
        Insert: {
          atualizada_em?: string
          aviso_enviado_em?: string | null
          confirmada_em?: string | null
          confirmada_por?: string | null
          contact_id?: string | null
          conversation_id?: string | null
          criada_em?: string
          deal_id?: string | null
          dono_id: string
          durante?: unknown
          estado?: string
          fim: string
          formato?: string
          id?: string
          inicio: string
          lembrete_em?: string | null
          link?: string | null
          local?: string | null
          marcada_por: string
          marcada_por_id?: string | null
          observacao?: string | null
          organization_id: string
          remarcada_de?: string | null
          task_id?: string | null
          titulo: string
        }
        Update: {
          atualizada_em?: string
          aviso_enviado_em?: string | null
          confirmada_em?: string | null
          confirmada_por?: string | null
          contact_id?: string | null
          conversation_id?: string | null
          criada_em?: string
          deal_id?: string | null
          dono_id?: string
          durante?: unknown
          estado?: string
          fim?: string
          formato?: string
          id?: string
          inicio?: string
          lembrete_em?: string | null
          link?: string | null
          local?: string | null
          marcada_por?: string
          marcada_por_id?: string | null
          observacao?: string | null
          organization_id?: string
          remarcada_de?: string | null
          task_id?: string | null
          titulo?: string
        }
        Relationships: [
          {
            foreignKeyName: "reunioes_confirmada_por_fkey"
            columns: ["confirmada_por"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reunioes_confirmada_por_fkey"
            columns: ["confirmada_por"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reunioes_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reunioes_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reunioes_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reunioes_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "wa_confirmacoes_devidas"
            referencedColumns: ["conversation_id"]
          },
          {
            foreignKeyName: "reunioes_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reunioes_dono_id_fkey"
            columns: ["dono_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reunioes_dono_id_fkey"
            columns: ["dono_id"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reunioes_marcada_por_id_fkey"
            columns: ["marcada_por_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reunioes_marcada_por_id_fkey"
            columns: ["marcada_por_id"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reunioes_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reunioes_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reunioes_remarcada_de_fkey"
            columns: ["remarcada_de"]
            isOneToOne: false
            referencedRelation: "reunioes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reunioes_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      route_plans: {
        Row: {
          assignee_id: string
          computed_at: string | null
          created_at: string
          created_by: string | null
          engine: string
          failure_reason: string | null
          id: string
          origin_label: string
          origin_lat: number
          origin_lng: number
          plan_date: string
          status: Database["app"]["Enums"]["route_status"]
          tentativa: number
          total_meters: number | null
          total_seconds: number | null
          updated_at: string
        }
        Insert: {
          assignee_id: string
          computed_at?: string | null
          created_at?: string
          created_by?: string | null
          engine?: string
          failure_reason?: string | null
          id?: string
          origin_label: string
          origin_lat: number
          origin_lng: number
          plan_date: string
          status?: Database["app"]["Enums"]["route_status"]
          tentativa?: number
          total_meters?: number | null
          total_seconds?: number | null
          updated_at?: string
        }
        Update: {
          assignee_id?: string
          computed_at?: string | null
          created_at?: string
          created_by?: string | null
          engine?: string
          failure_reason?: string | null
          id?: string
          origin_label?: string
          origin_lat?: number
          origin_lng?: number
          plan_date?: string
          status?: Database["app"]["Enums"]["route_status"]
          tentativa?: number
          total_meters?: number | null
          total_seconds?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "route_plans_assignee_id_fkey"
            columns: ["assignee_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "route_plans_assignee_id_fkey"
            columns: ["assignee_id"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "route_plans_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "route_plans_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
        ]
      }
      route_stops: {
        Row: {
          created_at: string
          geo_precision: Database["app"]["Enums"]["geo_precision"]
          geo_radius_m: number | null
          lat: number
          lng: number
          meters_from_prev: number
          organization_id: string
          plan_id: string
          position: number
          seconds_from_prev: number
          task_id: string
        }
        Insert: {
          created_at?: string
          geo_precision: Database["app"]["Enums"]["geo_precision"]
          geo_radius_m?: number | null
          lat: number
          lng: number
          meters_from_prev: number
          organization_id: string
          plan_id: string
          position: number
          seconds_from_prev: number
          task_id: string
        }
        Update: {
          created_at?: string
          geo_precision?: Database["app"]["Enums"]["geo_precision"]
          geo_radius_m?: number | null
          lat?: number
          lng?: number
          meters_from_prev?: number
          organization_id?: string
          plan_id?: string
          position?: number
          seconds_from_prev?: number
          task_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "route_stops_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "route_stops_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "route_stops_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "route_plans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "route_stops_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      setor_membros: {
        Row: {
          profile_id: string
          setor_id: number
        }
        Insert: {
          profile_id: string
          setor_id: number
        }
        Update: {
          profile_id?: string
          setor_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "setor_membros_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "setor_membros_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "setor_membros_setor_id_fkey"
            columns: ["setor_id"]
            isOneToOne: false
            referencedRelation: "setores"
            referencedColumns: ["id"]
          },
        ]
      }
      setores: {
        Row: {
          ativo: boolean
          criado_em: string
          id: number
          nome: string
          posicao: number
          slug: string
        }
        Insert: {
          ativo?: boolean
          criado_em?: string
          id?: never
          nome: string
          posicao?: number
          slug: string
        }
        Update: {
          ativo?: boolean
          criado_em?: string
          id?: never
          nome?: string
          posicao?: number
          slug?: string
        }
        Relationships: []
      }
      sistema_atual_no_arquivo: {
        Row: {
          codigo: string
          em: string
          no_arquivo: boolean
        }
        Insert: {
          codigo: string
          em?: string
          no_arquivo: boolean
        }
        Update: {
          codigo?: string
          em?: string
          no_arquivo?: boolean
        }
        Relationships: []
      }
      source_category_map: {
        Row: {
          aprendido_em: string | null
          aprendido_por: string | null
          category_id: number
          category_source: string
          origem: string
          source_id: number
        }
        Insert: {
          aprendido_em?: string | null
          aprendido_por?: string | null
          category_id: number
          category_source: string
          origem?: string
          source_id: number
        }
        Update: {
          aprendido_em?: string | null
          aprendido_por?: string | null
          category_id?: number
          category_source?: string
          origem?: string
          source_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "source_category_map_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "source_category_map_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "sources"
            referencedColumns: ["id"]
          },
        ]
      }
      source_category_proposta: {
        Row: {
          category_id: number
          category_source: string
          primeira_em: string
          quem: string[]
          source_id: number
          ultima_em: string
          vezes: number
          virou_regra_em: string | null
        }
        Insert: {
          category_id: number
          category_source: string
          primeira_em?: string
          quem?: string[]
          source_id: number
          ultima_em?: string
          vezes?: number
          virou_regra_em?: string | null
        }
        Update: {
          category_id?: number
          category_source?: string
          primeira_em?: string
          quem?: string[]
          source_id?: number
          ultima_em?: string
          vezes?: number
          virou_regra_em?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "source_category_proposta_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "source_category_proposta_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "sources"
            referencedColumns: ["id"]
          },
        ]
      }
      source_record: {
        Row: {
          address: string | null
          batch_id: string | null
          candidate_id: string | null
          capacity_max: number | null
          category_id: number | null
          category_source: string | null
          cep: string | null
          city_id: number | null
          cnpj: string | null
          content_hash: string
          created_at: string
          email: string | null
          expires_at: string | null
          external_id: string
          first_seen_at: string
          flags: string[]
          id: string
          instagram_handle: string | null
          is_mei: boolean | null
          is_natural_person: boolean
          kind: Database["app"]["Enums"]["org_kind"]
          last_seen_at: string
          legal_name: string | null
          name: string
          neighborhood: string | null
          opened_at: string | null
          phone_e164: string | null
          phones: Json
          photos_count: number | null
          place_id: string | null
          price_from: number | null
          rating: number | null
          raw_capture_id: string | null
          registry_status: string | null
          reviews_count: number | null
          search_name: string | null
          source_id: number
          source_url: string | null
          updated_at: string
          website: string | null
          website_domain: string | null
        }
        Insert: {
          address?: string | null
          batch_id?: string | null
          candidate_id?: string | null
          capacity_max?: number | null
          category_id?: number | null
          category_source?: string | null
          cep?: string | null
          city_id?: number | null
          cnpj?: string | null
          content_hash?: string
          created_at?: string
          email?: string | null
          expires_at?: string | null
          external_id: string
          first_seen_at?: string
          flags?: string[]
          id?: string
          instagram_handle?: string | null
          is_mei?: boolean | null
          is_natural_person?: boolean
          kind?: Database["app"]["Enums"]["org_kind"]
          last_seen_at?: string
          legal_name?: string | null
          name: string
          neighborhood?: string | null
          opened_at?: string | null
          phone_e164?: string | null
          phones?: Json
          photos_count?: number | null
          place_id?: string | null
          price_from?: number | null
          rating?: number | null
          raw_capture_id?: string | null
          registry_status?: string | null
          reviews_count?: number | null
          search_name?: string | null
          source_id: number
          source_url?: string | null
          updated_at?: string
          website?: string | null
          website_domain?: string | null
        }
        Update: {
          address?: string | null
          batch_id?: string | null
          candidate_id?: string | null
          capacity_max?: number | null
          category_id?: number | null
          category_source?: string | null
          cep?: string | null
          city_id?: number | null
          cnpj?: string | null
          content_hash?: string
          created_at?: string
          email?: string | null
          expires_at?: string | null
          external_id?: string
          first_seen_at?: string
          flags?: string[]
          id?: string
          instagram_handle?: string | null
          is_mei?: boolean | null
          is_natural_person?: boolean
          kind?: Database["app"]["Enums"]["org_kind"]
          last_seen_at?: string
          legal_name?: string | null
          name?: string
          neighborhood?: string | null
          opened_at?: string | null
          phone_e164?: string | null
          phones?: Json
          photos_count?: number | null
          place_id?: string | null
          price_from?: number | null
          rating?: number | null
          raw_capture_id?: string | null
          registry_status?: string | null
          reviews_count?: number | null
          search_name?: string | null
          source_id?: number
          source_url?: string | null
          updated_at?: string
          website?: string | null
          website_domain?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "source_record_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "import_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "source_record_candidate_id_fkey"
            columns: ["candidate_id"]
            isOneToOne: false
            referencedRelation: "supplier_candidates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "source_record_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "source_record_city_id_fkey"
            columns: ["city_id"]
            isOneToOne: false
            referencedRelation: "cities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "source_record_raw_capture_id_fkey"
            columns: ["raw_capture_id"]
            isOneToOne: false
            referencedRelation: "raw_capture"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "source_record_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "sources"
            referencedColumns: ["id"]
          },
        ]
      }
      sources: {
        Row: {
          base_url: string | null
          config: Json
          created_at: string
          id: number
          is_enabled: boolean
          kind: Database["app"]["Enums"]["source_kind"]
          legal_basis: string
          name: string
          rate_limit_seconds: number
          robots_ok: boolean | null
          slug: string
          terms_notes: string | null
        }
        Insert: {
          base_url?: string | null
          config?: Json
          created_at?: string
          id?: number
          is_enabled?: boolean
          kind: Database["app"]["Enums"]["source_kind"]
          legal_basis?: string
          name: string
          rate_limit_seconds?: number
          robots_ok?: boolean | null
          slug: string
          terms_notes?: string | null
        }
        Update: {
          base_url?: string | null
          config?: Json
          created_at?: string
          id?: number
          is_enabled?: boolean
          kind?: Database["app"]["Enums"]["source_kind"]
          legal_basis?: string
          name?: string
          rate_limit_seconds?: number
          robots_ok?: boolean | null
          slug?: string
          terms_notes?: string | null
        }
        Relationships: []
      }
      stage_equivalences: {
        Row: {
          canonical_slug: string
          created_at: string
          id: number
          note: string | null
          pipeline_id: number
          stage_slug: string
        }
        Insert: {
          canonical_slug: string
          created_at?: string
          id?: never
          note?: string | null
          pipeline_id: number
          stage_slug: string
        }
        Update: {
          canonical_slug?: string
          created_at?: string
          id?: never
          note?: string | null
          pipeline_id?: number
          stage_slug?: string
        }
        Relationships: [
          {
            foreignKeyName: "stage_equivalences_pipeline_id_fkey"
            columns: ["pipeline_id"]
            isOneToOne: false
            referencedRelation: "pipelines"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stage_equivalences_pipeline_id_stage_slug_fkey"
            columns: ["pipeline_id", "stage_slug"]
            isOneToOne: false
            referencedRelation: "stages"
            referencedColumns: ["pipeline_id", "slug"]
          },
        ]
      }
      stages: {
        Row: {
          automations: Json
          created_at: string
          id: number
          is_dormant: boolean
          is_entry: boolean
          is_lost: boolean
          is_optout: boolean
          is_terminal: boolean
          is_won: boolean
          name: string
          pipeline_id: number
          position: number
          required_fields: Json
          retired_at: string | null
          sla_hours: number | null
          slug: string
          temperature: Database["app"]["Enums"]["temperature"]
        }
        Insert: {
          automations?: Json
          created_at?: string
          id?: number
          is_dormant?: boolean
          is_entry?: boolean
          is_lost?: boolean
          is_optout?: boolean
          is_terminal?: boolean
          is_won?: boolean
          name: string
          pipeline_id: number
          position: number
          required_fields?: Json
          retired_at?: string | null
          sla_hours?: number | null
          slug: string
          temperature?: Database["app"]["Enums"]["temperature"]
        }
        Update: {
          automations?: Json
          created_at?: string
          id?: number
          is_dormant?: boolean
          is_entry?: boolean
          is_lost?: boolean
          is_optout?: boolean
          is_terminal?: boolean
          is_won?: boolean
          name?: string
          pipeline_id?: number
          position?: number
          required_fields?: Json
          retired_at?: string | null
          sla_hours?: number | null
          slug?: string
          temperature?: Database["app"]["Enums"]["temperature"]
        }
        Relationships: [
          {
            foreignKeyName: "stages_pipeline_id_fkey"
            columns: ["pipeline_id"]
            isOneToOne: false
            referencedRelation: "pipelines"
            referencedColumns: ["id"]
          },
        ]
      }
      sugestoes_de_campo: {
        Row: {
          campo: string
          confianca: number
          conversation_id: string | null
          created_at: string
          decidido_em: string | null
          decidido_por: string | null
          entidade: string
          entidade_id: string
          id: string
          message_id: string | null
          organization_id: string | null
          status: string
          valor: string
        }
        Insert: {
          campo: string
          confianca: number
          conversation_id?: string | null
          created_at?: string
          decidido_em?: string | null
          decidido_por?: string | null
          entidade: string
          entidade_id: string
          id?: string
          message_id?: string | null
          organization_id?: string | null
          status?: string
          valor: string
        }
        Update: {
          campo?: string
          confianca?: number
          conversation_id?: string | null
          created_at?: string
          decidido_em?: string | null
          decidido_por?: string | null
          entidade?: string
          entidade_id?: string
          id?: string
          message_id?: string | null
          organization_id?: string | null
          status?: string
          valor?: string
        }
        Relationships: [
          {
            foreignKeyName: "sugestoes_de_campo_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sugestoes_de_campo_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "wa_confirmacoes_devidas"
            referencedColumns: ["conversation_id"]
          },
          {
            foreignKeyName: "sugestoes_de_campo_decidido_por_fkey"
            columns: ["decidido_por"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sugestoes_de_campo_decidido_por_fkey"
            columns: ["decidido_por"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sugestoes_de_campo_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sugestoes_de_campo_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sugestoes_de_campo_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations_view"
            referencedColumns: ["id"]
          },
        ]
      }
      supplier_candidates: {
        Row: {
          address: string | null
          category_id: number | null
          city_id: number | null
          cnpj: string | null
          collected_at: string
          collector: string
          created_at: string
          created_by: string | null
          do_not_contact: boolean
          email: string | null
          external_id: string | null
          flags: string[]
          ia_analisado_em: string | null
          ia_categoria_id: number | null
          ia_confianca: number | null
          ia_porque: string | null
          ia_run_id: number | null
          ia_veredito: string | null
          id: string
          import_batch_id: string | null
          instagram_handle: string | null
          is_natural_person: boolean
          kind: Database["app"]["Enums"]["org_kind"]
          legal_name: string | null
          name: string
          neighborhood: string | null
          notes: string | null
          organization_id: string | null
          payload: Json
          phone_e164: string | null
          place_id: string | null
          rating: number | null
          review_reason: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          reviews_count: number | null
          score: number | null
          search_name: string | null
          source_id: number
          source_url: string | null
          status: Database["app"]["Enums"]["candidate_status"]
          tier: string | null
          updated_at: string
          website: string | null
          website_domain: string | null
        }
        Insert: {
          address?: string | null
          category_id?: number | null
          city_id?: number | null
          cnpj?: string | null
          collected_at?: string
          collector: string
          created_at?: string
          created_by?: string | null
          do_not_contact?: boolean
          email?: string | null
          external_id?: string | null
          flags?: string[]
          ia_analisado_em?: string | null
          ia_categoria_id?: number | null
          ia_confianca?: number | null
          ia_porque?: string | null
          ia_run_id?: number | null
          ia_veredito?: string | null
          id?: string
          import_batch_id?: string | null
          instagram_handle?: string | null
          is_natural_person?: boolean
          kind?: Database["app"]["Enums"]["org_kind"]
          legal_name?: string | null
          name: string
          neighborhood?: string | null
          notes?: string | null
          organization_id?: string | null
          payload?: Json
          phone_e164?: string | null
          place_id?: string | null
          rating?: number | null
          review_reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          reviews_count?: number | null
          score?: number | null
          search_name?: string | null
          source_id: number
          source_url?: string | null
          status?: Database["app"]["Enums"]["candidate_status"]
          tier?: string | null
          updated_at?: string
          website?: string | null
          website_domain?: string | null
        }
        Update: {
          address?: string | null
          category_id?: number | null
          city_id?: number | null
          cnpj?: string | null
          collected_at?: string
          collector?: string
          created_at?: string
          created_by?: string | null
          do_not_contact?: boolean
          email?: string | null
          external_id?: string | null
          flags?: string[]
          ia_analisado_em?: string | null
          ia_categoria_id?: number | null
          ia_confianca?: number | null
          ia_porque?: string | null
          ia_run_id?: number | null
          ia_veredito?: string | null
          id?: string
          import_batch_id?: string | null
          instagram_handle?: string | null
          is_natural_person?: boolean
          kind?: Database["app"]["Enums"]["org_kind"]
          legal_name?: string | null
          name?: string
          neighborhood?: string | null
          notes?: string | null
          organization_id?: string | null
          payload?: Json
          phone_e164?: string | null
          place_id?: string | null
          rating?: number | null
          review_reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          reviews_count?: number | null
          score?: number | null
          search_name?: string | null
          source_id?: number
          source_url?: string | null
          status?: Database["app"]["Enums"]["candidate_status"]
          tier?: string | null
          updated_at?: string
          website?: string | null
          website_domain?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "supplier_candidates_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_candidates_city_id_fkey"
            columns: ["city_id"]
            isOneToOne: false
            referencedRelation: "cities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_candidates_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_candidates_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_candidates_ia_categoria_id_fkey"
            columns: ["ia_categoria_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_candidates_ia_run_id_fkey"
            columns: ["ia_run_id"]
            isOneToOne: false
            referencedRelation: "ai_runs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_candidates_import_batch_id_fkey"
            columns: ["import_batch_id"]
            isOneToOne: false
            referencedRelation: "import_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_candidates_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_candidates_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_candidates_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_candidates_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_candidates_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "sources"
            referencedColumns: ["id"]
          },
        ]
      }
      suppression_list: {
        Row: {
          channel: Database["app"]["Enums"]["channel"] | null
          created_at: string
          created_by: string | null
          hash: string
          id: number
          kind: string
          reason: string | null
          source_event_id: string | null
        }
        Insert: {
          channel?: Database["app"]["Enums"]["channel"] | null
          created_at?: string
          created_by?: string | null
          hash: string
          id?: number
          kind: string
          reason?: string | null
          source_event_id?: string | null
        }
        Update: {
          channel?: Database["app"]["Enums"]["channel"] | null
          created_at?: string
          created_by?: string | null
          hash?: string
          id?: number
          kind?: string
          reason?: string | null
          source_event_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "suppression_list_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "suppression_list_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "suppression_list_source_event_id_fkey"
            columns: ["source_event_id"]
            isOneToOne: false
            referencedRelation: "consent_events"
            referencedColumns: ["id"]
          },
        ]
      }
      tags: {
        Row: {
          color: string | null
          created_at: string
          id: number
          name: string
        }
        Insert: {
          color?: string | null
          created_at?: string
          id?: number
          name: string
        }
        Update: {
          color?: string | null
          created_at?: string
          id?: number
          name?: string
        }
        Relationships: []
      }
      tasks: {
        Row: {
          assignee_id: string | null
          completed_at: string | null
          concluida_com_conversa: string | null
          contact_id: string | null
          created_at: string
          created_by: string | null
          deal_id: string | null
          due_at: string | null
          id: string
          kind: Database["app"]["Enums"]["task_kind"]
          organization_id: string | null
          origin: string
          priority: number
          status: Database["app"]["Enums"]["task_status"]
          title: string
          updated_at: string
        }
        Insert: {
          assignee_id?: string | null
          completed_at?: string | null
          concluida_com_conversa?: string | null
          contact_id?: string | null
          created_at?: string
          created_by?: string | null
          deal_id?: string | null
          due_at?: string | null
          id?: string
          kind?: Database["app"]["Enums"]["task_kind"]
          organization_id?: string | null
          origin?: string
          priority?: number
          status?: Database["app"]["Enums"]["task_status"]
          title: string
          updated_at?: string
        }
        Update: {
          assignee_id?: string | null
          completed_at?: string | null
          concluida_com_conversa?: string | null
          contact_id?: string | null
          created_at?: string
          created_by?: string | null
          deal_id?: string | null
          due_at?: string | null
          id?: string
          kind?: Database["app"]["Enums"]["task_kind"]
          organization_id?: string | null
          origin?: string
          priority?: number
          status?: Database["app"]["Enums"]["task_status"]
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "tasks_concluida_com_conversa_fkey"
            columns: ["concluida_com_conversa"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_assignee_id_fkey"
            columns: ["assignee_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_assignee_id_fkey"
            columns: ["assignee_id"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations_view"
            referencedColumns: ["id"]
          },
        ]
      }
      teams: {
        Row: {
          created_at: string
          id: number
          name: string
        }
        Insert: {
          created_at?: string
          id?: number
          name: string
        }
        Update: {
          created_at?: string
          id?: number
          name?: string
        }
        Relationships: []
      }
      visita_dia_chamados: {
        Row: {
          conversation_id: string
          dia_id: string
          em: string
          por: string | null
          situacao: string
        }
        Insert: {
          conversation_id: string
          dia_id: string
          em?: string
          por?: string | null
          situacao?: string
        }
        Update: {
          conversation_id?: string
          dia_id?: string
          em?: string
          por?: string | null
          situacao?: string
        }
        Relationships: [
          {
            foreignKeyName: "visita_dia_chamados_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "visita_dia_chamados_dia_id_fkey"
            columns: ["dia_id"]
            isOneToOne: false
            referencedRelation: "visita_dias"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "visita_dia_chamados_por_fkey"
            columns: ["por"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "visita_dia_chamados_por_fkey"
            columns: ["por"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
        ]
      }
      visita_dia_imoveis: {
        Row: {
          anuncio_id: string
          dia_id: string
        }
        Insert: {
          anuncio_id: string
          dia_id: string
        }
        Update: {
          anuncio_id?: string
          dia_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "visita_dia_imoveis_anuncio_id_fkey"
            columns: ["anuncio_id"]
            isOneToOne: false
            referencedRelation: "anuncios"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "visita_dia_imoveis_anuncio_id_fkey"
            columns: ["anuncio_id"]
            isOneToOne: false
            referencedRelation: "anuncios_na_lista"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "visita_dia_imoveis_dia_id_fkey"
            columns: ["dia_id"]
            isOneToOne: false
            referencedRelation: "visita_dias"
            referencedColumns: ["id"]
          },
        ]
      }
      visita_dias: {
        Row: {
          atualizado_em: string
          cancelado_em: string | null
          cancelado_por: string | null
          criado_em: string
          criado_por: string | null
          dia: string
          horarios: string[]
          id: string
          por_horario: number
          recado: string | null
          responsavel_id: string | null
        }
        Insert: {
          atualizado_em?: string
          cancelado_em?: string | null
          cancelado_por?: string | null
          criado_em?: string
          criado_por?: string | null
          dia: string
          horarios: string[]
          id?: string
          por_horario?: number
          recado?: string | null
          responsavel_id?: string | null
        }
        Update: {
          atualizado_em?: string
          cancelado_em?: string | null
          cancelado_por?: string | null
          criado_em?: string
          criado_por?: string | null
          dia?: string
          horarios?: string[]
          id?: string
          por_horario?: number
          recado?: string | null
          responsavel_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "visita_dias_cancelado_por_fkey"
            columns: ["cancelado_por"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "visita_dias_cancelado_por_fkey"
            columns: ["cancelado_por"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "visita_dias_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "visita_dias_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "visita_dias_responsavel_id_fkey"
            columns: ["responsavel_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "visita_dias_responsavel_id_fkey"
            columns: ["responsavel_id"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
        ]
      }
      visita_imoveis: {
        Row: {
          anuncio_id: string | null
          atualizado_em: string
          atualizado_por: string | null
          codigo: string | null
          endereco: string
          origem: string
          task_id: string
        }
        Insert: {
          anuncio_id?: string | null
          atualizado_em?: string
          atualizado_por?: string | null
          codigo?: string | null
          endereco: string
          origem: string
          task_id: string
        }
        Update: {
          anuncio_id?: string | null
          atualizado_em?: string
          atualizado_por?: string | null
          codigo?: string | null
          endereco?: string
          origem?: string
          task_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "visita_imoveis_anuncio_id_fkey"
            columns: ["anuncio_id"]
            isOneToOne: false
            referencedRelation: "anuncios"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "visita_imoveis_anuncio_id_fkey"
            columns: ["anuncio_id"]
            isOneToOne: false
            referencedRelation: "anuncios_na_lista"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "visita_imoveis_atualizado_por_fkey"
            columns: ["atualizado_por"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "visita_imoveis_atualizado_por_fkey"
            columns: ["atualizado_por"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "visita_imoveis_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: true
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      visita_lembretes: {
        Row: {
          atualizado_em: string
          conversation_id: string | null
          criado_em: string
          enviado_em: string | null
          id: string
          marcada_para: string
          message_id: string | null
          motivo: string | null
          organization_id: string
          respondido_em: string | null
          resposta: string | null
          resposta_message_id: string | null
          reuniao_id: string | null
          situacao: string
          tarefa_remarcar_id: string | null
          task_id: string
          template_id: number | null
        }
        Insert: {
          atualizado_em?: string
          conversation_id?: string | null
          criado_em?: string
          enviado_em?: string | null
          id?: string
          marcada_para: string
          message_id?: string | null
          motivo?: string | null
          organization_id: string
          respondido_em?: string | null
          resposta?: string | null
          resposta_message_id?: string | null
          reuniao_id?: string | null
          situacao: string
          tarefa_remarcar_id?: string | null
          task_id: string
          template_id?: number | null
        }
        Update: {
          atualizado_em?: string
          conversation_id?: string | null
          criado_em?: string
          enviado_em?: string | null
          id?: string
          marcada_para?: string
          message_id?: string | null
          motivo?: string | null
          organization_id?: string
          respondido_em?: string | null
          resposta?: string | null
          resposta_message_id?: string | null
          reuniao_id?: string | null
          situacao?: string
          tarefa_remarcar_id?: string | null
          task_id?: string
          template_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "visita_lembretes_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "visita_lembretes_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: true
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "visita_lembretes_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "visita_lembretes_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "visita_lembretes_resposta_message_id_fkey"
            columns: ["resposta_message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "visita_lembretes_reuniao_id_fkey"
            columns: ["reuniao_id"]
            isOneToOne: false
            referencedRelation: "reunioes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "visita_lembretes_tarefa_remarcar_id_fkey"
            columns: ["tarefa_remarcar_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "visita_lembretes_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "visita_lembretes_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "message_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      visita_perguntas: {
        Row: {
          atualizado_em: string
          com_modelo: boolean
          conversation_id: string | null
          criado_em: string
          enviada_em: string | null
          marcada_para: string
          message_id: string | null
          motivo: string | null
          organization_id: string | null
          respondida_em: string | null
          resposta: string | null
          resposta_message_id: string | null
          situacao: string
          task_id: string
          template_id: number | null
        }
        Insert: {
          atualizado_em?: string
          com_modelo?: boolean
          conversation_id?: string | null
          criado_em?: string
          enviada_em?: string | null
          marcada_para: string
          message_id?: string | null
          motivo?: string | null
          organization_id?: string | null
          respondida_em?: string | null
          resposta?: string | null
          resposta_message_id?: string | null
          situacao: string
          task_id: string
          template_id?: number | null
        }
        Update: {
          atualizado_em?: string
          com_modelo?: boolean
          conversation_id?: string | null
          criado_em?: string
          enviada_em?: string | null
          marcada_para?: string
          message_id?: string | null
          motivo?: string | null
          organization_id?: string | null
          respondida_em?: string | null
          resposta?: string | null
          resposta_message_id?: string | null
          situacao?: string
          task_id?: string
          template_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "visita_perguntas_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "visita_perguntas_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: true
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "visita_perguntas_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "visita_perguntas_resposta_message_id_fkey"
            columns: ["resposta_message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "visita_perguntas_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: true
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "visita_perguntas_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "message_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      voice_call_events: {
        Row: {
          call_id: string
          error_code: string | null
          event: string
          event_at: string | null
          id: number
          provider_call_sid: string
          received_at: string
        }
        Insert: {
          call_id: string
          error_code?: string | null
          event: string
          event_at?: string | null
          id?: never
          provider_call_sid: string
          received_at?: string
        }
        Update: {
          call_id?: string
          error_code?: string | null
          event?: string
          event_at?: string | null
          id?: never
          provider_call_sid?: string
          received_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "voice_call_events_call_id_fkey"
            columns: ["call_id"]
            isOneToOne: false
            referencedRelation: "voice_calls"
            referencedColumns: ["id"]
          },
        ]
      }
      voice_calls: {
        Row: {
          activity_id: string | null
          atendida_em: string | null
          attempt_id: string | null
          contact_id: string | null
          created_at: string
          direction: string
          duracao_seg: number | null
          encerrada_em: string | null
          encerrada_por: string | null
          error_code: string | null
          from_number: string | null
          id: string
          iniciada_em: string
          organization_id: string
          provedor: Database["app"]["Enums"]["call_provider"]
          provider_call_sid: string | null
          provider_parent_sid: string | null
          recording_enabled: boolean
          recording_url: string | null
          status: Database["app"]["Enums"]["voice_call_status"]
          to_number: string
          tocou_em: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          activity_id?: string | null
          atendida_em?: string | null
          attempt_id?: string | null
          contact_id?: string | null
          created_at?: string
          direction?: string
          duracao_seg?: number | null
          encerrada_em?: string | null
          encerrada_por?: string | null
          error_code?: string | null
          from_number?: string | null
          id?: string
          iniciada_em?: string
          organization_id: string
          provedor: Database["app"]["Enums"]["call_provider"]
          provider_call_sid?: string | null
          provider_parent_sid?: string | null
          recording_enabled?: boolean
          recording_url?: string | null
          status?: Database["app"]["Enums"]["voice_call_status"]
          to_number: string
          tocou_em?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          activity_id?: string | null
          atendida_em?: string | null
          attempt_id?: string | null
          contact_id?: string | null
          created_at?: string
          direction?: string
          duracao_seg?: number | null
          encerrada_em?: string | null
          encerrada_por?: string | null
          error_code?: string | null
          from_number?: string | null
          id?: string
          iniciada_em?: string
          organization_id?: string
          provedor?: Database["app"]["Enums"]["call_provider"]
          provider_call_sid?: string | null
          provider_parent_sid?: string | null
          recording_enabled?: boolean
          recording_url?: string | null
          status?: Database["app"]["Enums"]["voice_call_status"]
          to_number?: string
          tocou_em?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "voice_calls_activity_id_fkey"
            columns: ["activity_id"]
            isOneToOne: false
            referencedRelation: "activities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "voice_calls_attempt_id_fkey"
            columns: ["attempt_id"]
            isOneToOne: false
            referencedRelation: "call_attempts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "voice_calls_attempt_id_fkey"
            columns: ["attempt_id"]
            isOneToOne: false
            referencedRelation: "v_call_script_steps"
            referencedColumns: ["attempt_id"]
          },
          {
            foreignKeyName: "voice_calls_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "voice_calls_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "voice_calls_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "voice_calls_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "voice_calls_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "voice_calls_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
        ]
      }
      wa_acoes: {
        Row: {
          chave: string | null
          comecada_em: string | null
          conversation_id: string | null
          dados: Json
          erro: string | null
          erro_codigo: string | null
          estado: string
          feita_em: string | null
          grupo_id: string | null
          id: number
          pedida_em: string
          pedida_por: string | null
          proxima_em: string
          resultado: Json | null
          tentativas: number
          tipo: string
        }
        Insert: {
          chave?: string | null
          comecada_em?: string | null
          conversation_id?: string | null
          dados?: Json
          erro?: string | null
          erro_codigo?: string | null
          estado?: string
          feita_em?: string | null
          grupo_id?: string | null
          id?: never
          pedida_em?: string
          pedida_por?: string | null
          proxima_em?: string
          resultado?: Json | null
          tentativas?: number
          tipo: string
        }
        Update: {
          chave?: string | null
          comecada_em?: string | null
          conversation_id?: string | null
          dados?: Json
          erro?: string | null
          erro_codigo?: string | null
          estado?: string
          feita_em?: string | null
          grupo_id?: string | null
          id?: never
          pedida_em?: string
          pedida_por?: string | null
          proxima_em?: string
          resultado?: Json | null
          tentativas?: number
          tipo?: string
        }
        Relationships: [
          {
            foreignKeyName: "wa_acoes_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wa_acoes_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "wa_confirmacoes_devidas"
            referencedColumns: ["conversation_id"]
          },
          {
            foreignKeyName: "wa_acoes_grupo_id_fkey"
            columns: ["grupo_id"]
            isOneToOne: false
            referencedRelation: "wa_grupos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wa_acoes_pedida_por_fkey"
            columns: ["pedida_por"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wa_acoes_pedida_por_fkey"
            columns: ["pedida_por"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
        ]
      }
      wa_chamadas: {
        Row: {
          atendida_em: string | null
          atendida_por: string | null
          conversation_id: string
          direcao: string
          duracao_seg: number | null
          encerrada_em: string | null
          erro: Json | null
          estado: string
          feita_por: string | null
          id: string
          meta_call_id: string | null
          oferta_sdp: string | null
          quem: string
          resposta_sdp: string | null
          tocou_em: string
        }
        Insert: {
          atendida_em?: string | null
          atendida_por?: string | null
          conversation_id: string
          direcao: string
          duracao_seg?: number | null
          encerrada_em?: string | null
          erro?: Json | null
          estado: string
          feita_por?: string | null
          id?: string
          meta_call_id?: string | null
          oferta_sdp?: string | null
          quem: string
          resposta_sdp?: string | null
          tocou_em?: string
        }
        Update: {
          atendida_em?: string | null
          atendida_por?: string | null
          conversation_id?: string
          direcao?: string
          duracao_seg?: number | null
          encerrada_em?: string | null
          erro?: Json | null
          estado?: string
          feita_por?: string | null
          id?: string
          meta_call_id?: string | null
          oferta_sdp?: string | null
          quem?: string
          resposta_sdp?: string | null
          tocou_em?: string
        }
        Relationships: []
      }
      wa_grupo_mensagens: {
        Row: {
          apagada_em: string | null
          apagada_por: string | null
          body: string | null
          conteudo: Json | null
          created_at: string
          de_nome: string | null
          de_wa_id: string | null
          delivered_at: string | null
          direction: Database["app"]["Enums"]["msg_direction"]
          error_code: string | null
          error_detail: string | null
          failed_at: string | null
          fixada_ate: string | null
          grupo_id: string
          id: string
          media_id: string | null
          media_mime: string | null
          media_nome: string | null
          media_path: string | null
          read_at: string | null
          reage_a: string | null
          reage_a_wamid: string | null
          responde_a: string | null
          responde_a_wamid: string | null
          sent_at: string | null
          sent_by: string | null
          status: Database["app"]["Enums"]["msg_status"]
          tipo_na_meta: string | null
          type: Database["app"]["Enums"]["msg_type"]
          wa_message_id: string | null
        }
        Insert: {
          apagada_em?: string | null
          apagada_por?: string | null
          body?: string | null
          conteudo?: Json | null
          created_at?: string
          de_nome?: string | null
          de_wa_id?: string | null
          delivered_at?: string | null
          direction: Database["app"]["Enums"]["msg_direction"]
          error_code?: string | null
          error_detail?: string | null
          failed_at?: string | null
          fixada_ate?: string | null
          grupo_id: string
          id?: string
          media_id?: string | null
          media_mime?: string | null
          media_nome?: string | null
          media_path?: string | null
          read_at?: string | null
          reage_a?: string | null
          reage_a_wamid?: string | null
          responde_a?: string | null
          responde_a_wamid?: string | null
          sent_at?: string | null
          sent_by?: string | null
          status: Database["app"]["Enums"]["msg_status"]
          tipo_na_meta?: string | null
          type?: Database["app"]["Enums"]["msg_type"]
          wa_message_id?: string | null
        }
        Update: {
          apagada_em?: string | null
          apagada_por?: string | null
          body?: string | null
          conteudo?: Json | null
          created_at?: string
          de_nome?: string | null
          de_wa_id?: string | null
          delivered_at?: string | null
          direction?: Database["app"]["Enums"]["msg_direction"]
          error_code?: string | null
          error_detail?: string | null
          failed_at?: string | null
          fixada_ate?: string | null
          grupo_id?: string
          id?: string
          media_id?: string | null
          media_mime?: string | null
          media_nome?: string | null
          media_path?: string | null
          read_at?: string | null
          reage_a?: string | null
          reage_a_wamid?: string | null
          responde_a?: string | null
          responde_a_wamid?: string | null
          sent_at?: string | null
          sent_by?: string | null
          status?: Database["app"]["Enums"]["msg_status"]
          tipo_na_meta?: string | null
          type?: Database["app"]["Enums"]["msg_type"]
          wa_message_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "wa_grupo_mensagens_apagada_por_fkey"
            columns: ["apagada_por"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wa_grupo_mensagens_apagada_por_fkey"
            columns: ["apagada_por"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wa_grupo_mensagens_grupo_id_fkey"
            columns: ["grupo_id"]
            isOneToOne: false
            referencedRelation: "wa_grupos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wa_grupo_mensagens_reage_a_fkey"
            columns: ["reage_a"]
            isOneToOne: false
            referencedRelation: "wa_grupo_mensagens"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wa_grupo_mensagens_responde_a_fkey"
            columns: ["responde_a"]
            isOneToOne: false
            referencedRelation: "wa_grupo_mensagens"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wa_grupo_mensagens_sent_by_fkey"
            columns: ["sent_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wa_grupo_mensagens_sent_by_fkey"
            columns: ["sent_by"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
        ]
      }
      wa_grupo_participantes: {
        Row: {
          entrou_em: string | null
          grupo_id: string
          nome: string | null
          saiu_em: string | null
          wa_id: string
        }
        Insert: {
          entrou_em?: string | null
          grupo_id: string
          nome?: string | null
          saiu_em?: string | null
          wa_id: string
        }
        Update: {
          entrou_em?: string | null
          grupo_id?: string
          nome?: string | null
          saiu_em?: string | null
          wa_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "wa_grupo_participantes_grupo_id_fkey"
            columns: ["grupo_id"]
            isOneToOne: false
            referencedRelation: "wa_grupos"
            referencedColumns: ["id"]
          },
        ]
      }
      wa_grupo_pedidos: {
        Row: {
          criado_em: string
          decidido_em: string | null
          decidido_por: string | null
          decisao: string | null
          grupo_id: string
          pedido_id: string
          wa_id: string | null
        }
        Insert: {
          criado_em?: string
          decidido_em?: string | null
          decidido_por?: string | null
          decisao?: string | null
          grupo_id: string
          pedido_id: string
          wa_id?: string | null
        }
        Update: {
          criado_em?: string
          decidido_em?: string | null
          decidido_por?: string | null
          decisao?: string | null
          grupo_id?: string
          pedido_id?: string
          wa_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "wa_grupo_pedidos_decidido_por_fkey"
            columns: ["decidido_por"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wa_grupo_pedidos_decidido_por_fkey"
            columns: ["decidido_por"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wa_grupo_pedidos_grupo_id_fkey"
            columns: ["grupo_id"]
            isOneToOne: false
            referencedRelation: "wa_grupos"
            referencedColumns: ["id"]
          },
        ]
      }
      wa_grupos: {
        Row: {
          apagado_em: string | null
          aprovacao: string
          assunto: string
          atualizado_em: string
          business_number: string
          criado_em: string
          criado_por: string | null
          descricao: string | null
          erro: string | null
          estado: string
          foto_path: string | null
          group_id: string | null
          id: string
          last_inbound_at: string | null
          last_message_at: string | null
          link_convite: string | null
          organization_id: string | null
          participantes_total: number | null
          pedido_id: string | null
          unread_count: number
        }
        Insert: {
          apagado_em?: string | null
          aprovacao?: string
          assunto: string
          atualizado_em?: string
          business_number: string
          criado_em?: string
          criado_por?: string | null
          descricao?: string | null
          erro?: string | null
          estado?: string
          foto_path?: string | null
          group_id?: string | null
          id?: string
          last_inbound_at?: string | null
          last_message_at?: string | null
          link_convite?: string | null
          organization_id?: string | null
          participantes_total?: number | null
          pedido_id?: string | null
          unread_count?: number
        }
        Update: {
          apagado_em?: string | null
          aprovacao?: string
          assunto?: string
          atualizado_em?: string
          business_number?: string
          criado_em?: string
          criado_por?: string | null
          descricao?: string | null
          erro?: string | null
          estado?: string
          foto_path?: string | null
          group_id?: string | null
          id?: string
          last_inbound_at?: string | null
          last_message_at?: string | null
          link_convite?: string | null
          organization_id?: string | null
          participantes_total?: number | null
          pedido_id?: string | null
          unread_count?: number
        }
        Relationships: [
          {
            foreignKeyName: "wa_grupos_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wa_grupos_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wa_grupos_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wa_grupos_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations_view"
            referencedColumns: ["id"]
          },
        ]
      }
      wa_permissoes_de_ligar: {
        Row: {
          atualizada_em: string
          conversation_id: string
          estado: string
          expira_em: string | null
          nao_atendidas_seguidas: number
          origem: string | null
          pedida_em: string | null
          permanente: boolean
          respondida_em: string | null
        }
        Insert: {
          atualizada_em?: string
          conversation_id: string
          estado?: string
          expira_em?: string | null
          nao_atendidas_seguidas?: number
          origem?: string | null
          pedida_em?: string | null
          permanente?: boolean
          respondida_em?: string | null
        }
        Update: {
          atualizada_em?: string
          conversation_id?: string
          estado?: string
          expira_em?: string | null
          nao_atendidas_seguidas?: number
          origem?: string | null
          pedida_em?: string | null
          permanente?: boolean
          respondida_em?: string | null
        }
        Relationships: []
      }
      wa_saude_numero: {
        Row: {
          banido: boolean
          campo: string
          conversas_por_dia: number | null
          created_at: string
          evento: string | null
          id: number
          limite_anterior: string | null
          limite_atual: string | null
          numero: string | null
          ocorrido_em: string
          origem: string
          payload: Json
          qualidade: string | null
          restricoes: Json
        }
        Insert: {
          banido?: boolean
          campo: string
          conversas_por_dia?: number | null
          created_at?: string
          evento?: string | null
          id?: number
          limite_anterior?: string | null
          limite_atual?: string | null
          numero?: string | null
          ocorrido_em?: string
          origem: string
          payload?: Json
          qualidade?: string | null
          restricoes?: Json
        }
        Update: {
          banido?: boolean
          campo?: string
          conversas_por_dia?: number | null
          created_at?: string
          evento?: string | null
          id?: number
          limite_anterior?: string | null
          limite_atual?: string | null
          numero?: string | null
          ocorrido_em?: string
          origem?: string
          payload?: Json
          qualidade?: string | null
          restricoes?: Json
        }
        Relationships: []
      }
      webhook_deliveries: {
        Row: {
          delivery_id: string
          event: string | null
          payload: Json
          processed_at: string | null
          received_at: string
          result: Json
          source: string
        }
        Insert: {
          delivery_id: string
          event?: string | null
          payload?: Json
          processed_at?: string | null
          received_at?: string
          result?: Json
          source: string
        }
        Update: {
          delivery_id?: string
          event?: string | null
          payload?: Json
          processed_at?: string | null
          received_at?: string
          result?: Json
          source?: string
        }
        Relationships: []
      }
      weekly_reports: {
        Row: {
          fatos: Json
          gerado_em: string
          gerado_por: string
          gerado_por_id: string | null
          parcial: boolean
          semana_fim: string
          semana_inicio: string
          texto: string
        }
        Insert: {
          fatos: Json
          gerado_em?: string
          gerado_por?: string
          gerado_por_id?: string | null
          parcial?: boolean
          semana_fim: string
          semana_inicio: string
          texto: string
        }
        Update: {
          fatos?: Json
          gerado_em?: string
          gerado_por?: string
          gerado_por_id?: string | null
          parcial?: boolean
          semana_fim?: string
          semana_inicio?: string
          texto?: string
        }
        Relationships: [
          {
            foreignKeyName: "weekly_reports_gerado_por_id_fkey"
            columns: ["gerado_por_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "weekly_reports_gerado_por_id_fkey"
            columns: ["gerado_por_id"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
        ]
      }
      worker_heartbeats: {
        Row: {
          details: Json
          failed_total: number
          host: string | null
          instance: string
          last_beat_at: string
          processed_total: number
          queue: string | null
          started_at: string
          status: string
          version: string | null
          worker: string
        }
        Insert: {
          details?: Json
          failed_total?: number
          host?: string | null
          instance?: string
          last_beat_at?: string
          processed_total?: number
          queue?: string | null
          started_at?: string
          status?: string
          version?: string | null
          worker: string
        }
        Update: {
          details?: Json
          failed_total?: number
          host?: string | null
          instance?: string
          last_beat_at?: string
          processed_total?: number
          queue?: string | null
          started_at?: string
          status?: string
          version?: string | null
          worker?: string
        }
        Relationships: []
      }
    }
    Views: {
      anuncios_na_lista: {
        Row: {
          area_total: number | null
          area_util: number | null
          bairro: string | null
          banheiros: number | null
          capa: string | null
          caracteristicas_qtd: number | null
          cep: string | null
          cidade: string | null
          codigo: string | null
          codigo_no_canal_pro: string | null
          condominio: number | null
          criado_em: string | null
          criado_por_nome: string | null
          descricao_tamanho: number | null
          destaque: string | null
          endereco: string | null
          estado: string | null
          excluido_em: string | null
          falta_pino: boolean | null
          fotos: number | null
          id: string | null
          importado_em: string | null
          iptu: number | null
          leads: number | null
          mostrar_endereco: string | null
          motivo_exclusao: string | null
          negocio: string | null
          no_canal_pro_com_destaque: boolean | null
          no_canal_pro_contatos: number | null
          no_canal_pro_criado_em: string | null
          no_canal_pro_situacao: string | null
          no_canal_pro_visto_em: string | null
          no_canal_pro_visualizacoes: number | null
          no_sistema_atual: boolean | null
          numero: string | null
          origem: string | null
          pendencias: string[] | null
          periodo_aluguel: string | null
          preco_aluguel: number | null
          preco_venda: number | null
          proprietario_id: string | null
          proprietario_nome: string | null
          publicado_em: string | null
          quartos: number | null
          saiu_do_ar_em: string | null
          sistema_atual_em: string | null
          situacao: string | null
          suites: number | null
          tipo: string | null
          titulo: string | null
          ultima_leitura_do_portal: string | null
          updated_at: string | null
          vagas: number | null
          video_youtube: string | null
          vendido_em: string | null
        }
        Relationships: [
          {
            foreignKeyName: "anuncios_proprietario_id_fkey"
            columns: ["proprietario_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "anuncios_proprietario_id_fkey"
            columns: ["proprietario_id"]
            isOneToOne: false
            referencedRelation: "organizations_view"
            referencedColumns: ["id"]
          },
        ]
      }
      canal_por_conversa: {
        Row: {
          canal: string | null
          canal_automatico: string | null
          canal_marcado: string | null
          codigo_do_anuncio: string | null
          confianca: number | null
          conversation_id: string | null
          decidido_automatico_por: string | null
          decidido_por: string | null
          evidencias: Json | null
          fechada_em: string | null
          foto: Json | null
          id: string | null
          inicio_em: string | null
          marcado_em: string | null
          marcado_por: string | null
          marcado_por_nome: string | null
          motivo: string | null
          motivo_automatico: string | null
          organization_id: string | null
          regra_slug: string | null
          situacao: string | null
          subcanal: string | null
          subcanal_automatico: string | null
          subcanal_marcado: string | null
          sugestao_da_ia: Json | null
        }
        Relationships: []
      }
      chegadas_na_lista: {
        Row: {
          canal: string | null
          canal_automatico: string | null
          canal_marcado: string | null
          codigo_do_anuncio: string | null
          confianca: number | null
          conversation_id: string | null
          decidido_automatico_por: string | null
          decidido_por: string | null
          evidencias: Json | null
          fechada_em: string | null
          foto: Json | null
          id: string | null
          inicio_em: string | null
          marcado_em: string | null
          marcado_por: string | null
          marcado_por_nome: string | null
          motivo: string | null
          motivo_automatico: string | null
          organization_id: string | null
          regra_slug: string | null
          situacao: string | null
          subcanal: string | null
          subcanal_automatico: string | null
          subcanal_marcado: string | null
          sugestao_da_ia: Json | null
        }
        Relationships: []
      }
      contacts_view: {
        Row: {
          anonymized_at: string | null
          created_at: string | null
          deleted_at: string | null
          do_not_contact: boolean | null
          email: string | null
          first_name: string | null
          full_name: string | null
          id: string | null
          instagram_handle: string | null
          is_decision_maker: boolean | null
          notes: string | null
          phone_e164: string | null
          phone_is_masked: boolean | null
          preferred_channel: Database["app"]["Enums"]["channel"] | null
          role_title: string | null
          source_id: number | null
          updated_at: string | null
        }
        Insert: {
          anonymized_at?: string | null
          created_at?: string | null
          deleted_at?: string | null
          do_not_contact?: boolean | null
          email?: string | null
          first_name?: string | null
          full_name?: string | null
          id?: string | null
          instagram_handle?: string | null
          is_decision_maker?: boolean | null
          notes?: string | null
          phone_e164?: never
          phone_is_masked?: never
          preferred_channel?: Database["app"]["Enums"]["channel"] | null
          role_title?: string | null
          source_id?: number | null
          updated_at?: string | null
        }
        Update: {
          anonymized_at?: string | null
          created_at?: string | null
          deleted_at?: string | null
          do_not_contact?: boolean | null
          email?: string | null
          first_name?: string | null
          full_name?: string | null
          id?: string | null
          instagram_handle?: string | null
          is_decision_maker?: boolean | null
          notes?: string | null
          phone_e164?: never
          phone_is_masked?: never
          preferred_channel?: Database["app"]["Enums"]["channel"] | null
          role_title?: string | null
          source_id?: number | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "contacts_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "sources"
            referencedColumns: ["id"]
          },
        ]
      }
      organizations_view: {
        Row: {
          address: string | null
          anonymized_at: string | null
          city_id: number | null
          city_name: string | null
          cnpj: string | null
          collected_at: string | null
          collector: string | null
          created_at: string | null
          custom: Json | null
          deleted_at: string | null
          description: string | null
          do_not_contact: boolean | null
          email: string | null
          id: string | null
          instagram_handle: string | null
          is_natural_person: boolean | null
          kind: Database["app"]["Enums"]["org_kind"] | null
          komune_supplier_id: string | null
          lat: number | null
          legal_name: string | null
          lng: number | null
          name: string | null
          neighborhood: string | null
          owner_id: string | null
          phone_e164: string | null
          phone_is_masked: boolean | null
          price_range: string | null
          primary_category_id: number | null
          primary_category_name: string | null
          rating: number | null
          reviews_count: number | null
          search_name: string | null
          source_id: number | null
          source_url: string | null
          temperature: Database["app"]["Enums"]["temperature"] | null
          temperature_override: number | null
          temperature_override_at: string | null
          temperature_override_by: string | null
          temperature_override_reason: string | null
          updated_at: string | null
          vip: boolean | null
          website: string | null
          website_domain: string | null
        }
        Relationships: [
          {
            foreignKeyName: "organization_categories_category_id_fkey"
            columns: ["primary_category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organizations_city_id_fkey"
            columns: ["city_id"]
            isOneToOne: false
            referencedRelation: "cities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organizations_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organizations_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organizations_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "sources"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organizations_temperature_override_by_fkey"
            columns: ["temperature_override_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organizations_temperature_override_by_fkey"
            columns: ["temperature_override_by"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
        ]
      }
      portal_leads_na_lista: {
        Row: {
          anuncio_codigo: string | null
          anuncio_id: string | null
          anuncio_no_canal_pro_id: string | null
          anuncio_titulo: string | null
          chegou_em: string | null
          chegou_por: string | null
          client_listing_id: string | null
          contato_apagado_em: string | null
          conversation_id: string | null
          email: string | null
          etapa_nome: string | null
          etapa_slug: string | null
          ficha_nome: string | null
          grupo: string | null
          id: string | null
          lead_certo: boolean | null
          link_historico: string | null
          mcmv: boolean | null
          mensagem: string | null
          motivo_descarte: string | null
          motivo_perda: string | null
          negocio_status: string | null
          nome_no_portal: string | null
          organization_id: string | null
          origem: string | null
          origem_no_portal: string | null
          origin_lead_id: string | null
          origin_listing_id: string | null
          phone_e164: string | null
          phone_is_masked: boolean | null
          portal: string | null
          primeira_mensagem: string | null
          primeira_mensagem_tipo: string | null
          recebido_em: string | null
          recebido_no_portal_em: string | null
          respondido_em: string | null
          respondido_por_nome: string | null
          responsavel_id: string | null
          responsavel_nome: string | null
          sem_retorno_motivo: string | null
          situacao: string | null
          situacao_em: string | null
          situacao_por: string | null
          situacao_registrada: string | null
          suprimido: boolean | null
          telefone_no_portal: string | null
          temperatura: string | null
          tipos: string[] | null
          transacao: string | null
        }
        Relationships: [
          {
            foreignKeyName: "portal_leads_anuncio_id_fkey"
            columns: ["anuncio_id"]
            isOneToOne: false
            referencedRelation: "anuncios"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "portal_leads_anuncio_id_fkey"
            columns: ["anuncio_id"]
            isOneToOne: false
            referencedRelation: "anuncios_na_lista"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "portal_leads_anuncio_no_canal_pro_id_fkey"
            columns: ["anuncio_no_canal_pro_id"]
            isOneToOne: false
            referencedRelation: "anuncios_no_canal_pro"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "portal_leads_responsavel_id_fkey"
            columns: ["responsavel_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "portal_leads_responsavel_id_fkey"
            columns: ["responsavel_id"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "portal_leads_situacao_por_fkey"
            columns: ["situacao_por"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "portal_leads_situacao_por_fkey"
            columns: ["situacao_por"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
        ]
      }
      team_directory: {
        Row: {
          city_id: number | null
          full_name: string | null
          id: string | null
          is_active: boolean | null
          role: Database["app"]["Enums"]["user_role"] | null
          team_id: number | null
        }
        Insert: {
          city_id?: number | null
          full_name?: string | null
          id?: string | null
          is_active?: boolean | null
          role?: Database["app"]["Enums"]["user_role"] | null
          team_id?: number | null
        }
        Update: {
          city_id?: number | null
          full_name?: string | null
          id?: string | null
          is_active?: boolean | null
          role?: Database["app"]["Enums"]["user_role"] | null
          team_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "profiles_city_id_fkey"
            columns: ["city_id"]
            isOneToOne: false
            referencedRelation: "cities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      v_call_script_steps: {
        Row: {
          attempt_id: string | null
          batch_id: string | null
          iniciada_em: string | null
          no_id: string | null
          organization_id: string | null
          outcome_id: number | null
          passo: number | null
          resultado: Database["app"]["Enums"]["call_result"] | null
          script_id: string | null
          script_version: number | null
          ultimo_no: boolean | null
          user_id: string | null
          variante: string | null
        }
        Relationships: [
          {
            foreignKeyName: "call_attempts_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "call_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "call_attempts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "call_attempts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "call_attempts_outcome_id_fkey"
            columns: ["outcome_id"]
            isOneToOne: false
            referencedRelation: "interaction_outcomes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "call_attempts_script_id_fkey"
            columns: ["script_id"]
            isOneToOne: false
            referencedRelation: "call_scripts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "call_attempts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "call_attempts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
        ]
      }
      v_contact_cooldown: {
        Row: {
          blocked_forever: boolean | null
          cooldown_until: string | null
          organization_id: string | null
        }
        Relationships: []
      }
      wa_confirmacoes_devidas: {
        Row: {
          assignee_id: string | null
          contact_id: string | null
          conversation_id: string | null
          esgotou_tentativas: boolean | null
          motivo: string | null
          organization_id: string | null
          pediu_em: string | null
          pode_sair_agora: boolean | null
          proxima_tentativa_em: string | null
          tentativas_falhas: number | null
          ultima_falha_em: string | null
          ultimo_erro: string | null
        }
        Relationships: [
          {
            foreignKeyName: "conversations_assignee_id_fkey"
            columns: ["assignee_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_assignee_id_fkey"
            columns: ["assignee_id"]
            isOneToOne: false
            referencedRelation: "team_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations_view"
            referencedColumns: ["id"]
          },
        ]
      }
      wa_servico_do_mes: {
        Row: {
          conversas: number | null
          mensagens_de_servico: number | null
          mes: string | null
          numero: string | null
          primeira: string | null
          ultima: string | null
        }
        Relationships: []
      }
    }
    Functions: {
      abrir_reivindicacao: {
        Args: { p_ip?: string; p_token: string; p_user_agent?: string }
        Returns: Json
      }
      aceitar_reivindicacao: {
        Args: {
          p_auth_method?: string
          p_ip: string
          p_marketing_optin?: boolean
          p_photo_import?: boolean
          p_terms_hash: string
          p_terms_version: string
          p_token: string
          p_user_agent: string
          p_who_accepted: string
        }
        Returns: Json
      }
      agenda_avisos_vistos: { Args: { p_ids?: string[] }; Returns: number }
      agenda_espelho_apagado: { Args: { p_item: string }; Returns: undefined }
      agenda_espelho_estado: { Args: never; Returns: Json }
      agenda_espelho_falhou: {
        Args: { p_erro: string; p_fim: string; p_inicio: string; p_item: string }
        Returns: undefined
      }
      agenda_espelho_gravado: {
        Args: { p_fim: string; p_inicio: string; p_item: string }
        Returns: undefined
      }
      agenda_enviar_link: {
        Args: {
          p_anuncio_id?: string
          p_conversation_id: string
          p_texto?: string
          p_tipo: string
        }
        Returns: Json
      }
      agenda_espelho_pendencias: { Args: { p_limite?: number }; Returns: Json }
      agenda_link_previa: {
        Args: {
          p_anuncio_id?: string
          p_conversation_id: string
          p_texto?: string
          p_tipo: string
        }
        Returns: Json
      }
      alvo_suprimido: {
        Args: { p_contact_id?: string; p_organization_id: string }
        Returns: boolean
      }
      anuncio_destaque: { Args: { p_destaque: string; p_id: string }; Returns: Json }
      anuncio_excluir: { Args: { p_id: string; p_motivo: string }; Returns: Json }
      anuncio_foto_adicionar: { Args: { p_anuncio: string; p_caminho: string }; Returns: Json }
      anuncio_foto_remover: { Args: { p_foto: string }; Returns: Json }
      anuncio_fotos_ordenar: { Args: { p_anuncio: string; p_ordem: string[] }; Returns: Json }
      anuncio_importar: { Args: { p_dados: Json }; Returns: Json }
      anuncio_proximos_codigos: { Args: never; Returns: Json }
      anuncio_publicar: { Args: { p_id: string }; Returns: Json }
      anuncio_restaurar: { Args: { p_id: string }; Returns: Json }
      anuncio_salvar: { Args: { p_dados: Json; p_id?: string }; Returns: Json }
      anuncio_tirar_do_ar: { Args: { p_id: string }; Returns: Json }
      anuncio_vendido: {
        Args: { p_id: string; p_tirar_do_ar?: boolean; p_vendido: boolean }
        Returns: Json
      }
      anuncios_caminho_do_lead: { Args: never; Returns: Json }
      api_atender: {
        Args: {
          p_caminho: string
          p_consulta?: Json
          p_corpo?: Json
          p_idempotencia?: string
          p_metodo: string
          p_resumo: string
        }
        Returns: Json
      }
      api_chave_criar: {
        Args: { p_em_nome_de?: string; p_escopos: string[]; p_nome: string }
        Returns: Json
      }
      api_chave_revogar: { Args: { p_id: string }; Returns: Json }
      api_integracoes: { Args: never; Returns: Json }
      api_webhook_ativar: { Args: { p_ativo: boolean; p_id: string }; Returns: Json }
      api_webhook_criar: {
        Args: { p_descricao?: string; p_eventos: string[]; p_url: string }
        Returns: Json
      }
      api_webhook_entregas: { Args: { p_id: string; p_limite?: number }; Returns: Json }
      api_webhook_excluir: { Args: { p_id: string }; Returns: Json }
      api_webhook_testar: { Args: { p_id: string }; Returns: Json }
      aprovar_rascunho: {
        Args: { p_draft_id: string; p_texto_final?: string }
        Returns: Json
      }
      assumir_conversa: { Args: { p_conversation_id: string }; Returns: Json }
      atendimento_configurar: { Args: { p: Json }; Returns: Json }
      atitude_marcar: {
        Args: { p_conversation_id: string; p_etiqueta: string }
        Returns: Json
      }
      aviso_ligacao_cancelar: { Args: { p_attempt_id: string }; Returns: Json }
      aviso_ligacao_situacao: { Args: { p_attempt_id: string }; Returns: Json }
      avisos_quem_recebe: {
        Args: never
        Returns: {
          celular_aparelhos: number
          celular_mensagem_ligada: boolean
          celular_push_ligado: boolean
          celular_visto_em: string
          computador_ligados: number
          computador_visto_em: string
          navegadores: Json
          nome: string
          papel: string
          pessoa_id: string
          situacao: string
        }[]
      }
      avisos_registrar_navegador: {
        Args: {
          p_aparelho: string
          p_permissao: string
          p_rotulo: string
          p_silenciado: boolean
          p_som: boolean
        }
        Returns: undefined
      }
      cadencia_do_parceiro: {
        Args: { p_organization_id: string }
        Returns: Json
      }
      cadencias_do_negocio: { Args: { p_deal_id: string }; Returns: Json }
      cadencias_visao: { Args: never; Returns: Json }
      calendly_agenda_do_link: { Args: never; Returns: Json }
      calendly_cancelamento_falhou: {
        Args: { p_definitivo?: boolean; p_erro: string; p_id: string }
        Returns: boolean
      }
      calendly_cancelamento_feito: { Args: { p_id: string }; Returns: boolean }
      calendly_cancelamento_resolvido: { Args: { p_id: string }; Returns: boolean }
      calendly_cancelamentos_pendentes: { Args: { p_limite?: number }; Returns: Json }
      calendly_cancelamentos_que_falharam: {
        Args: never
        Returns: {
          cliente: string
          dono_id: string
          dono_nome: string
          erro: string
          id: string
          inicio: string
          motivo_recusa: string
          natureza: string
          organization_id: string
          situacao: string
        }[]
      }
      calendly_link_configurar: { Args: { p_link: string }; Returns: Json }
      calendly_quem_atende: { Args: never; Returns: Json }
      calendly_quem_atende_gravar: { Args: { p_pessoa?: string }; Returns: Json }
      calendly_receber: { Args: { p_evento: Json }; Returns: Json }
      canal_pro_ajustar: {
        Args: { p_email: string; p_nome: string; p_site: string; p_telefone: string }
        Returns: Json
      }
      canal_pro_ajustar_plano: {
        Args: { p_anuncios: number; p_destaques: number }
        Returns: Json
      }
      canal_pro_feed: { Args: { p_chave: string; p_quem?: string }; Returns: Json }
      canal_pro_importar: { Args: { p_anuncios: Json }; Returns: Json }
      canal_pro_marcar_excluido: { Args: { p_excluido?: boolean; p_id: string }; Returns: Json }
      canal_pro_parece_com: {
        Args: { m: Database["public"]["Tables"]["anuncios_no_canal_pro"]["Row"] }
        Returns: string
      }
      canal_pro_situacao: { Args: never; Returns: Json }
      canal_pro_trazer: { Args: { p_id: string }; Returns: Json }
      canal_pro_trocar_chave: { Args: never; Returns: Json }
      canal_entrada_da_ia: { Args: { p_chegada_id: string }; Returns: Json }
      canal_gravar_da_ia: {
        Args: {
          p_ai_run_id?: number | null
          p_chegada_id: string
          p_lida_ate: string
          p_resultado: Json
        }
        Returns: Json
      }
      chegada_marcar: {
        Args: { p_canal: string | null; p_chegada_id: string; p_subcanal?: string | null }
        Returns: Json
      }
      consultoria_marcar: {
        Args: { p_organization_ids: string[]; p_sim: boolean }
        Returns: Json
      }
      conversa_arquivar: {
        Args: { p_arquivar?: boolean; p_conversation_id: string }
        Returns: Json
      }
      conversa_bloquear: {
        Args: { p_bloquear?: boolean; p_conversation_id: string }
        Returns: Json
      }
      conversa_digitando: { Args: { p_conversation_id: string }; Returns: Json }
      conversa_fixar: {
        Args: { p_conversation_id: string; p_fixar?: boolean }
        Returns: Json
      }
      conversa_marcar_lida: {
        Args: { p_conversation_id: string }
        Returns: Json
      }
      conversa_marcar_nao_lida: {
        Args: { p_conversation_id: string }
        Returns: Json
      }
      conversa_silenciar: {
        Args: { p_ate?: string; p_conversation_id: string }
        Returns: Json
      }
      conversas_buscar: {
        Args: { p_limite?: number; p_texto: string }
        Returns: {
          conversation_id: string
          created_at: string
          direction: Database["app"]["Enums"]["msg_direction"]
          message_id: string
          trecho: string
        }[]
      }
      criar_ficha_da_conversa: {
        Args: {
          p_category_id: number
          p_conversation_id: string
          p_kind?: Database["app"]["Enums"]["org_kind"]
          p_nome: string
        }
        Returns: Json
      }
      criar_pre_cadastro: {
        Args: {
          p_organization_id: string
          p_photos_found?: number
          p_prefilled?: Json
          p_source_label?: string
          p_source_url?: string
        }
        Returns: Json
      }
      criar_pre_cadastro_da_ficha: {
        Args: { p_organization_id: string }
        Returns: Json
      }
      custom_access_token_hook: { Args: { event: Json }; Returns: Json }
      deal_stage_timeline: {
        Args: { p_deal_id: string }
        Returns: {
          changed_at: string
          changed_by: string
          changed_by_name: string
          from_stage_id: number
          from_stage_name: string
          id: number
          reason: string
          to_stage_id: number
          to_stage_name: string
        }[]
      }
      definir_setores_da_pessoa: {
        Args: { p_profile_id: string; p_setores: number[] }
        Returns: Json
      }
      descartar_rascunho: {
        Args: { p_draft_id: string; p_motivo: string }
        Returns: Json
      }
      devolver_item_do_lote: {
        Args: {
          p_item_id: string
          p_motivo?: string
          p_pediu_para_nao_ligar?: boolean
        }
        Returns: Json
      }
      dlq_drenar: { Args: { p_qty?: number }; Returns: Json }
      email_entra_no_crm: { Args: { p_email: string }; Returns: boolean }
      empresa_do_banco: { Args: never; Returns: string }
      encerrar_cadencia: {
        Args: { p_enrollment_id: string; p_motivo: string }
        Returns: Json
      }
      envio_clique: { Args: { p_codigo: string }; Returns: string }
      envio_em_massa_criar: { Args: { p_config: Json }; Returns: Json }
      envio_em_massa_detalhe: { Args: { p_id: string }; Returns: Json }
      envio_em_massa_mudar: {
        Args: { p_acao: string; p_id: string }
        Returns: Json
      }
      envio_em_massa_previa: {
        Args: { p_config: Json; p_organizacoes: string[] }
        Returns: Json
      }
      envio_em_massa_publico: { Args: { p_filtro: Json }; Returns: Json[] }
      envio_em_massa_teto: { Args: never; Returns: Json }
      envios_em_massa_lista: { Args: never; Returns: Json[] }
      espera_resolver: { Args: { p_conversa: string; p_desfazer?: boolean }; Returns: Json }
      esperas_para_avisar: {
        Args: never
        Returns: {
          conversa_id: string
          degrau: string
          desde: string
          minutos: number
          nome: string
          organizacao_id: string
          responsavel: string
        }[]
      }
      esteira_abrir_lote: {
        Args: {
          p_kind: string
          p_label: string
          p_license_path?: string
          p_params?: Json
          p_source_id: number
        }
        Returns: Json
      }
      esteira_bater_ponto: {
        Args: {
          p_details?: Json
          p_failed?: number
          p_host?: string
          p_instance?: string
          p_processed?: number
          p_queue?: string
          p_status?: string
          p_version?: string
          p_worker: string
        }
        Returns: Json
      }
      esteira_desfazer_lote: { Args: { p_batch_id: string }; Returns: Json }
      esteira_estado_lote: {
        Args: {
          p_batch_id: string
          p_error?: string
          p_stats?: Json
          p_status: string
        }
        Returns: Json
      }
      esteira_fila_concluir: {
        Args: { p_key: string; p_msg_id: number; p_queue: string }
        Returns: boolean
      }
      esteira_fila_enfileirar: {
        Args: {
          p_batch_id?: string
          p_delay?: number
          p_key: string
          p_payload: Json
          p_queue: string
        }
        Returns: Json
      }
      esteira_fila_falhar: {
        Args: {
          p_erro: string
          p_key: string
          p_msg_id: number
          p_queue: string
        }
        Returns: Json
      }
      esteira_fila_ler: {
        Args: { p_qty?: number; p_queue: string }
        Returns: Json
      }
      esteira_gravar_captura: {
        Args: {
          p_batch_id: string
          p_collector?: string
          p_external_id?: string
          p_http_status?: number
          p_payload: Json
          p_source_id: number
          p_source_url?: string
        }
        Returns: Json
      }
      esteira_processar_captura: {
        Args: { p_raw_capture_id: string }
        Returns: Json
      }
      esteira_saude: { Args: never; Returns: Json }
      exportar_lgpd: {
        Args: { p_motivo?: string; p_organization_id: string }
        Returns: Json
      }
      exportar_lgpd_por_token: { Args: { p_token: string }; Returns: Json }
      ficha_para_busca_de_telefone: {
        Args: { p_organization_id: string }
        Returns: Json
      }
      geo_gravar: {
        Args: {
          p_addresstype?: string
          p_bbox?: number[]
          p_city_id: number
          p_consulta: string
          p_display_name?: string
          p_encontrado: boolean
          p_escopo: string
          p_lat?: number
          p_licenca?: string
          p_lng?: number
          p_neighborhood: string
          p_osm_class?: string
          p_osm_id?: number
          p_osm_type?: string
        }
        Returns: Json
      }
      geo_pendentes: { Args: { p_limite?: number }; Returns: Json }
      gerar_link_de_reivindicacao: {
        Args: { p_organization_id: string }
        Returns: Json
      }
      goal_progress: {
        Args: {
          p_period?: Database["app"]["Enums"]["goal_period"]
          p_ref?: string
          p_user_id?: string
        }
        Returns: {
          dias_uteis_decorridos: number
          dias_uteis_total: number
          fonte: string
          mensuravel: boolean
          meta: number
          metrica: string
          metrica_rotulo: string
          percentual: number
          periodo: Database["app"]["Enums"]["goal_period"]
          periodo_fim: string
          periodo_inicio: string
          pessoa_id: string
          pessoa_nome: string
          realizado: number
          ritmo_necessario: number
        }[]
      }
      grupo_apagar: { Args: { p_grupo_id: string }; Returns: Json }
      grupo_apagar_mensagem: { Args: { p_mensagem_id: string }; Returns: Json }
      grupo_atualizar: {
        Args: {
          p_assunto?: string
          p_descricao?: string
          p_foto_path?: string
          p_grupo_id: string
        }
        Returns: Json
      }
      grupo_convidar: {
        Args: { p_conversation_id: string; p_grupo_id: string }
        Returns: Json
      }
      grupo_criar: {
        Args: {
          p_aprovacao?: string
          p_assunto: string
          p_descricao?: string
          p_organization_id?: string
        }
        Returns: Json
      }
      grupo_decidir: {
        Args: { p_aprovar: boolean; p_grupo_id: string; p_pedidos: string[] }
        Returns: Json
      }
      grupo_enviar: {
        Args: {
          p_grupo_id: string
          p_media_mime?: string
          p_media_nome?: string
          p_media_path?: string
          p_responde_a?: string
          p_texto?: string
          p_tipo?: string
        }
        Returns: Json
      }
      grupo_fixar_mensagem: {
        Args: { p_dias?: number; p_mensagem_id: string }
        Returns: Json
      }
      grupo_marcar_lido: { Args: { p_grupo_id: string }; Returns: Json }
      grupo_novo_link: { Args: { p_grupo_id: string }; Returns: Json }
      grupo_remover: {
        Args: { p_grupo_id: string; p_wa_ids: string[] }
        Returns: Json
      }
      grupo_sincronizar: { Args: { p_grupo_id: string }; Returns: Json }
      grupozap_lead_receber: { Args: { p_chave: string; p_lead: Json }; Returns: Json }
      ia_adiar_trabalho: {
        Args: {
          p_chave: string
          p_motivo?: string
          p_payload: Json
          p_purpose: string
        }
        Returns: Json
      }
      ia_alvo_suprimido: {
        Args: { p_payload: Json; p_purpose: string }
        Returns: Json
      }
      ia_atendente_enviar_link: {
        Args: {
          p_ai_run_id?: number
          p_conversation_id: string
          p_em_resposta_a: string
          p_imovel_codigo: string
          p_prompt_version?: string
          p_texto: string
          p_tipo: string
        }
        Returns: Json
      }
      ia_atendente_ofertas_por_email: {
        Args: {
          p_aceita: boolean
          p_conversation_id: string
          p_message_id: string
        }
        Returns: Json
      }
      ia_entrada_da_ficha: {
        Args: { p_conversation_id: string }
        Returns: Json
      }
      ia_fila_enfileirar: {
        Args: { p_key: string; p_payload: Json; p_purpose: string }
        Returns: Json
      }
      ia_gravar_ficha: {
        Args: {
          p_ai_run_id?: number
          p_ate_message_id?: string
          p_conversation_id: string
          p_prompt_version?: string
          p_saida: Json
        }
        Returns: Json
      }
      ia_gravar_pulso: {
        Args: {
          p_ai_run_id?: number
          p_dia: string
          p_escopo: string
          p_metricas: Json
          p_prompt_version?: string
          p_saida: Json
          p_user: string
        }
        Returns: string
      }
      ia_gravar_triagem: {
        Args: { p_ai_run_id?: number; p_vereditos: Json }
        Returns: Json
      }
      ia_orcamento_status: { Args: never; Returns: Json }
      ia_pode_gastar: { Args: { p_purpose: string }; Returns: Json }
      ia_pulso_entrada: {
        Args: { p_dia?: string; p_escopo?: string; p_user?: string }
        Returns: Json
      }
      ia_triagem_entrada: { Args: { p_limite?: number }; Returns: Json }
      importacao_encerrar_lote: {
        Args: { p_batch_id: string; p_erro?: string }
        Returns: Json
      }
      importacao_gravar: {
        Args: { p_batch_id: string; p_linhas: Json }
        Returns: Json
      }
      importacao_lotes: { Args: { p_limit?: number }; Returns: Json }
      importacao_mapear_categorias: {
        Args: { p_pares: Json; p_source_id: number }
        Returns: Json
      }
      importacao_previa: { Args: { p_linhas: Json }; Returns: Json }
      iniciar_chamada: { Args: { p_item_id: string }; Returns: Json }
      integracao_segredo: { Args: { p_nome: string }; Returns: string }
      komune_fila_status: { Args: never; Returns: Json }
      komune_push_erro: {
        Args: {
          p_erro: string
          p_http_status?: number
          p_msg_id: number
          p_outbox_id: string
        }
        Returns: Json
      }
      komune_push_lote: { Args: { p_qty?: number }; Returns: Json }
      komune_push_ok: {
        Args: {
          p_http_status: number
          p_komune_supplier_id?: string
          p_msg_id: number
          p_outbox_id: string
        }
        Returns: Json
      }
      komune_webhook_aplicar: {
        Args: { p_delivery_id: string; p_payload: Json }
        Returns: Json
      }
      lembrete_de_visita_configurar: { Args: { p: Json }; Returns: Json }
      lembrete_de_visita_modelo_para_a_meta: { Args: never; Returns: Json }
      lembrete_de_visita_painel: { Args: never; Returns: Json }
      ligacao_corrigir: {
        Args: {
          p_attempt_id: string
          p_client_key: string
          p_lost_reason_id?: number
          p_motivo?: string
          p_observacao?: string
          p_outcome_id?: number
          p_resultado: Database["app"]["Enums"]["call_result"]
        }
        Returns: Json
      }
      ligacoes_do_dia: {
        Args: { p_dia?: string; p_pessoa?: string }
        Returns: Json
      }
      ligar_cadencia: {
        Args: { p_ativa: boolean; p_slug: string }
        Returns: Json
      }
      lote_atribuir: {
        Args: { p_batch_id: string; p_para: string }
        Returns: Json
      }
      lote_contatos: { Args: { p_batch_id: string }; Returns: Json }
      lote_excluir: {
        Args: { p_batch_id: string; p_motivo: string }
        Returns: Json
      }
      lote_tirar_contato: {
        Args: { p_item_id: string; p_motivo?: string }
        Returns: Json
      }
      marcar_nao_ligar_mais: {
        Args: {
          p_contact_id?: string
          p_evidencia?: string
          p_item_id?: string
          p_organization_id?: string
        }
        Returns: Json
      }
      matricular_em_cadencia: {
        Args: {
          p_assignee_id?: string
          p_cadence_slug: string
          p_deal_id?: string
          p_gancho?: string
          p_organization_id: string
        }
        Returns: Json
      }
      mcp_conexao_autorizar: {
        Args: { p_cliente: string; p_cliente_nome: string; p_escopos: string[] }
        Returns: Json
      }
      mcp_conexao_opcoes: { Args: never; Returns: Json }
      mensagem_apagar: { Args: { p_message_id: string }; Returns: Json }
      mensagem_corrigir: {
        Args: { p_message_id: string; p_texto: string }
        Returns: Json
      }
      mensagem_encaminhar: {
        Args: { p_conversas: string[]; p_message_id: string }
        Returns: Json
      }
      mensagem_favoritar: {
        Args: { p_favorita?: boolean; p_message_id: string }
        Returns: Json
      }
      mensagem_reagir: {
        Args: { p_emoji?: string; p_message_id: string }
        Returns: Json
      }
      mensagem_restaurar: { Args: { p_message_id: string }; Returns: Json }
      mensagens_automaticas: {
        Args: { p_ate?: string; p_desde?: string; p_limite?: number }
        Returns: {
          atendente: string
          autor: string
          conversation_id: string
          corpo: string
          entrega: string
          erro: string
          gente_falou_em: string
          message_id: string
          modelo: string
          organizacao: string
          organization_id: string
          quando: string
          respondeu_em: string
          rotulo: string
        }[]
      }
      mercado_anuncios_registrar: {
        Args: { p_anuncios: Json; p_coleta: number }
        Returns: Json
      }
      mercado_argumento_decidir: {
        Args: {
          p_confirmo_conferido?: boolean
          p_decisao: string
          p_id: string
          p_motivo?: string
        }
        Returns: Json
      }
      mercado_argumentos_aprovar_imovel: {
        Args: {
          p_confirmo_conferido?: boolean
          p_ids?: string[]
          p_imovel: string
        }
        Returns: Json
      }
      mercado_argumentos_propor: {
        Args: {
          p_argumentos: Json
          p_imovel: string
          p_motor_versao: string
          p_nao_use?: string[]
        }
        Returns: Json
      }
      mercado_celula_liberar: {
        Args: {
          p_causa: string
          p_modo: string
          p_regiao: string
          p_sub: string
        }
        Returns: Json
      }
      mercado_coleta_abrir: {
        Args: {
          p_coletor_versao?: string
          p_detalhes?: Json
          p_fonte: string
          p_origem?: string
          p_regiao?: string
        }
        Returns: Json
      }
      mercado_coleta_fechar: {
        Args: {
          p_completa?: boolean
          p_custo?: number
          p_detalhes?: Json
          p_erro?: string
          p_hash_bruto?: string
          p_id: number
        }
        Returns: Json
      }
      mercado_coleta_ligar: {
        Args: { p_ligar: boolean; p_motivo: string }
        Returns: Json
      }
      mercado_conferencia_causa: {
        Args: { p_causa: string; p_item: number }
        Returns: Json
      }
      mercado_conferir: {
        Args: {
          p_item: number
          p_observacao?: string
          p_resposta: string
          p_valor?: Json
        }
        Returns: Json
      }
      mercado_fonte_liberar: {
        Args: { p_fonte: string; p_liberar: boolean; p_motivo: string }
        Returns: Json
      }
      mercado_ia_clientes_ligar: {
        Args: { p_ligar: boolean; p_motivo: string }
        Returns: Json
      }
      mercado_liquidez: {
        Args: {
          p_dias?: number
          p_modo?: string
          p_regiao: string
          p_sub: string
        }
        Returns: Json
      }
      mercado_m2: {
        Args: {
          p_area_max?: number
          p_area_min?: number
          p_modo?: string
          p_regiao: string
          p_sub: string
          p_vizinhos?: boolean
        }
        Returns: Json
      }
      mercado_par_decidir: {
        Args: {
          p_anuncio: string
          p_codigo: string
          p_decisao: string
          p_obs?: string
        }
        Returns: Json
      }
      mercado_saude_fontes: { Args: { p_semana?: string }; Returns: Json[] }
      mercado_vantagens_para_ia: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      meu_dia: {
        Args: { p_limite?: number; p_user_id?: string }
        Returns: {
          activity_id: string
          atendente: string
          atraso_horas: number
          bairro: string
          categoria: string
          deal_id: string
          etapa: string
          funil: string
          motivo: string
          organizacao: string
          organization_id: string
          prioridade: number
          quando: string
          task_id: string
          temperatura: Database["app"]["Enums"]["temperature"]
          tipo: string
          titulo: string
        }[]
      }
      meu_dia_primeira_resposta: {
        Args: { p_dia?: string; p_pessoa?: string }
        Returns: Json
      }
      meu_papel: { Args: never; Returns: Json }
      minhas_outras_empresas: { Args: never; Returns: string[] }
      modelo_whatsapp_criar: { Args: { p: Json }; Returns: Json }
      montar_lote: {
        Args: {
          p_categoria_ids?: number[]
          p_horas_entre_tentativas?: number
          p_inicia_em?: string
          p_max_tentativas?: number
          p_meta_ligacoes?: number
          p_nome: string
          p_ordem?: Database["app"]["Enums"]["call_order"]
          p_pipeline_id: number
          p_roteiro_id: string
          p_tamanho?: number
          p_temperatura_origem: Database["app"]["Enums"]["temperature"]
          p_termina_em?: string
        }
        Returns: Json
      }
      montar_lote_avulso: { Args: { p_organization_id: string }; Returns: Json }
      move_deal: {
        Args: {
          p_deal_id: string
          p_expected_stage_id?: number
          p_fields?: Json
          p_next_action?: Json
          p_reason?: string
          p_to_stage_id: number
        }
        Returns: Json
      }
      negocios_para_cadencia: {
        Args: { p_cadence_slug: string; p_limit?: number; p_q?: string }
        Returns: Json
      }
      objecao_marcar: {
        Args: {
          p_aberta?: boolean
          p_conversation_id: string
          p_objecao_id: number
        }
        Returns: Json
      }
      origem_dos_dados: { Args: { p_organization_id: string }; Returns: Json }
      parceiro_excluir: {
        Args: { p_motivo: string; p_organization_id: string }
        Returns: Json
      }
      parceiro_mudar: {
        Args: {
          p_anuncio_id?: string
          p_organization_id: string
          p_parceiro: boolean
          p_tipo?: string
        }
        Returns: Json
      }
      parceiro_restaurar: { Args: { p_organization_id: string }; Returns: Json }
      parceiros_excluidos: {
        Args: { p_limite?: number; p_q?: string }
        Returns: {
          bairro: string
          categoria: string
          cidade: string
          excluido_em: string
          excluido_por: string
          id: string
          motivo: string
          nome: string
          tipo: Database["app"]["Enums"]["org_kind"]
        }[]
      }
      parceiros_marcar: {
        Args: { p_organization_ids: string[]; p_tipo: string }
        Returns: Json
      }
      pipeline_board: {
        Args: {
          p_canal?: Database["app"]["Enums"]["channel"]
          p_limit_per_stage?: number
          p_offset?: number
          p_only_mine?: boolean
          p_owner_id?: string
          p_pipeline_id: number
          p_q?: string
          p_stage_id?: number
        }
        Returns: Json
      }
      portal_lead_assumir: { Args: { p_id: string }; Returns: Json }
      portal_lead_chamar: {
        Args: { p_id: string; p_imovel_visto: string; p_nome: string }
        Returns: Json
      }
      portal_lead_chamar_previa: { Args: { p_id: string }; Returns: Json }
      portal_lead_mudar: {
        Args: { p_id: string; p_motivo?: string; p_situacao: string }
        Returns: Json
      }
      portal_lead_revelar_telefone: { Args: { p_id: string }; Returns: string }
      pre_cadastro_do_parceiro: {
        Args: { p_organization_id: string }
        Returns: Json
      }
      proximo_da_fila: { Args: { p_lote_id: string }; Returns: Json }
      quick_create_organization: {
        Args: {
          p_category_id: number
          p_kind?: Database["app"]["Enums"]["org_kind"]
          p_name: string
          p_phone: string
          p_source_id: number
        }
        Returns: Json
      }
      radar_criar_candidato: {
        Args: {
          p_category_id?: number
          p_city_id?: number
          p_cnpj?: string
          p_instagram?: string
          p_name: string
          p_neighborhood?: string
          p_notes?: string
          p_phone?: string
          p_source_id: number
          p_source_url?: string
          p_website?: string
        }
        Returns: Json
      }
      radar_fila: {
        Args: {
          p_category_id?: number
          p_limit?: number
          p_offset?: number
          p_q?: string
          p_so_marcados?: boolean
          p_source_id?: number
          p_status?: string
        }
        Returns: {
          bairro: string
          categoria: string
          categoria_id: number
          categoria_na_fonte: string
          cidade: string
          cnpj: string
          coletado_em: string
          coletor: string
          criado_em: string
          duplicatas: Json
          email: string
          faixa: string
          fonte: string
          fonte_id: number
          fonte_tipo: Database["app"]["Enums"]["source_kind"]
          ia_categoria: string
          ia_categoria_id: number
          ia_porque: string
          ia_veredito: string
          id: string
          instagram: string
          motivo_da_revisao: string
          nao_contatar: boolean
          nome: string
          observacao: string
          organizacao_id: string
          pontuacao: number
          revisado_em: string
          revisado_por: string
          sinalizacoes: string[]
          site: string
          source_url: string
          status: Database["app"]["Enums"]["candidate_status"]
          telefone: string
          tem_telefone: boolean
          tipo: Database["app"]["Enums"]["org_kind"]
          total_count: number
        }[]
      }
      radar_irmas_pelo_rotulo: {
        Args: { p_candidate_id: string }
        Returns: Json
      }
      radar_repontuar: { Args: never; Returns: Json }
      radar_resumo: { Args: never; Returns: Json }
      radar_revisar_candidato: {
        Args: {
          p_acao: string
          p_aprender_agora?: boolean
          p_candidate_id: string
          p_category_id?: number
          p_organization_id?: string
          p_propor?: boolean
          p_reason?: string
        }
        Returns: Json
      }
      radar_revisar_candidato_com_mensagem: {
        Args: {
          p_acao: string
          p_aprender_agora?: boolean
          p_candidate_id: string
          p_category_id?: number
          p_organization_id?: string
          p_reason?: string
        }
        Returns: Json
      }
      radar_revisar_lote: {
        Args: { p_category_id?: number; p_ids: string[] }
        Returns: Json
      }
      radar_revisar_lote_com_mensagem: {
        Args: { p_category_id?: number; p_ids: string[] }
        Returns: Json
      }
      radar_triar_com_ia: { Args: never; Returns: Json }
      recusar_reivindicacao: {
        Args: { p_motivo?: string; p_token: string }
        Returns: Json
      }
      registrar_busca_de_telefone: {
        Args: {
          p_achou: boolean
          p_organization_id: string
          p_place_id: string
        }
        Returns: Json
      }
      registrar_contato: {
        Args: {
          p_authorization_evidence?: string
          p_body?: string
          p_client_key: string
          p_com_quem?: string
          p_deal_id?: string
          p_duration_min?: number
          p_expected_stage_id?: number
          p_lost_reason_id?: number
          p_meeting_at?: string
          p_meeting_format?: string
          p_next_action_at?: string
          p_next_action_kind?: Database["app"]["Enums"]["task_kind"]
          p_next_action_title?: string
          p_occurred_at?: string
          p_organization_id: string
          p_outcome_id: number
        }
        Returns: Json
      }
      relatorio_atendimento: {
        Args: { p_ate?: string; p_de?: string }
        Returns: Json
      }
      relatorio_funil: {
        Args: { p_ate?: string; p_de?: string; p_pipeline_id?: number }
        Returns: {
          alcancaram: number
          chegaram_ate: number
          conversao_acumulada: number
          conversao_etapa: number
          coorte: number
          entradas_no_periodo: number
          etapa_id: number
          etapa_nome: string
          etapa_slug: string
          funil_id: number
          funil_nome: string
          funil_slug: string
          is_dormente: boolean
          is_ganho: boolean
          is_perda: boolean
          mediana_dias_na_etapa: number
          na_linha_do_funil: boolean
          negocios_agora: number
          negocios_parados: number
          p75_dias_na_etapa: number
          posicao: number
          sla_horas: number
          temperatura: Database["app"]["Enums"]["temperature"]
        }[]
      }
      relatorio_por_bairro: {
        Args: { p_ate?: string; p_de?: string }
        Returns: {
          bairro: string
          cidade: string
          com_telefone: number
          negocios_abertos: number
          organizacoes: number
          portas_abertas_periodo: number
          portas_batidas_periodo: number
          publicados: number
          sem_contato: number
          taxa_abertura: number
        }[]
      }
      relatorio_por_canal: {
        Args: { p_ate?: string; p_de?: string }
        Returns: {
          atendidos: number
          canal: string
          chegadas: number
          com_foto_da_placa: number
          com_foto_do_banner: number
          corrigidos: number
          ganhos: number
          ja_na_base: number
          leads_novos: number
          por_gente: number
          por_ia: number
          por_regra: number
          sem_ficha: number
          subcanal: string
          visitas_marcadas: number
          visitas_realizadas: number
        }[]
      }
      relatorio_por_categoria: {
        Args: { p_ate?: string; p_de?: string }
        Returns: {
          categoria_id: number
          categoria_nome: string
          categoria_slug: string
          com_telefone: number
          etiqueta: string
          grupo: string
          negocios_abertos: number
          negocios_quentes: number
          organizacoes: number
          perdidos: number
          portas_abertas_periodo: number
          portas_batidas_periodo: number
          prioridade: number
          publicados: number
          sem_contato: number
          taxa_abertura: number
        }[]
      }
      relatorio_por_fonte: {
        Args: { p_ate?: string; p_de?: string }
        Returns: {
          alvos: number
          autorizaram: number
          com_contato_valido: number
          contatados: number
          fonte_id: number
          fonte_nome: string
          fonte_slug: string
          pct_autorizaram: number
          pct_com_contato: number
          pct_contatados: number
          pct_publicados: number
          pct_responderam: number
          publicados: number
          responderam: number
          tipo: Database["app"]["Enums"]["source_kind"]
        }[]
      }
      relatorio_por_horario: {
        Args: { p_ate?: string; p_de?: string }
        Returns: {
          faixa: string
          hora_inicio: number
          portas_abertas: number
          portas_batidas: number
          superficie: Database["app"]["Enums"]["interaction_surface"]
          taxa_abertura: number
          toques: number
        }[]
      }
      relatorio_por_responsavel: {
        Args: { p_ate?: string; p_de?: string }
        Returns: {
          alvos_novos: number
          cadastros_iniciados: number
          ligacoes: number
          mediana_atraso_horas: number
          mensagens: number
          negocios_abertos: number
          negocios_ganhos: number
          negocios_parados: number
          negocios_perdidos: number
          negocios_sem_proxima_acao: number
          papel: Database["app"]["Enums"]["user_role"]
          percentual_no_prazo: number
          pessoa_id: string
          pessoa_nome: string
          portas_abertas: number
          portas_batidas: number
          publicados: number
          reunioes_marcadas: number
          reunioes_realizadas: number
          tarefas_com_prazo: number
          tarefas_no_prazo: number
          tarefas_vencidas_abertas: number
          visitas: number
        }[]
      }
      relatorio_semanal: {
        Args: { p_semana_inicio?: string }
        Returns: {
          fatos: Json
          gerado_em: string
          gerado_por: string
          gerado_por_nome: string
          parcial: boolean
          rotulo: string
          semana_fim: string
          semana_inicio: string
          texto: string
        }[]
      }
      relatorio_semanal_gerar: {
        Args: { p_semana_inicio?: string }
        Returns: string
      }
      relatorios_semanais: {
        Args: { p_semanas?: number }
        Returns: {
          gerado: boolean
          gerado_em: string
          gerado_por: string
          parcial: boolean
          rotulo: string
          semana_fim: string
          semana_inicio: string
        }[]
      }
      resumo_do_dia: {
        Args: { p_momento?: string; p_user_id?: string }
        Returns: Json
      }
      reuniao_aviso_enviado: {
        Args: { p_reuniao_id: string }
        Returns: boolean
      }
      reuniao_avisos_proximos: { Args: { p_qty?: number }; Returns: Json }
      reuniao_cancelar: {
        Args: { p_id: string; p_motivo?: string }
        Returns: Json
      }
      reuniao_confirmar: { Args: { p_id: string }; Returns: Json }
      reuniao_desfecho: {
        Args: { p_estado: string; p_id: string }
        Returns: Json
      }
      reuniao_horarios: {
        Args: { p_conversation_id: string; p_limite?: number }
        Returns: Json
      }
      reuniao_livres: {
        Args: { p_dia: string; p_dono?: string }
        Returns: Json
      }
      reuniao_marcar: {
        Args: {
          p_conversation_id: string
          p_formato?: string
          p_inicio: string
          p_observacao?: string
        }
        Returns: Json
      }
      reuniao_marcar_na_agenda: {
        Args: {
          p_deal_id: string
          p_dono?: string
          p_formato?: string
          p_inicio: string
          p_local?: string
          p_observacao?: string
        }
        Returns: Json
      }
      reuniao_marcar_pelo_negocio: {
        Args: {
          p_deal_id: string
          p_formato?: string
          p_inicio: string
          p_local?: string
          p_observacao?: string
        }
        Returns: Json
      }
      reuniao_remarcar: {
        Args: { p_id: string; p_novo_inicio: string }
        Returns: Json
      }
      reveal_contact_phone: { Args: { p_contact_id: string }; Returns: string }
      reveal_phone: { Args: { p_organization_id: string }; Returns: string }
      rota_do_dia: {
        Args: { p_assignee?: string; p_dia?: string }
        Returns: Json
      }
      rota_falhar: {
        Args: { p_motivo: string; p_plano_id: string }
        Returns: boolean
      }
      rota_gravar_ordem: {
        Args: {
          p_paradas: Json
          p_plano_id: string
          p_total_meters: number
          p_total_seconds: number
        }
        Returns: Json
      }
      rota_montar: {
        Args: { p_assignee?: string; p_dia?: string; p_max_paradas?: number }
        Returns: Json
      }
      rota_proximas: { Args: { p_qty?: number }; Returns: Json }
      saudacao_desfazer: {
        Args: { p_organization_ids: string[] }
        Returns: Json
      }
      saudacao_enfileirar: {
        Args: { p_organization_ids: string[] }
        Returns: Json
      }
      search_organizations: {
        Args: {
          p_category_id?: number
          p_city_id?: number
          p_contato?: string
          p_kind?: Database["app"]["Enums"]["org_kind"]
          p_limit?: number
          p_offset?: number
          p_owner_id?: string
          p_perfil?: string
          p_stage_id?: number
          q?: string
        }
        Returns: {
          city: string
          contact_attempts: number
          days_since_contact: number
          id: string
          instagram_handle: string
          kind: Database["app"]["Enums"]["org_kind"]
          last_activity_at: string
          last_contact_at: string
          last_contact_by: string
          last_contact_channel: string
          last_outcome_counts_as: string
          last_outcome_name: string
          last_outcome_slug: string
          last_outcome_temperature: string
          name: string
          needs_attention: boolean
          neighborhood: string
          next_action_at: string
          owner: string
          phone: string
          primary_category: string
          stage: string
          temperature: Database["app"]["Enums"]["temperature"]
          total_count: number
        }[]
      }
      sistema_atual_endereco: { Args: Record<PropertyKey, never>; Returns: string }
      sistema_atual_endereco_salvar: { Args: { p_url: string }; Returns: Json }
      sistema_atual_leitura_registrar: { Args: { p_codigos: string[] }; Returns: Json }
      source_category_esquecer: {
        Args: { p_source_id: number; p_texto: string }
        Returns: Json
      }
      source_category_regras: {
        Args: { p_source_id?: number }
        Returns: {
          aprendido_em: string
          aprendido_por: string
          categoria: string
          category_id: number
          category_source: string
          fichas: number
          fonte: string
          origem: string
          quem: string
          source_id: number
          vezes: number
        }[]
      }
      tabular_chamada: {
        Args: {
          p_agendar_para?: string
          p_caminho_script?: string[]
          p_capturas?: Json
          p_chamada_id: string
          p_client_key: string
          p_com_quem?: string
          p_duracao_seg?: number
          p_item_id: string
          p_lost_reason_id?: number
          p_observacao?: string
          p_outcome_id?: number
          p_pediu_para_nao_ligar?: boolean
          p_resultado: Database["app"]["Enums"]["call_result"]
          p_reuniao_em?: string
          p_reuniao_formato?: string
        }
        Returns: Json
      }
      tarefa_excluir: {
        Args: { p_motivo?: string; p_task_id: string }
        Returns: Json
      }
      transferir_conversa: {
        Args: {
          p_conversation_id: string
          p_nota?: string
          p_para_pessoa?: string
          p_para_setor?: number
        }
        Returns: Json
      }
      vincular_conversa: {
        Args: { p_conversation_id: string; p_organization_id: string }
        Returns: Json
      }
      virar_tarefa: {
        Args: { p_message_id: string; p_quando?: string; p_titulo?: string }
        Returns: Json
      }
      visita_como_foi_ligar: { Args: { p_ligado: boolean }; Returns: Json }
      visita_como_foi_modelo_para_a_meta: { Args: never; Returns: Json }
      visita_como_foi_painel: { Args: never; Returns: Json }
      visita_definir_imovel: {
        Args: { p_anuncio_id?: string; p_endereco?: string; p_task_id: string }
        Returns: Json
      }
      visita_dia_cancelar: { Args: { p_id: string }; Returns: Json }
      visita_dia_chamar: {
        Args: { p_conversa: string; p_id: string }
        Returns: Json
      }
      visita_dia_marcar: {
        Args: { p_conversa: string; p_hora: string; p_id: string }
        Returns: Json
      }
      visita_dia_nao_pode: {
        Args: { p_conversa: string; p_desfazer?: boolean; p_id: string }
        Returns: Json
      }
      visita_dia_quem_chamar: { Args: { p_id: string }; Returns: Json }
      visita_dia_salvar: {
        Args: {
          p_anuncios: string[]
          p_dia: string
          p_horarios: string[]
          p_id?: string
          p_por_horario: number
          p_recado?: string
          p_responsavel: string
        }
        Returns: Json
      }
      visita_dias_lista: { Args: never; Returns: Json }
      visita_horarios_abertos: {
        Args: { p_anuncio?: string }
        Returns: Json
      }
      visita_marcar: {
        Args: {
          p_deal_id?: string
          p_dono?: string
          p_inicio: string
          p_organization_id: string
        }
        Returns: Json
      }
      visita_marcar_com_imovel: {
        Args: {
          p_anuncio_id?: string
          p_deal_id?: string
          p_dono?: string
          p_endereco?: string
          p_inicio: string
          p_organization_id: string
        }
        Returns: Json
      }
      visita_pedido_cliente_respondeu: {
        Args: { p_confirmou: boolean; p_id: string }
        Returns: Json
      }
      visita_pedido_decidir: {
        Args: {
          p_decisao: string
          p_id: string
          p_motivo?: string
          p_quando?: string
        }
        Returns: Json
      }
      visita_pedido_ignorar: { Args: { p_id: string }; Returns: Json }
      visita_pedidos_abertos: { Args: never; Returns: Json }
      visita_pedidos_aguardando: { Args: never; Returns: Json }
      voz_abrir_ligacao: {
        Args: { p_attempt_id?: string; p_organization_id?: string }
        Returns: Json
      }
      voz_configurar: { Args: { p: Json }; Returns: Json }
      voz_encerrar_ligacao: {
        Args: { p_call_id: string; p_codigo?: string; p_falha?: boolean }
        Returns: Json
      }
      voz_pode_ligar: { Args: never; Returns: Json }
      voz_registrar_evento: {
        Args: {
          p_call_id: string
          p_call_sid: string
          p_duracao_seg?: number
          p_em?: string
          p_error_code?: string
          p_estado: string
          p_parent_sid: string
        }
        Returns: Json
      }
      voz_twiml_autorizar: {
        Args: {
          p_call_id: string
          p_identidade: string
          p_origem?: string
          p_parent_sid: string
        }
        Returns: Json
      }
      voz_vincular_atividade: {
        Args: { p_activity_id: string; p_call_id: string }
        Returns: Json
      }
      wa_acao_concluir: {
        Args: { p_id: number; p_resultado?: Json }
        Returns: boolean
      }
      wa_acao_falhar: {
        Args: {
          p_codigo: string
          p_erro: string
          p_id: number
          p_retentar?: boolean
        }
        Returns: string
      }
      wa_acoes_proximas: { Args: { p_qty?: number }; Returns: Json }
      wa_bot_ligar: { Args: { p_ativo: boolean }; Returns: Json }
      wa_chamada_abrir: { Args: { p_conversation_id: string }; Returns: Json }
      wa_chamada_atender: { Args: { p_chamada_id: string }; Returns: Json }
      wa_chamada_autorizar: {
        Args: { p_acao: string; p_chamada_id: string }
        Returns: Json
      }
      wa_chamada_eventos: { Args: { p_eventos: Json }; Returns: Json }
      wa_chamada_marcar: {
        Args: { p_chamada_id: string; p_dados?: Json; p_evento: string }
        Returns: Json
      }
      wa_chamada_para_meta: { Args: { p_chamada_id: string }; Returns: Json }
      wa_chamada_soltar: { Args: { p_chamada_id: string }; Returns: Json }
      wa_ligacao_estado: { Args: { p_conversation_id: string }; Returns: Json }
      wa_ligacoes_perdidas: {
        Args: never
        Returns: {
          conversation_id: string
          quantas: number
          ultima_em: string
        }[]
      }
      wa_permissao_pedir: {
        Args: { p_conversation_id: string; p_texto: string }
        Returns: Json
      }
      wa_eco_registrar: {
        Args: {
          p_body?: string
          p_business_number: string
          p_media_id?: string
          p_media_mime?: string
          p_occurred_at?: string
          p_peer_phone: string
          p_type?: string
          p_wamid: string
        }
        Returns: Json
      }
      wa_entrada_evento: {
        Args: {
          p_alvo_wamid: string
          p_dados?: Json
          p_ocorrido_em?: string
          p_tipo: string
        }
        Returns: Json
      }
      wa_entrada_registrar: {
        Args: {
          p_body?: string
          p_business_number: string
          p_extra?: Json
          p_media_id?: string
          p_media_mime?: string
          p_occurred_at?: string
          p_peer_name?: string
          p_peer_phone: string
          p_peer_user_id?: string
          p_type?: string
          p_wamid: string
        }
        Returns: Json
      }
      wa_enviar_modelo: {
        Args: {
          p_organization_id: string
          p_parametros?: Json
          p_template_id: number
        }
        Returns: Json
      }
      wa_enviar_modelo_na_conversa: {
        Args: {
          p_conversation_id: string
          p_parametros?: Json
          p_template_id: number
        }
        Returns: Json
      }
      wa_freios_status: { Args: never; Returns: Json }
      wa_grupo_entrada_registrar: {
        Args: {
          p_body?: string
          p_business_number: string
          p_de: string
          p_de_nome: string
          p_extra?: Json
          p_group_id: string
          p_media_id?: string
          p_media_mime?: string
          p_occurred_at?: string
          p_type?: string
          p_wamid: string
        }
        Returns: Json
      }
      wa_grupo_evento_registrar: { Args: { p_item: Json }; Returns: Json }
      wa_grupo_midia_registrar: {
        Args: { p_media_path: string; p_message_id: string }
        Returns: boolean
      }
      wa_grupo_status_registrar: {
        Args: {
          p_codigo?: string
          p_detalhe?: string
          p_ocorrido_em?: string
          p_status: string
          p_wamid: string
        }
        Returns: Json
      }
      wa_midia_falhou: {
        Args: { p_message_id: string; p_motivo?: string }
        Returns: Json
      }
      wa_midia_registrar: {
        Args: { p_media_path: string; p_message_id: string }
        Returns: Json
      }
      wa_midias_sem_arquivo: {
        Args: { p_limite?: number }
        Returns: {
          conversation_id: string
          media_id: string
          message_id: string
          tipo: string
        }[]
      }
      wa_modelo_meta_registrar: {
        Args: {
          p_id_meta?: string
          p_motivo?: string
          p_nome_meta: string
          p_situacao_meta: string
          p_template_id: number
        }
        Returns: Json
      }
      wa_modelos_para_meta: { Args: never; Returns: Json }
      wa_numero_configurar: {
        Args: {
          p_nome_exibicao?: string
          p_numero: string
          p_phone_number_id: string
          p_qualidade?: string
          p_waba_id: string
        }
        Returns: Json
      }
      wa_optout_registrar: {
        Args: {
          p_confirmar?: boolean
          p_conversation_id: string
          p_evidencia?: string
        }
        Returns: Json
      }
      wa_perfil_ler: { Args: never; Returns: Json }
      wa_perfil_salvar: { Args: { p_dados: Json }; Returns: Json }
      wa_preparar_envio: { Args: { p_organization_id: string }; Returns: Json }
      wa_preparar_envio_na_conversa: {
        Args: { p_conversation_id: string }
        Returns: Json
      }
      wa_recibo_ouvido: {
        Args: { p_ocorrido_em?: string; p_wamid: string }
        Returns: Json
      }
      wa_saida_ainda_vale: { Args: { p_message_id: string }; Returns: boolean }
      wa_saida_enfileirar_pendentes: { Args: { p_qty?: number }; Returns: Json }
      wa_saida_falha: {
        Args: {
          p_codigo?: string
          p_erro: string
          p_message_id: string
          p_msg_id: number
        }
        Returns: Json
      }
      wa_saida_falha_definitiva: {
        Args: {
          p_codigo?: string
          p_erro: string
          p_message_id: string
          p_msg_id: number
        }
        Returns: Json
      }
      wa_saida_proximos: { Args: { p_qty?: number }; Returns: Json }
      wa_saida_sucesso: {
        Args: {
          p_categoria?: string
          p_custo?: number
          p_message_id: string
          p_msg_id: number
          p_wamid: string
        }
        Returns: boolean
      }
      wa_saude: { Args: never; Returns: Json }
      wa_saude_registrar: { Args: { p_item: Json }; Returns: number }
      wa_status_registrar: {
        Args: {
          p_codigo?: string
          p_detalhe?: string
          p_ocorrido_em?: string
          p_status: string
          p_user_id?: string
          p_wamid: string
        }
        Returns: Json
      }
      wa_webhook_receber: {
        Args: { p_delivery_id: string; p_itens?: Json; p_payload: Json }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  app: {
    Enums: {
      activity_type: [
        "call",
        "visit",
        "meeting",
        "message",
        "note",
        "email",
        "stage_change",
        "system",
      ],
      cadence_status: ["ativa", "pausada", "concluida", "encerrada"],
      call_batch_status: ["rascunho", "ativo", "pausado", "encerrado"],
      call_item_status: ["fila", "em_andamento", "concluido", "devolvido"],
      call_order: ["prioridade", "mais_parado", "aleatorio"],
      call_provider: ["manual", "twilio"],
      call_result: [
        "atendida_humano",
        "nao_atendeu",
        "caixa_postal",
        "ocupado",
        "numero_invalido",
        "chamada_muda",
        "queda_de_linha",
      ],
      candidate_status: ["novo", "aprovado", "recusado", "mesclado"],
      channel: [
        "whatsapp",
        "instagram",
        "email",
        "phone",
        "presencial",
        "other",
      ],
      consent_kind: [
        "contact_optin",
        "contact_optout",
        "data_use_authorized",
        "photo_use_authorized",
        "data_use_revoked",
        "access_request",
        "erasure_request",
        "erasure_done",
      ],
      deal_status: ["open", "won", "lost", "paused", "nurturing"],
      door_kind: ["aberta", "batida", "nenhuma"],
      geo_precision: ["logradouro", "bairro", "cidade", "incerta"],
      goal_metric: [
        "new_targets",
        "doors_knocked",
        "doors_opened",
        "calls_made",
        "replies",
        "meetings_booked",
        "meetings_done",
        "visits_done",
        "pre_registrations",
        "published",
      ],
      goal_period: ["day", "week", "month"],
      interaction_surface: [
        "whatsapp",
        "ligacao",
        "visita",
        "reuniao",
        "instagram_dm",
        "triagem",
      ],
      msg_direction: ["in", "out"],
      msg_status: ["queued", "sent", "delivered", "read", "failed", "received"],
      msg_type: [
        "text",
        "audio",
        "image",
        "video",
        "document",
        "template",
        "interactive",
        "reaction",
        "system",
        "location",
        "contacts",
      ],
      org_kind: [
        "fornecedor",
        "produtor",
        "cerimonialista",
        "espaco",
        "empresa",
        "outro",
      ],
      prereg_status: [
        "pending",
        "draft_created",
        "link_sent",
        "in_progress",
        "completed",
        "published",
        "rejected",
        "expired",
      ],
      review_status: ["new", "approved", "rejected", "merged", "duplicate"],
      route_status: ["enfileirada", "pronta", "falhou"],
      source_kind: ["scrape", "import", "manual", "api", "referral"],
      task_kind: ["call", "visit", "meeting", "message", "follow_up", "other"],
      task_status: ["todo", "doing", "done", "cancelled"],
      temperature: ["frio", "morno", "quente", "cliente", "cliente_ativo"],
      touch_status: ["pendente", "feito", "pulado", "cancelado"],
      user_role: [
        "admin",
        "gestor",
        "sdr",
        "embaixador",
        "leitura",
        "financeiro",
        "bot",
      ],
      voice_call_status: [
        "preparando",
        "chamando",
        "tocando",
        "em_ligacao",
        "finalizada",
        "nao_atendida",
        "ocupado",
        "falha",
        "cancelada",
      ],
    },
  },
  public: {
    Enums: {},
  },
} as const

