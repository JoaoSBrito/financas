import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Importacao, LancamentoExistente } from "@financas/core";
import type { CartaoCompleto, FaturaResumo } from "@/services/cartoes-mapeamento";
import { useAvisos } from "@/stores/avisos";
import { useImportacao } from "@/stores/importacao";
import { TelaImportacao } from "./TelaImportacao";

const push = vi.fn();
const mutate = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const MERCADO = "2c9e2b6a-2222-4c2d-9e3f-0a1b2c3d4e5f";
const ELETRONICOS = "3c9e2b6a-3333-4c2d-9e3f-0a1b2c3d4e5f";
const xp: CartaoCompleto = {
  id: "22222222-2222-2222-2222-222222222222", nome: "XP", final: "4821", limite: 800000, diaVencimento: 10,
  vencimentoNaoUtil: "proximo_dia_util", fechamento: { tipo: "dias_antes", dias: 7, contagem: "corridos" },
  avisarAntesDoFechamento: true, pedirConfirmacaoMensal: true,
};
let faturaPaga: string | null = null;
const faturas = (): FaturaResumo[] => [
  { id: "f-dez", cartaoId: xp.id, mes: "2026-12", fechamento: "2026-12-03", vencimento: "2026-12-10", status: "estimado", pagaEm: faturaPaga, total: 99290, lancamentos: 3, conferidos: 0 },
];
const existentes: LancamentoExistente[] = [
  { id: "gel", compraId: "c-gel", numero: 4, totalParcelas: 12, valor: 30000, dataCompra: "2026-08-02", descricao: "Geladeira", origem: "anterior_ao_app", conferida: false },
  { id: "jantar", compraId: "c-jantar", numero: 1, totalParcelas: 1, valor: 5290, dataCompra: "2026-11-18", descricao: "Jantar", origem: "app", conferida: false },
];
const q = <T,>(data: T) => ({ isPending: false, isError: false, data, refetch: vi.fn() });

vi.mock("@/hooks/useCartoes", () => ({ useCartao: () => q(xp), useCartoes: () => q([xp]) }));
vi.mock("@/hooks/useGastos", () => ({
  useFaturasResumo: () => q(faturas()),
  useCategorias: () => q([{ id: MERCADO, nome: "Mercado" }, { id: ELETRONICOS, nome: "Eletrônicos" }]),
}));
vi.mock("@/hooks/useImportacao", () => ({
  useContextoDaImportacao: () => q({ existentes, idsImportados: new Set<string>(), saldoInicial: 64000, sugestoes: new Map([["PAO DE ACUCAR 1234", MERCADO]]) }),
  useImportarFatura: () => ({ mutate, isPending: false, error: null }),
}));

const CSV = [
  "Data;Estabelecimento;Portador;Valor;Parcela",
  "20/11/2026;PAO DE ACUCAR 1234;J;R$ 450,00;-",
  "15/06/2026;AMAZON MKTP;J;R$ 100,00;6 de 10",
  "02/08/2026;MAGALU;J;R$ 300,01;4 de 12",
  "18/11/2026;IFOOD *RESTAURANTE;J;R$ 52,90;-",
  "22/11/2026;ESTORNO LOJA Y;J;-R$ 89,90;-",
  "05/11/2026;PAGAMENTO RECEBIDO;J;-R$ 1.500,00;-",
  "31/02/2026;LINHA RUIM;J;R$ 1,00;-",
].join("\n");

const normalizar = (t: string | null | undefined) => (t ?? "").replace(/\u00a0/g, " ");
const linha = (n: number, nome: string) => screen.getByRole("group", { name: `Linha ${n}: ${nome}` });

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-27T12:00:00-03:00"));
});
afterAll(() => vi.useRealTimers());
beforeEach(() => {
  push.mockReset();
  mutate.mockReset();
  faturaPaga = null;
  useImportacao.setState({ rascunho: null });
  useImportacao.getState().iniciar({ cartaoId: xp.id, mes: "2026-12", nomeArquivo: "fatura-xp.csv", encoding: "utf-8", texto: CSV });
});

