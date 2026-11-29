import { describe, expect, it } from "vitest";
import { conciliar, montarImportacao, type LancamentoExistente, type LinhaDoExtrato } from "@financas/core";
import { acoesPossiveis, aplicarEmMassa, decisoesDaRevisao, erroDaLinha, filtrarRevisao, precisaAtencao, resumirRevisao, textoDaParcelaNova } from "./revisao";

const CARTAO = "22222222-2222-2222-2222-222222222222";
const MERCADO = "2c9e2b6a-2222-4c2d-9e3f-0a1b2c3d4e5f";
const DEZ = "2026-12";

const linha = (p: Partial<LinhaDoExtrato>): LinhaDoExtrato => ({
  linha: 2, data: "2026-11-20", descricaoOriginal: "MERCADO", descricao: "MERCADO", valor: 1000, tipo: "gasto", parcela: null, portador: null, ocorrencia: 1, ...p,
});
const existente = (p: Partial<LancamentoExistente>): LancamentoExistente => ({
  id: "l1", compraId: "c1", numero: 1, totalParcelas: 1, valor: 1000, dataCompra: "2026-11-20", descricao: "Mercado", origem: "app", conferida: false, ...p,
});

// Cenário do mockup: à vista, parcela nova, parcela já no app (com R$ 0,01 de diferença), duplicado, crédito e pagamento.
const conciliadas = conciliar({
  cartaoId: CARTAO,
  mesFatura: DEZ,
  linhas: [
    linha({ linha: 2, descricaoOriginal: "PAO DE ACUCAR 1234", descricao: "PAO DE ACUCAR 1234", valor: 45000 }),
    linha({ linha: 3, data: "2026-06-15", descricaoOriginal: "AMAZON MKTP", descricao: "AMAZON MKTP", valor: 10000, parcela: { numero: 6, total: 10 } }),
    linha({ linha: 4, descricaoOriginal: "MAGALU", descricao: "MAGALU", valor: 30001, parcela: { numero: 4, total: 12 } }),
    linha({ linha: 5, data: "2026-11-18", descricaoOriginal: "IFOOD", descricao: "IFOOD", valor: 5290 }),
    linha({ linha: 6, descricaoOriginal: "ESTORNO LOJA Y", descricao: "ESTORNO LOJA Y", valor: -8990, tipo: "credito" }),
    linha({ linha: 7, descricaoOriginal: "PAGAMENTO RECEBIDO", descricao: "PAGAMENTO RECEBIDO", valor: -150000, tipo: "pagamento" }),
  ],
  existentes: [
    existente({ id: "gel", numero: 4, totalParcelas: 12, valor: 30000, descricao: "Geladeira" }),
    existente({ id: "jantar", dataCompra: "2026-11-18", valor: 5290, descricao: "Jantar" }),
  ],
  idsImportados: new Set(),
});
const sugestoes = new Map([["PAO DE ACUCAR 1234", MERCADO]]);
const id = (n: number) => conciliadas.find((l) => l.linha === n)!.idExterno;

describe("decisoesDaRevisao", () => {
  it("parte da conciliação, com a categoria lembrada pelo histórico", () => {
    const d = decisoesDaRevisao(conciliadas, {}, sugestoes);
    expect(d.map((x) => x.acao)).toEqual(["importar", "importar", "conferir", "ignorar", "importar", "ignorar"]);
    expect(d[0]).toMatchObject({ categoriaId: MERCADO, categoriaSugerida: true });
    expect(d[1]).toMatchObject({ categoriaId: null, categoriaSugerida: false, parcela: { numero: 6, total: 10 } });
  });

  it("aplica as edições salvas e ignora ações que o estado não permite", () => {
    const d = decisoesDaRevisao(
      conciliadas,
      { [id(2)]: { descricao: "Mercado", categoriaId: null }, [id(3)]: { parcela: null }, [id(7)]: { acao: "importar" } },
      sugestoes,
    );
    expect(d[0]).toMatchObject({ descricao: "Mercado", categoriaId: null, categoriaSugerida: false });
    expect(d[1]!.parcela).toBeNull();
    // Pagamento da fatura nunca é importado.
    expect(d[5]!.acao).toBe("ignorar");
  });
});

describe("ações e filtros", () => {
  const d = decisoesDaRevisao(conciliadas, {}, sugestoes);

  it("cada estado tem as suas ações", () => {
    expect(acoesPossiveis("possivel_duplicado")).toEqual(["ignorar", "conferir", "importar"]);
    expect(acoesPossiveis("fica_de_fora")).toEqual(["ignorar"]);
  });

  it("filtra parcelas, atenção e recusados", () => {
    expect(filtrarRevisao(d, "parcelas").map((x) => x.linha.linha)).toEqual([3, 4]);
    // Atenção: a diferença de R$ 0,01 da geladeira e o possível duplicado.
    expect(filtrarRevisao(d, "atencao").map((x) => x.linha.linha)).toEqual([4, 5]);
    expect(filtrarRevisao(d, "recusados").map((x) => x.linha.linha)).toEqual([5]);
    expect(precisaAtencao(d[0]!)).toBe(false);
  });

  it("aceitar todos não decide pelos duplicados; recusar todos não mexe no que já fica de fora", () => {
    expect(aplicarEmMassa(d, "aceitar")).toEqual({
      [id(2)]: { acao: "importar" },
      [id(3)]: { acao: "importar" },
      [id(4)]: { acao: "conferir" },
      [id(6)]: { acao: "importar" },
    });
    expect(Object.keys(aplicarEmMassa(d, "recusar"))).toEqual([id(2), id(3), id(4), id(5), id(6)]);
  });

  it("descrição vazia ou parcela inválida impedem a importação da linha", () => {
    expect(erroDaLinha({ ...d[0]!, descricao: " " })).toBe("Informe uma descrição");
    expect(erroDaLinha({ ...d[1]!, parcela: { numero: 11, total: 10 } })).toBe("A parcela não pode passar do total");
    // Linha que não será importada não é validada.
    expect(erroDaLinha({ ...d[0]!, acao: "ignorar", descricao: "" })).toBeNull();
  });
});

describe("resumirRevisao", () => {
  it("conta o que entra, o que é conferido e quanto a fatura passa a ser", () => {
    const linhas = decisoesDaRevisao(conciliadas, { [id(4)]: { usarValorDoBanco: true } }, sugestoes);
    const r = resumirRevisao({ linhas, importacao: montarImportacao(DEZ, linhas), totalDaFatura: 99290, saldoInicial: 64000, removerSaldoInicial: true });
    expect(r).toEqual({
      aImportar: 3,
      valorAImportar: 45000 + 10000 - 8990,
      aConferir: 1,
      recusados: 1,
      comErro: 0,
      // 992,90 + 460,10 importados + 0,01 do valor do banco − 640,00 de saldo inicial
      faturaPassaA: 99290 + 46010 + 1 - 64000,
    });
  });
});

describe("textoDaParcelaNova", () => {
  it("descreve as pagas e até quando vai", () => {
    expect(textoDaParcelaNova(DEZ, { numero: 6, total: 10 })).toBe("5 pagas viram histórico · 5 até abr/27");
    expect(textoDaParcelaNova(DEZ, { numero: 2, total: 2 })).toBe("1 paga vira histórico · 1 nesta fatura");
    expect(textoDaParcelaNova(DEZ, { numero: 1, total: 3 })).toBe("3 até fev/27");
  });
});
