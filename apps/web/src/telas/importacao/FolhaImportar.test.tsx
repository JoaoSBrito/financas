import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { CartaoCompleto, FaturaResumo } from "@/services/cartoes-mapeamento";
import { useImportacao } from "@/stores/importacao";
import { FolhaImportar, faturasDeDestino } from "./FolhaImportar";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const xp: CartaoCompleto = {
  id: "22222222-2222-2222-2222-222222222222", nome: "XP", final: "4821", limite: 800000, diaVencimento: 10,
  vencimentoNaoUtil: "proximo_dia_util", fechamento: { tipo: "dias_antes", dias: 7, contagem: "corridos" },
  avisarAntesDoFechamento: true, pedirConfirmacaoMensal: true,
};
const fatura = (mes: string, fechamento: string, pagaEm: string | null = null): FaturaResumo => ({
  id: `f-${mes}`, cartaoId: xp.id, mes, fechamento, vencimento: `${mes}-10`, status: "estimado", pagaEm, total: 0, lancamentos: 0, conferidos: 0,
});
const faturas = [fatura("2026-10", "2026-10-03", "2026-10-10"), fatura("2026-11", "2026-11-03"), fatura("2026-12", "2026-12-03"), fatura("2027-01", "2027-01-03")];

const XP = ["Data;Estabelecimento;Portador;Valor;Parcela", "20/11/2026;PAO DE ACUCAR;J;R$ 450,00;-", "15/06/2026;AMAZON;J;R$ 100,00;6 de 10", "31/02/2026;RUIM;J;R$ 1,00;-"].join("\n");

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-27T12:00:00-03:00"));
});
afterAll(() => vi.useRealTimers());
beforeEach(() => {
  push.mockReset();
  useImportacao.setState({ rascunho: null });
});

function renderizar() {
  const r = render(<FolhaImportar cartoes={[xp]} faturas={faturas} cartaoId={xp.id} mes="2026-12" onFechar={vi.fn()} />);
  const entrada = r.container.ownerDocument.querySelector<HTMLInputElement>('input[type="file"]')!;
  const enviar = (texto: string, nome = "fatura-xp.csv") => fireEvent.change(entrada, { target: { files: [new File([texto], nome, { type: "text/csv" })] } });
  return { enviar };
}

describe("faturasDeDestino", () => {
  it("só faturas não pagas, das anteriores até a seguinte à aberta", () => {
    const { opcoes, aberta } = faturasDeDestino(xp, faturas, "2026-11-27");
    expect(aberta).toBe("2026-12");
    expect(opcoes.map((f) => f.mes)).toEqual(["2027-01", "2026-12", "2026-11"]);
  });
});

describe("FolhaImportar", () => {
  it("lê o arquivo, mostra o que reconheceu e leva para a revisão", async () => {
    const user = userEvent.setup();
    const { enviar } = renderizar();
    const dialogo = screen.getByRole("dialog", { name: "Importar fatura" });
    expect(within(dialogo).getByRole("button", { name: "Revisar lançamentos" })).toBeDisabled();

    enviar(XP);
    expect(await within(dialogo).findByText("XP detectado · separador ; · UTF-8 · 2 lançamentos · 1 com problema")).toBeInTheDocument();
    expect(within(dialogo).getByRole("combobox", { name: "Fatura de destino" })).toHaveTextContent("Dezembro · fecha 03/12 · aberta");

    await user.click(within(dialogo).getByRole("button", { name: "Revisar lançamentos" }));
    expect(push).toHaveBeenCalledWith(`/cartoes/${xp.id}/importar?mes=2026-12`);
    expect(useImportacao.getState().rascunho).toMatchObject({ cartaoId: xp.id, mes: "2026-12", nomeArquivo: "fatura-xp.csv", encoding: "utf-8", texto: XP, edicoes: {}, removerSaldoInicial: true });
  });

  it("deixa escolher outra fatura de destino", async () => {
    const user = userEvent.setup();
    const { enviar } = renderizar();
    enviar(XP);
    await screen.findByText(/XP detectado/);
    await user.click(screen.getByRole("combobox", { name: "Fatura de destino" }));
    await user.click(screen.getByRole("option", { name: "Novembro · fecha 03/11 · fechada" }));
    await user.click(screen.getByRole("button", { name: "Revisar lançamentos" }));
    expect(push).toHaveBeenCalledWith(`/cartoes/${xp.id}/importar?mes=2026-11`);
  });

  it("sem colunas reconhecíveis, pede o mapeamento antes de revisar", async () => {
    const user = userEvent.setup();
    const { enviar } = renderizar();
    enviar("20/11/2026;PAO DE ACUCAR;450,00\n21/11/2026;CAFE;8,00");
    const colunas = await screen.findByRole("region", { name: "Colunas do arquivo" });
    const revisar = screen.getByRole("button", { name: "Revisar lançamentos" });
    expect(revisar).toBeDisabled();

    const escolher = async (campo: string, opcao: string) => {
      await user.click(within(colunas).getByRole("combobox", { name: campo }));
      await user.click(screen.getByRole("option", { name: opcao }));
    };
    await escolher("Data", "Coluna 1: 20/11/2026");
    await escolher("Descrição", "Coluna 2: PAO DE ACUCAR");
    await escolher("Valor", "Coluna 3: 450,00");
    await user.click(within(colunas).getByRole("checkbox", { name: "A primeira linha é o cabeçalho" }));

    await waitFor(() => expect(revisar).toBeEnabled());
    await user.click(revisar);
    expect(useImportacao.getState().rascunho).toMatchObject({ mapeamento: { data: 0, descricao: 1, valor: 2 }, temCabecalho: false });
  });

  it("arquivo vazio mostra o motivo", async () => {
    const { enviar } = renderizar();
    enviar("\n");
    expect(await screen.findByText("O arquivo está vazio.")).toBeInTheDocument();
  });
});
