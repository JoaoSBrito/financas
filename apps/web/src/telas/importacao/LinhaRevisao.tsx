"use client";

import CheckRounded from "@mui/icons-material/CheckRounded";
import PriorityHighRounded from "@mui/icons-material/PriorityHighRounded";
import RemoveRounded from "@mui/icons-material/RemoveRounded";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { memo } from "react";
import { formatar, formatarDiaMes, type EstadoDaLinha, type Mes } from "@financas/core";
import { ControleSegmentado, estiloMono, Rotulo, SeletorCategoria, Valor } from "@financas/ui";
import { paleta, semantica } from "@financas/ui/tokens";
import type { Categoria } from "@/services/categorias";
import type { EdicaoSalva } from "@/stores/importacao";
import { acoesPossiveis, erroDaLinha, textoDaParcelaNova, type LinhaDaRevisao } from "./revisao";

const SELO: Partial<Record<EstadoDaLinha, { texto: string; cor: string; fundo?: string; borda?: string }>> = {
  parcela_nova: { texto: "Parcela nova", cor: semantica.confirmado.texto, fundo: semantica.confirmado.fundo },
  ja_no_app: { texto: "Já no app", cor: paleta.textoSecundario, borda: `1px solid ${paleta.bordaControle}` },
  possivel_duplicado: { texto: "Possível duplicado", cor: semantica.atencao.texto, fundo: semantica.atencao.fundo },
  ja_importado: { texto: "Já importado", cor: paleta.textoSecundario, borda: `1px dashed ${paleta.bordaControle}` },
  credito: { texto: "Crédito", cor: semantica.confirmado.texto, fundo: semantica.confirmado.fundo },
  fica_de_fora: { texto: "Fica de fora", cor: paleta.textoSecundario, borda: `1px dashed ${paleta.bordaControle}` },
};

const FILETE: Partial<Record<EstadoDaLinha, string>> = {
  parcela_nova: paleta.acao,
  possivel_duplicado: semantica.atencao.texto,
};

function Selo({ estado }: { estado: EstadoDaLinha }) {
  const s = SELO[estado];
  if (!s) return null;
  return (
    <Box
      component="span"
      sx={{ ...estiloMono, fontSize: 10, textTransform: "uppercase", letterSpacing: "0.04em", borderRadius: "4px", px: 1.5, py: 0.25, whiteSpace: "nowrap", color: s.cor, bgcolor: s.fundo ?? "transparent", border: s.borda ?? "none" }}
    >
      {s.texto}
    </Box>
  );
}

const nota = { ...estiloMono, fontSize: 11, color: "text.secondary", textTransform: "uppercase", letterSpacing: "0.04em" } as const;

export interface LinhaRevisaoProps {
  d: LinhaDaRevisao;
  mes: Mes;
  categorias: Categoria[];
  onEditar: (idExterno: string, edicao: EdicaoSalva) => void;
  onCorrigirParcela: (d: LinhaDaRevisao) => void;
}

