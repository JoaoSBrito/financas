import { z } from "zod";
import { normalizarTexto, type Centavos, type Importacao, type LancamentoExistente, type Mes } from "@financas/core";
import type { Lancamento } from "./faturas";

/** Lançamento da view para o formato da conciliação. */
export function paraExistente(l: Lancamento): LancamentoExistente {
  return {
    id: l.id,
    compraId: l.compraId,
    numero: l.numero,
    totalParcelas: l.totalParcelas,
    valor: l.valor,
    dataCompra: l.dataCompra,
    descricao: l.descricao,
    origem: l.origem,
    conferida: l.conferida,
  };
}

/** Soma do saldo inicial lançado na fatura (Primeiros passos), ou null se não houver. */
export function saldoInicialDaFatura(lancamentos: Lancamento[]): Centavos | null {
  const saldos = lancamentos.filter((l) => l.origem === "saldo_inicial");
  return saldos.length ? saldos.reduce((s, l) => s + l.valor, 0) : null;
}

export const sugestaoLinhaSchema = z.object({ descricao_original: z.string(), categoria_id: z.uuid() });

/**
 * Categoria sugerida por descrição original do banco. As linhas chegam da mais recente
 * para a mais antiga: vale a última categoria escolhida para aquela descrição.
 */
export function sugestoesDeCategoria(linhas: z.infer<typeof sugestaoLinhaSchema>[]): Map<string, string> {
  const mapa = new Map<string, string>();
  for (const l of linhas) {
    const chave = normalizarTexto(l.descricao_original);
    if (!mapa.has(chave)) mapa.set(chave, l.categoria_id);
  }
  return mapa;
}

/** Parâmetros da função importar_fatura (datas e meses no formato do banco). */
export function parametrosDaImportacao(p: { cartaoId: string; mes: Mes; importacao: Importacao; removerSaldoInicial: boolean }) {
  return {
    p_cartao_id: p.cartaoId,
    p_mes: `${p.mes}-01`,
    p_compras: p.importacao.compras.map((c) => ({
      id_externo: c.idExterno,
      descricao: c.descricao,
      descricao_original: c.descricaoOriginal,
      categoria_id: c.categoriaId,
      data_compra: c.dataCompra,
      valor_total: c.valorTotal,
      origem: c.origem,
      parcelas: c.parcelas.map((x) => ({ numero: x.numero, mes: `${x.mes}-01`, valor: x.valor, historico: x.historico })),
    })),
    p_conferencias: p.importacao.conferencias.map((c) => ({ parcela_id: c.lancamentoId, novo_valor: c.novoValor })),
    p_remover_saldo_inicial: p.removerSaldoInicial,
  };
}

export const resultadoDaImportacaoSchema = z
  .object({ compras: z.number().int(), conferidas: z.number().int(), saldo_inicial_removido: z.boolean() })
  .transform((r) => ({ compras: r.compras, conferidas: r.conferidas, saldoInicialRemovido: r.saldo_inicial_removido }));

export type ResultadoDaImportacao = z.output<typeof resultadoDaImportacaoSchema>;

/** Aviso de sucesso: "9 lançamentos importados · 2 conferidos". */
export function textoDoResultado(r: ResultadoDaImportacao): string {
  const partes = [];
  if (r.compras) partes.push(`${r.compras} ${r.compras === 1 ? "lançamento importado" : "lançamentos importados"}`);
  if (r.conferidas) partes.push(`${r.conferidas} ${r.conferidas === 1 ? "conferido" : "conferidos"}`);
  if (r.saldoInicialRemovido) partes.push("saldo inicial removido");
  return partes.length ? partes.join(" · ") : "Nada foi importado";
}
