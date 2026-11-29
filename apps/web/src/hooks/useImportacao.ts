"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Importacao, Mes } from "@financas/core";
import { carregarContextoDaImportacao, importarFatura } from "@/services/importacao";
import { chavesGastos } from "./useGastos";

/**
 * Lançamentos da fatura, ids já importados e categorias sugeridas.
 * Prefixo "lancamentos": recarrega junto quando algo é lançado ou excluído.
 */
export function useContextoDaImportacao(cartaoId: string, mes: Mes | undefined) {
  return useQuery({
    queryKey: ["lancamentos", "importacao", cartaoId, mes],
    queryFn: () => carregarContextoDaImportacao(cartaoId, mes!),
    enabled: Boolean(mes),
  });
}

export function useImportarFatura() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (p: { cartaoId: string; mes: Mes; importacao: Importacao; removerSaldoInicial: boolean }) => importarFatura(p),
    onSuccess: () => {
      // Faturas, limite, orçamento e listas mudam com a importação.
      void qc.invalidateQueries({ queryKey: chavesGastos.faturasResumo });
      void qc.invalidateQueries({ queryKey: ["faturas"] });
      void qc.invalidateQueries({ queryKey: ["lancamentos"] });
    },
  });
}
