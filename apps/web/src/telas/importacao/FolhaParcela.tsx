"use client";

import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useState } from "react";
import { parcelaDaLinhaSchema, type Mes, type ParcelaReconhecida } from "@financas/core";
import { FolhaInferior } from "@financas/ui";
import { tipografia } from "@financas/ui/tokens";
import { textoDaParcelaNova } from "./revisao";

export interface FolhaParcelaProps {
  descricaoOriginal: string;
  mes: Mes;
  parcela: ParcelaReconhecida | null;
  onSalvar: (parcela: ParcelaReconhecida | null) => void;
  onFechar: () => void;
}

const numero = (t: string) => (t === "" ? Number.NaN : Number(t));

/** Corrige "3 de 10" quando o reconhecimento errou, ou marca a linha como à vista. */
export function FolhaParcela({ descricaoOriginal, mes, parcela, onSalvar, onFechar }: FolhaParcelaProps) {
  const [atual, setAtual] = useState(parcela ? String(parcela.numero) : "1");
  const [total, setTotal] = useState(parcela ? String(parcela.total) : "2");
  const r = parcelaDaLinhaSchema.safeParse({ numero: numero(atual), total: numero(total) });
  const erros = r.success ? {} : Object.fromEntries(r.error.issues.map((i) => [i.path[0], i.message]));
  const campo = { inputMode: "numeric" as const, pattern: "[0-9]*", maxLength: 2, style: { fontFamily: tipografia.familiaMono, textAlign: "center" as const } };

  return (
    <FolhaInferior
      aberta
      titulo="Corrigir parcela"
      contexto={descricaoOriginal}
      onFechar={onFechar}
      onEnviar={() => r.success && onSalvar(r.data)}
      largura={420}
      acoes={
        <>
          <Button variant="outlined" onClick={() => onSalvar(null)}>
            Não é parcela
          </Button>
          <Button type="submit" variant="contained" disabled={!r.success}>
            Salvar
          </Button>
        </>
      }
    >
      <Box sx={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 2.5 }}>
        <TextField
          label="Parcela"
          value={atual}
          onChange={(e) => setAtual(e.target.value.replace(/\D/g, ""))}
          slotProps={{ htmlInput: campo }}
          error={Boolean(erros.numero)}
          helperText={erros.numero}
        />
        <TextField
          label="De"
          value={total}
          onChange={(e) => setTotal(e.target.value.replace(/\D/g, ""))}
          slotProps={{ htmlInput: campo }}
          error={Boolean(erros.total)}
          helperText={erros.total}
        />
      </Box>
      <Typography variant="body2" sx={{ color: "text.secondary" }} aria-live="polite">
        {r.success ? `Cria a compra em andamento: ${textoDaParcelaNova(mes, r.data)}.` : "A parcela vai de 1 até o total."}
      </Typography>
    </FolhaInferior>
  );
}
