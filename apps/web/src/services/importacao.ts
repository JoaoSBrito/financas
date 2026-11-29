import { z } from "zod";
import type { Centavos, Importacao, LancamentoExistente, Mes } from "@financas/core";
import { supabaseNavegador } from "@/lib/supabase/client";
import { ErroDeDados, sincronizarFaturas } from "./cartoes";
import { listarLancamentosDaFatura } from "./faturas";
import {
  paraExistente,
  parametrosDaImportacao,
  resultadoDaImportacaoSchema,
  saldoInicialDaFatura,
  sugestaoLinhaSchema,
  sugestoesDeCategoria,
  type ResultadoDaImportacao,
} from "./importacao-mapeamento";

/** O que a tela de revisão precisa saber do app para conciliar o arquivo. */
export interface ContextoDaImportacao {
  /** Lançamentos que já estão na fatura de destino. */
  existentes: LancamentoExistente[];
  /** id_externo das compras já importadas neste cartão. */
  idsImportados: Set<string>;
  /** Saldo inicial da fatura (Primeiros passos), se houver. */
  saldoInicial: Centavos | null;
  /** Categoria sugerida por descrição original normalizada. */
  sugestoes: Map<string, string>;
}

/** Quantas compras importadas olhar para sugerir categorias. */
const LIMITE_SUGESTOES = 2000;

export async function carregarContextoDaImportacao(cartaoId: string, mes: Mes): Promise<ContextoDaImportacao> {
  const supabase = supabaseNavegador();
  const [lancamentos, ids, sugestoes] = await Promise.all([
    listarLancamentosDaFatura(cartaoId, mes),
    supabase.from("compras").select("id_externo").eq("cartao_id", cartaoId).not("id_externo", "is", null),
    supabase
      .from("compras")
      .select("descricao_original, categoria_id")
      .not("descricao_original", "is", null)
      .not("categoria_id", "is", null)
      .order("criado_em", { ascending: false })
      .limit(LIMITE_SUGESTOES),
  ]);
  if (ids.error) throw new ErroDeDados(`Não foi possível conferir as importações anteriores: ${ids.error.message}`);
  if (sugestoes.error) throw new ErroDeDados(`Não foi possível carregar as categorias sugeridas: ${sugestoes.error.message}`);

  return {
    existentes: lancamentos.map(paraExistente),
    idsImportados: new Set(z.object({ id_externo: z.string() }).array().parse(ids.data).map((l) => l.id_externo)),
    saldoInicial: saldoInicialDaFatura(lancamentos),
    sugestoes: sugestoesDeCategoria(sugestaoLinhaSchema.array().parse(sugestoes.data)),
  };
}

/**
 * Grava a revisão: gera as faturas até a última parcela projetada e chama
 * importar_fatura, que faz tudo numa única transação (ou nada, se algo falhar).
 */
export async function importarFatura(p: {
  cartaoId: string;
  mes: Mes;
  importacao: Importacao;
  removerSaldoInicial: boolean;
}): Promise<ResultadoDaImportacao> {
  await sincronizarFaturas(p.cartaoId, p.importacao.ultimoMes);
  const { data, error } = await supabaseNavegador().rpc("importar_fatura", parametrosDaImportacao(p));
  if (error) {
    // As mensagens da função já são para o usuário ("Esta fatura já está paga...").
    const paraUsuario = ["P0001", "P0002", "23505", "22023"].includes(error.code ?? "");
    throw new ErroDeDados(paraUsuario ? error.message : `Não foi possível importar a fatura: ${error.message}`);
  }
  return resultadoDaImportacaoSchema.parse(data);
}
