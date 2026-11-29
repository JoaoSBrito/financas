import {
  acaoPadrao,
  edicaoDaLinhaSchema,
  normalizarTexto,
  somarMeses,
  type AcaoDaLinha,
  type Centavos,
  type DecisaoDaLinha,
  type EstadoDaLinha,
  type Importacao,
  type LinhaConciliada,
  type Mes,
} from "@financas/core";
import type { EdicaoSalva } from "@/stores/importacao";

/** Decisão da linha como a tela mostra: com a marca de categoria sugerida pelo histórico. */
export interface LinhaDaRevisao extends DecisaoDaLinha {
  categoriaSugerida: boolean;
}

/** Ações que fazem sentido em cada estado (a primeira é a "principal"). */
export function acoesPossiveis(estado: EstadoDaLinha): AcaoDaLinha[] {
  switch (estado) {
    case "avista":
    case "parcela_nova":
    case "credito":
      return ["importar", "ignorar"];
    case "ja_no_app":
      return ["conferir", "ignorar"];
    case "possivel_duplicado":
      return ["ignorar", "conferir", "importar"];
    case "ja_importado":
    case "fica_de_fora":
      return ["ignorar"];
  }
}

/** Linhas da conciliação com as edições salvas por cima (e a categoria lembrada, se houver). */
export function decisoesDaRevisao(
  linhas: LinhaConciliada[],
  edicoes: Record<string, EdicaoSalva>,
  sugestoes: ReadonlyMap<string, string>,
): LinhaDaRevisao[] {
  return linhas.map((l) => {
    const e = edicoes[l.idExterno] ?? {};
    const sugerida = sugestoes.get(normalizarTexto(l.descricaoOriginal)) ?? null;
    const permitidas = acoesPossiveis(l.estado);
    const acao = e.acao && permitidas.includes(e.acao) ? e.acao : acaoPadrao(l);
    const categoriaId = e.categoriaId !== undefined ? e.categoriaId : sugerida;
    return {
      linha: l,
      acao,
      descricao: e.descricao ?? l.descricao,
      categoriaId,
      categoriaSugerida: e.categoriaId === undefined && sugerida !== null,
      parcela: e.parcela !== undefined ? e.parcela : l.parcela,
      usarValorDoBanco: e.usarValorDoBanco ?? false,
    };
  });
}

/** Linha que pede um olhar do usuário antes de confirmar. */
export function precisaAtencao(d: LinhaDaRevisao): boolean {
  const l = d.linha;
  return (
    l.estado === "possivel_duplicado" ||
    l.foraDoCiclo ||
    l.repetidaNoArquivo ||
    (l.estado === "ja_no_app" && (l.vinculo?.diferenca ?? 0) !== 0) ||
    erroDaLinha(d) !== null
  );
}

export type FiltroDaRevisao = "todos" | "parcelas" | "atencao" | "recusados";

/** Recusada = podia entrar e o usuário (ou o padrão) deixou de fora. */
const recusada = (d: LinhaDaRevisao) => d.acao === "ignorar" && acoesPossiveis(d.linha.estado).length > 1;

export function filtrarRevisao(linhas: LinhaDaRevisao[], filtro: FiltroDaRevisao): LinhaDaRevisao[] {
  switch (filtro) {
    case "todos":
      return linhas;
    case "parcelas":
      return linhas.filter((d) => d.parcela !== null);
    case "atencao":
      return linhas.filter(precisaAtencao);
    case "recusados":
      return linhas.filter(recusada);
  }
}

/**
 * "Aceitar todos": importa o que é novo e confere o que já está no app.
 * Possíveis duplicados ficam como estão (pedem decisão de cada um).
 * "Recusar todos": deixa de fora tudo o que podia entrar.
 */
export function aplicarEmMassa(linhas: LinhaDaRevisao[], escolha: "aceitar" | "recusar"): Record<string, EdicaoSalva> {
  const edicoes: Record<string, EdicaoSalva> = {};
  for (const d of linhas) {
    const acoes = acoesPossiveis(d.linha.estado);
    if (acoes.length < 2) continue;
    if (escolha === "recusar") edicoes[d.linha.idExterno] = { acao: "ignorar" };
    else if (d.linha.estado !== "possivel_duplicado") edicoes[d.linha.idExterno] = { acao: acoes[0]! };
  }
  return edicoes;
}

/** Descrição e parcela: o que o usuário digita (a categoria vem sempre do seletor). */
const camposDigitados = edicaoDaLinhaSchema.pick({ descricao: true, parcela: true });

/** Problema que impede gravar a linha (só nas que serão importadas). Aparece no campo de descrição. */
export function erroDaLinha(d: Pick<LinhaDaRevisao, "acao" | "descricao" | "parcela">): string | null {
  if (d.acao !== "importar") return null;
  const r = camposDigitados.safeParse({ descricao: d.descricao, parcela: d.parcela });
  return r.success ? null : (r.error.issues[0]?.message ?? "Confira esta linha");
}

export interface ResumoDaRevisao {
  aImportar: number;
  valorAImportar: Centavos;
  aConferir: number;
  recusados: number;
  comErro: number;
  /** Total da fatura depois de confirmar. */
  faturaPassaA: Centavos;
}

export function resumirRevisao(p: {
  linhas: LinhaDaRevisao[];
  importacao: Importacao;
  totalDaFatura: Centavos;
  saldoInicial: Centavos | null;
  removerSaldoInicial: boolean;
}): ResumoDaRevisao {
  const ajustes = p.linhas.reduce(
    (s, d) => (d.acao === "conferir" && d.usarValorDoBanco && d.linha.vinculo ? s + d.linha.vinculo.diferenca : s),
    0,
  );
  const saldo = p.removerSaldoInicial && p.saldoInicial ? p.saldoInicial : 0;
  return {
    aImportar: p.importacao.quantidade,
    valorAImportar: p.importacao.totalNaFatura,
    aConferir: p.importacao.conferencias.length,
    recusados: p.linhas.filter(recusada).length,
    comErro: p.linhas.filter((d) => erroDaLinha(d) !== null).length,
    faturaPassaA: p.totalDaFatura + p.importacao.totalNaFatura + ajustes - saldo,
  };
}

/** "5 pagas viram histórico · 5 até mar/27" (ou "1 de 3 até fev/27" quando nenhuma foi paga). */
export function textoDaParcelaNova(mes: Mes, parcela: { numero: number; total: number }): string {
  const pagas = parcela.numero - 1;
  const restantes = parcela.total - parcela.numero + 1;
  const ultima = somarMeses(mes, parcela.total - parcela.numero);
  const nomes = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  const ate = `${nomes[Number(ultima.slice(5, 7)) - 1]}/${ultima.slice(2, 4)}`;
  const resto = `${restantes} ${restantes === 1 ? "nesta fatura" : `até ${ate}`}`;
  return pagas ? `${pagas} ${pagas === 1 ? "paga vira" : "pagas viram"} histórico · ${resto}` : resto;
}