/** Uma linha do arquivo na revisão: aceitar/recusar, descrição, categoria e parcela. */
export const LinhaRevisao = memo(function LinhaRevisao({ d, mes, categorias, onEditar, onCorrigirParcela }: LinhaRevisaoProps) {
  const l = d.linha;
  const id = l.idExterno;
  const acoes = acoesPossiveis(l.estado);
  const importando = d.acao === "importar";
  const ignorada = d.acao === "ignorar";
  const erro = erroDaLinha(d);
  const nome = l.descricaoOriginal;

  const controle =
    l.estado === "possivel_duplicado" ? (
      <PriorityHighRounded aria-hidden sx={{ color: semantica.atencao.texto, fontSize: 20 }} />
    ) : acoes.length > 1 ? (
      <Checkbox
        checked={!ignorada}
        onChange={(e) => onEditar(id, { acao: e.target.checked ? acoes[0] : "ignorar" })}
        slotProps={{ input: { "aria-label": `${acoes[0] === "conferir" ? "Conferir" : "Importar"} ${nome}` } }}
        sx={{ m: -1 }}
      />
    ) : l.estado === "ja_importado" ? (
      <CheckRounded aria-hidden sx={{ color: "text.secondary", fontSize: 18 }} />
    ) : (
      <RemoveRounded aria-hidden sx={{ color: "text.secondary", fontSize: 18 }} />
    );

  const podeParcelar = importando && l.valor > 0;
  const textoParcela = d.parcela ? `${String(d.parcela.numero).padStart(2, "0")} de ${d.parcela.total}` : "à vista";

  return (
    <Box
      role="group"
      aria-label={`Linha ${l.linha}: ${nome}`}
      sx={{
        display: "grid",
        gridTemplateColumns: { xs: "32px minmax(0, 1fr) auto", md: "32px 52px minmax(0, 1fr) 200px 112px" },
        gridTemplateAreas: { xs: '"ctl data valor" ". main main" ". cat cat"', md: '"ctl data main cat valor"' },
        columnGap: 2.5,
        rowGap: 1.5,
        alignItems: { xs: "center", md: "start" },
        py: 3,
        pl: 3,
        pr: 4,
        borderTop: `1px solid ${paleta.divisor}`,
        borderLeft: `3px solid ${FILETE[l.estado] && !ignorada ? FILETE[l.estado] : "transparent"}`,
        opacity: ignorada ? 0.7 : 1,
      }}
    >
      <Box sx={{ gridArea: "ctl", display: "flex", justifyContent: "center", pt: { md: 1 } }}>{controle}</Box>
      <Box component="span" sx={{ gridArea: "data", ...estiloMono, fontSize: 12, color: "text.secondary", pt: { md: 1.5 } }}>
        {formatarDiaMes(l.data)}
      </Box>

      <Box sx={{ gridArea: "main", minWidth: 0, display: "flex", flexDirection: "column", gap: 1 }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 2, flexWrap: "wrap" }}>
          {importando ? (
            <TextField
              size="small"
              value={d.descricao}
              onChange={(e) => onEditar(id, { descricao: e.target.value })}
              error={Boolean(erro)}
              helperText={erro}
              slotProps={{ htmlInput: { "aria-label": `Descrição de ${nome}`, maxLength: 80 } }}
              sx={{ flex: "1 1 200px", minWidth: 0, maxWidth: 360 }}
            />
          ) : (
            <Typography sx={{ fontSize: 15, minWidth: 0, overflowWrap: "anywhere" }}>{d.acao === "conferir" && l.vinculo ? l.vinculo.descricao : nome}</Typography>
          )}
          <Selo estado={l.estado} />
        </Box>

        <Box sx={{ ...nota, display: "flex", flexWrap: "wrap", gap: 1, alignItems: "center" }}>
          <span>CSV: {nome}</span>
          {l.valor > 0 && (
            <>
              <span aria-hidden>·</span>
              {podeParcelar ? (
                <ButtonBase
                  onClick={() => onCorrigirParcela(d)}
                  aria-label={`Corrigir parcela de ${nome} (${textoParcela})`}
                  sx={{ ...nota, color: "text.primary", borderBottom: `1px dashed ${paleta.bordaControle}`, minHeight: 24 }}
                >
                  {textoParcela}
                </ButtonBase>
              ) : (
                <span>{textoParcela}</span>
              )}
            </>
          )}
        </Box>

        {importando && d.parcela && l.valor > 0 && <Box sx={nota}>Cria a compra: {textoDaParcelaNova(mes, d.parcela)}</Box>}

        {l.estado === "ja_no_app" && l.vinculo && (
          <Box sx={{ display: "flex", flexDirection: "column", gap: 0.5 }}>
            <Box sx={nota}>
              Parcela {l.vinculo.numero} de {l.vinculo.totalParcelas} já lançada · {d.acao === "conferir" ? "será marcada como conferida" : "fica como está"}
            </Box>
            {l.vinculo.diferenca !== 0 && (
              <FormControlLabel
                control={<Switch size="small" checked={Boolean(d.usarValorDoBanco)} disabled={ignorada} onChange={(e) => onEditar(id, { usarValorDoBanco: e.target.checked })} />}
                label={`Usar o valor do banco: ${formatar(l.valor)} (no app: ${formatar(l.vinculo.valor)})`}
                sx={{ m: 0, gap: 1, "& .MuiFormControlLabel-label": { fontSize: 13, color: semantica.atencao.texto } }}
              />
            )}
          </Box>
        )}

        {l.estado === "possivel_duplicado" && l.vinculo && (
          <Box sx={{ display: "flex", flexDirection: "column", gap: 1.5 }}>
            <Typography variant="body2" sx={{ color: semantica.atencao.texto }}>
              {l.parcela
                ? `Parece a compra “${l.vinculo.descricao}”, lançada como parcela ${l.vinculo.numero} de ${l.vinculo.totalParcelas}.`
                : `Igual a “${l.vinculo.descricao}”, já lançado no app com o mesmo valor.`}
            </Typography>
            <Box sx={{ maxWidth: 420 }}>
              <ControleSegmentado
                rotulo={`O que fazer com ${nome}`}
                valor={d.acao}
                onChange={(acao) => onEditar(id, { acao })}
                opcoes={[
                  { valor: "ignorar", rotulo: "Ignorar" },
                  { valor: "conferir", rotulo: "Vincular" },
                  { valor: "importar", rotulo: "Importar" },
                ]}
              />
            </Box>
          </Box>
        )}

        {l.estado === "ja_importado" && <Box sx={nota}>Entrou numa importação anterior</Box>}
        {l.estado === "fica_de_fora" && <Box sx={nota}>Pagamento da fatura · registre em “Marcar como paga”</Box>}
        {l.foraDoCiclo && importando && (
          <Box sx={{ ...nota, color: semantica.atencao.texto }}>Pela data, cairia em outra fatura (confira o fechamento)</Box>
        )}
        {l.repetidaNoArquivo && l.estado !== "fica_de_fora" && <Box sx={{ ...nota, color: semantica.atencao.texto }}>Aparece mais de uma vez no arquivo</Box>}
      </Box>

      <Box sx={{ gridArea: "cat", minWidth: 0 }}>
        {importando && (
          <Box sx={{ display: "flex", flexDirection: "column", gap: 0.5 }}>
            <SeletorCategoria opcoes={categorias} valor={d.categoriaId} onChange={(categoriaId) => onEditar(id, { categoriaId })} />
            {d.categoriaSugerida && <Rotulo>Lembrada da última importação</Rotulo>}
          </Box>
        )}
      </Box>

      <Box sx={{ gridArea: "valor", textAlign: "right", pt: { md: 1.5 } }}>
        {l.valor < 0 ? (
          <Valor valor={-l.valor} sinal="sempre" semSimbolo sx={{ fontSize: 14, color: l.estado === "credito" ? semantica.receita.texto : "text.secondary" }} />
        ) : (
          <Valor valor={l.valor} semSimbolo sx={{ fontSize: 14 }} />
        )}
      </Box>
    </Box>
  );
});