async function renderizar() {
  const r = render(<TelaImportacao cartaoId={xp.id} mes="2026-12" />);
  await screen.findByRole("region", { name: "Resumo da importação" });
  return r;
}

describe("TelaImportacao", () => {
  it("sem arquivo em revisão, leva de volta para Cartões", async () => {
    useImportacao.setState({ rascunho: null });
    render(<TelaImportacao cartaoId={xp.id} mes="2026-12" />);
    expect(await screen.findByText("Nenhum arquivo em revisão")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ir para Cartões" })).toHaveAttribute("href", `/cartoes?cartao=${xp.id}&mes=2026-12`);
  });

  it("mostra cada linha com o seu estado, o resumo e os avisos", async () => {
    await renderizar();
    expect(normalizar(screen.getByRole("region", { name: "Resumo da importação" }).textContent)).toBe(
      // 450,00 + 100,00 − 89,90 = 460,10; 992,90 + 460,10 − 640,00 de saldo inicial = 813,00
      "A importar3 · 460,10Já no app1Recusados1Fatura passa a813,00",
    );
    expect(within(linha(2, "PAO DE ACUCAR 1234")).getByRole("combobox", { name: "Categoria" })).toHaveValue(MERCADO);
    expect(within(linha(2, "PAO DE ACUCAR 1234")).getByText("Lembrada da última importação")).toBeInTheDocument();
    expect(within(linha(3, "AMAZON MKTP")).getByText("Parcela nova")).toBeInTheDocument();
    expect(within(linha(3, "AMAZON MKTP")).getByText("Cria a compra: 5 pagas viram histórico · 5 até abr/27")).toBeInTheDocument();
    expect(within(linha(4, "MAGALU")).getByText("Parcela 4 de 12 já lançada · será marcada como conferida")).toBeInTheDocument();
    expect(within(linha(5, "IFOOD *RESTAURANTE")).getByText("Igual a “Jantar”, já lançado no app com o mesmo valor.")).toBeInTheDocument();
    expect(within(linha(6, "ESTORNO LOJA Y")).getByText("Crédito")).toBeInTheDocument();
    expect(within(linha(7, "PAGAMENTO RECEBIDO")).getByText("Pagamento da fatura · registre em “Marcar como paga”")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Linhas não lidas" })).toHaveTextContent('1 linha não foi lida: linha 8, data "31/02/2026" inválida.');
    expect(within(screen.getByRole("region", { name: "Saldo inicial da fatura" })).getByRole("switch", { name: "Remover o saldo inicial ao importar" })).toBeChecked();
    expect(screen.getByRole("button", { name: "Importar 3 lançamentos" })).toBeEnabled();
  });

  it("edições da revisão chegam à importação", async () => {
    const user = userEvent.setup();
    await renderizar();

    // Descrição e categoria do notebook.
    const notebook = linha(3, "AMAZON MKTP");
    await user.clear(within(notebook).getByRole("textbox", { name: "Descrição de AMAZON MKTP" }));
    await user.type(within(notebook).getByRole("textbox", { name: "Descrição de AMAZON MKTP" }), "Notebook");
    await user.selectOptions(within(notebook).getByRole("combobox", { name: "Categoria" }), ELETRONICOS);

    // Pão de Açúcar vira parcela 1 de 3.
    await user.click(within(linha(2, "PAO DE ACUCAR 1234")).getByRole("button", { name: "Corrigir parcela de PAO DE ACUCAR 1234 (à vista)" }));
    const folha = screen.getByRole("dialog", { name: "Corrigir parcela" });
    await user.clear(within(folha).getByRole("textbox", { name: "De" }));
    await user.type(within(folha).getByRole("textbox", { name: "De" }), "3");
    await user.click(within(folha).getByRole("button", { name: "Salvar" }));

    // Geladeira com o valor do banco; iFood vinculado ao jantar; estorno recusado.
    await user.click(within(linha(4, "MAGALU")).getByRole("switch", { name: /Usar o valor do banco/ }));
    await user.click(within(linha(5, "IFOOD *RESTAURANTE")).getByRole("button", { name: "Vincular" }));
    await user.click(within(linha(6, "ESTORNO LOJA Y")).getByRole("checkbox", { name: "Importar ESTORNO LOJA Y" }));

    await user.click(screen.getByRole("button", { name: "Importar 2 lançamentos" }));
    const [{ importacao, removerSaldoInicial }] = mutate.mock.calls[0]! as [{ importacao: Importacao; removerSaldoInicial: boolean }];
    expect(removerSaldoInicial).toBe(true);
    expect(importacao.compras.map((c) => [c.descricao, c.categoriaId, c.valorTotal, c.parcelas.length])).toEqual([
      ["PAO DE ACUCAR 1234", MERCADO, 135000, 3],
      ["Notebook", ELETRONICOS, 100000, 10],
    ]);
    expect(importacao.conferencias).toEqual([
      { lancamentoId: "gel", novoValor: 30001 },
      { lancamentoId: "jantar", novoValor: null },
    ]);
  });

  it("depois de importar, volta para a fatura com o resultado e limpa o rascunho", async () => {
    const user = userEvent.setup();
    await renderizar();
    await user.click(screen.getByRole("button", { name: "Importar 3 lançamentos" }));
    const opcoes = mutate.mock.calls[0]![1] as { onSuccess: (r: unknown) => void };
    act(() => opcoes.onSuccess({ compras: 3, conferidas: 1, saldoInicialRemovido: true }));
    expect(push).toHaveBeenCalledWith(`/cartoes?cartao=${xp.id}&mes=2026-12`);
    expect(useAvisos.getState().mensagem).toBe("3 lançamentos importados · 1 conferido · saldo inicial removido");
    expect(useImportacao.getState().rascunho).toBeNull();
  });

  it("descrição vazia leva ao filtro Atenção em vez de importar", async () => {
    const user = userEvent.setup();
    await renderizar();
    await user.clear(within(linha(2, "PAO DE ACUCAR 1234")).getByRole("textbox", { name: "Descrição de PAO DE ACUCAR 1234" }));
    expect(screen.getByText("1 linha precisa de ajuste")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Importar 3 lançamentos" }));
    expect(mutate).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Atenção 3" })).toHaveAttribute("aria-pressed", "true");
    expect(within(linha(2, "PAO DE ACUCAR 1234")).getByText("Informe uma descrição")).toBeInTheDocument();
  });

  it("aceitar e recusar todos", async () => {
    const user = userEvent.setup();
    await renderizar();
    await user.click(screen.getByRole("button", { name: "Recusar todos" }));
    expect(screen.getByRole("button", { name: "Nada para importar" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Aceitar todos" }));
    // O possível duplicado continua pedindo decisão.
    expect(screen.getByRole("button", { name: "Importar 3 lançamentos" })).toBeEnabled();
  });

  it("fatura paga bloqueia a importação", async () => {
    faturaPaga = "2026-12-10";
    await renderizar();
    expect(screen.getByText("Esta fatura está paga. Desmarque o pagamento em Cartões para importar.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Importar 3 lançamentos" })).toBeDisabled();
  });

  it("sair pergunta: continuar depois guarda o rascunho, descartar apaga", async () => {
    const user = userEvent.setup();
    const { unmount } = await renderizar();
    await user.click(screen.getByRole("button", { name: "Sair da importação" }));
    await user.click(within(screen.getByRole("dialog", { name: "Sair da importação?" })).getByRole("button", { name: "Continuar depois" }));
    expect(push).toHaveBeenCalledWith(`/cartoes?cartao=${xp.id}&mes=2026-12`);
    expect(useImportacao.getState().rascunho).not.toBeNull();
    unmount();

    await renderizar();
    await user.click(screen.getByRole("button", { name: "Sair da importação" }));
    await user.click(within(screen.getByRole("dialog", { name: "Sair da importação?" })).getByRole("button", { name: "Descartar arquivo" }));
    expect(useImportacao.getState().rascunho).toBeNull();
  });
});
