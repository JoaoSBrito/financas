"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { AcaoDaLinha, Encoding, MapeamentoColunas, Mes, ParcelaReconhecida } from "@financas/core";

/** O que o usuário mudou numa linha da revisão (o resto vem da conciliação). */
export interface EdicaoSalva {
  acao?: AcaoDaLinha;
  descricao?: string;
  categoriaId?: string | null;
  parcela?: ParcelaReconhecida | null;
  usarValorDoBanco?: boolean;
}

/**
 * Importação em revisão. Guarda o texto do arquivo (a análise é refeita na tela)
 * e as edições por linha (chave: id_externo). Nada disso vai para o banco até confirmar.
 */
export interface RascunhoDeImportacao {
  cartaoId: string;
  mes: Mes;
  nomeArquivo: string;
  encoding: Encoding;
  texto: string;
  /** Colunas escolhidas à mão, quando o formato não foi reconhecido. */
  mapeamento?: MapeamentoColunas;
  temCabecalho?: boolean;
  edicoes: Record<string, EdicaoSalva>;
  removerSaldoInicial: boolean;
}

interface EstadoImportacao {
  rascunho: RascunhoDeImportacao | null;
  iniciar: (r: Omit<RascunhoDeImportacao, "edicoes" | "removerSaldoInicial">) => void;
  editar: (idExterno: string, edicao: EdicaoSalva) => void;
  editarVarias: (edicoes: Record<string, EdicaoSalva>) => void;
  definirRemoverSaldoInicial: (remover: boolean) => void;
  descartar: () => void;
}

/** sessionStorage: sobrevive a recarregar a página, some ao fechar a aba. */
export const useImportacao = create<EstadoImportacao>()(
  persist(
    (set) => ({
      rascunho: null,
      iniciar: (r) => set({ rascunho: { ...r, edicoes: {}, removerSaldoInicial: true } }),
      editar: (id, edicao) =>
        set((s) => (s.rascunho ? { rascunho: { ...s.rascunho, edicoes: { ...s.rascunho.edicoes, [id]: { ...s.rascunho.edicoes[id], ...edicao } } } } : s)),
      editarVarias: (edicoes) =>
        set((s) => {
          if (!s.rascunho) return s;
          const novas = { ...s.rascunho.edicoes };
          for (const [id, e] of Object.entries(edicoes)) novas[id] = { ...novas[id], ...e };
          return { rascunho: { ...s.rascunho, edicoes: novas } };
        }),
      definirRemoverSaldoInicial: (remover) => set((s) => (s.rascunho ? { rascunho: { ...s.rascunho, removerSaldoInicial: remover } } : s)),
      descartar: () => set({ rascunho: null }),
    }),
    { name: "financas-importacao", storage: createJSONStorage(() => sessionStorage) },
  ),
);
