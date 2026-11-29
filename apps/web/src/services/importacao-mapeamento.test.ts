import { describe, expect, it } from "vitest";
import { analisarExtrato, conciliar, acaoPadrao, montarImportacao } from "@financas/core";
import type { Lancamento } from "./faturas";
import {
  paraExistente,
  parametrosDaImportacao,
  resultadoDaImportacaoSchema,
  saldoInicialDaFatura,
  sugestoesDeCategoria,
  textoDoResultado,
} from "./importacao-mapeamento";

const CARTAO = "22222222-2222-2222-2222-222222222222";
const MERCADO = "2c9e2b6a-2222-4c2d-9e3f-0a1b2c3d4e5f";
const LAZER = "1c9e2b6a-1111-4c2d-9e3f-0a1b2c3d4e5f";

const lanc = (p: Partial<Lancamento>): Lancamento => ({
  id: "p1", compraId: "c1", faturaId: "f-dez", cartaoId: CARTAO, numero: 1, totalParcelas: 1, valor: 1000, conferida: false,
  mes: "2026-12", descricao: "Mercado", dataCompra: "2026-11-20", origem: "app", categoriaId: null, categoriaNome: null, ...p,
});

describe("contexto da importação", () => {
  it("converte o lançamento para a conciliação", () => {
    expect(paraExistente(lanc({ id: "gel", compraId: "c-gel", numero: 4, totalParcelas: 12, valor: 30000, descricao: "Geladeira" }))).toEqual({
      id: "gel", compraId: "c-gel", numero: 4, totalParcelas: 12, valor: 30000, dataCompra: "2026-11-20", descricao: "Geladeira", origem: "app", conferida: false,
    });
  });

  it("soma o saldo inicial da fatura (ou null quando não há)", () => {
    expect(saldoInicialDaFatura([lanc({}), lanc({ origem: "saldo_inicial", valor: 64000 })])).toBe(64000);
    expect(saldoInicialDaFatura([lanc({})])).toBeNull();
  });

  it("sugere a categoria mais recente para cada descrição original, ignorando caixa e acentos", () => {
    const mapa = sugestoesDeCategoria([
      { descricao_original: "Pão de Açúcar 1234", categoria_id: MERCADO },
      { descricao_original: "PAO DE ACUCAR 1234", categoria_id: LAZER },
    ]);
    expect(mapa.get("PAO DE ACUCAR 1234")).toBe(MERCADO);
  });
});

describe("parâmetros de importar_fatura", () => {
  it("leva compras, parcelas e conferências no formato do banco", () => {
    const arquivo = analisarExtrato(
      ["Data;Estabelecimento;Portador;Valor;Parcela", "20/11/2026;PAO DE ACUCAR;J;R$ 450,00;-", "15/06/2026;AMAZON;J;R$ 100,00;6 de 10", "02/08/2026;MAGALU;J;R$ 300,00;4 de 12"].join("\n"),
    );
    if (!arquivo.ok) throw new Error("deveria ler");
    const linhas = conciliar({
      cartaoId: CARTAO,
      mesFatura: "2026-12",
      linhas: arquivo.linhas,
      existentes: [paraExistente(lanc({ id: "gel", numero: 4, totalParcelas: 12, valor: 30000, descricao: "Geladeira" }))],
      idsImportados: new Set(),
    });
    const importacao = montarImportacao(
      "2026-12",
      linhas.map((l) => ({ linha: l, acao: acaoPadrao(l), descricao: l.descricao, categoriaId: l.parcela ? null : MERCADO, parcela: l.parcela })),
    );
    const p = parametrosDaImportacao({ cartaoId: CARTAO, mes: "2026-12", importacao, removerSaldoInicial: true });

    expect(p).toMatchObject({ p_cartao_id: CARTAO, p_mes: "2026-12-01", p_remover_saldo_inicial: true });
    expect(p.p_compras[0]).toEqual({
      id_externo: expect.stringMatching(/^imp1:/),
      descricao: "PAO DE ACUCAR",
      descricao_original: "PAO DE ACUCAR",
      categoria_id: MERCADO,
      data_compra: "2026-11-20",
      valor_total: 45000,
      origem: "importada",
      parcelas: [{ numero: 1, mes: "2026-12-01", valor: 45000, historico: false }],
    });
    expect(p.p_compras[1]!.parcelas.at(-1)).toEqual({ numero: 10, mes: "2027-04-01", valor: 10000, historico: false });
    expect(p.p_conferencias).toEqual([{ parcela_id: "gel", novo_valor: null }]);
  });
});

describe("resultado da importação", () => {
  it("lê a resposta do banco e monta o aviso", () => {
    const r = resultadoDaImportacaoSchema.parse({ compras: 9, conferidas: 2, saldo_inicial_removido: true });
    expect(textoDoResultado(r)).toBe("9 lançamentos importados · 2 conferidos · saldo inicial removido");
    expect(textoDoResultado({ compras: 1, conferidas: 0, saldoInicialRemovido: false })).toBe("1 lançamento importado");
    expect(textoDoResultado({ compras: 0, conferidas: 0, saldoInicialRemovido: false })).toBe("Nada foi importado");
  });
});
