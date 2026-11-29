"use client";

import UploadFileRounded from "@mui/icons-material/UploadFileRounded";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import ButtonBase from "@mui/material/ButtonBase";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import MenuItem from "@mui/material/MenuItem";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import {
  analisarExtrato,
  decodificarArquivo,
  faturaDaCompra,
  formatarDiaMes,
  hojeEmSaoPaulo,
  nomeDoMes,
  somarMeses,
  type Encoding,
  type MapeamentoColunas,
  type Mes,
  type ResultadoDaAnalise,
} from "@financas/core";
import { estiloMono, FolhaInferior, Rotulo } from "@financas/ui";
import { paleta } from "@financas/ui/tokens";
import { confirmadasDe, type CartaoCompleto, type FaturaResumo } from "@/services/cartoes-mapeamento";
import { useImportacao } from "@/stores/importacao";

const FORMATOS = { xp: "XP detectado", nubank: "Nubank detectado", generico: "Colunas reconhecidas" } as const;

interface Arquivo {
  nome: string;
  texto: string;
  encoding: Encoding;
}

/** Faturas que podem receber a importação: não pagas, das 6 anteriores até a seguinte à aberta. */
export function faturasDeDestino(cartao: CartaoCompleto, faturas: FaturaResumo[], hoje: string): { opcoes: FaturaResumo[]; aberta: Mes } {
  const doCartao = faturas.filter((f) => f.cartaoId === cartao.id);
  const aberta = faturaDaCompra(cartao, hoje, confirmadasDe(doCartao)).mes;
  const opcoes = doCartao
    .filter((f) => !f.pagaEm && f.mes >= somarMeses(aberta, -6) && f.mes <= somarMeses(aberta, 1))
    .sort((a, b) => b.mes.localeCompare(a.mes));
  return { opcoes, aberta };
}

/** Lê os bytes do arquivo (com FileReader quando o navegador não tem Blob.arrayBuffer). */
async function lerBytes(arquivo: File): Promise<Uint8Array> {
  if (typeof arquivo.arrayBuffer === "function") return new Uint8Array(await arquivo.arrayBuffer());
  return new Promise((resolve, reject) => {
    const leitor = new FileReader();
    leitor.onload = () => resolve(new Uint8Array(leitor.result as ArrayBuffer));
    leitor.onerror = () => reject(leitor.error);
    leitor.readAsArrayBuffer(arquivo);
  });
}

export interface FolhaImportarProps {
  cartoes: CartaoCompleto[];
  faturas: FaturaResumo[];
  cartaoId: string;
  /** Fatura escolhida em Cartões (usada se puder receber a importação). */
  mes: Mes;
  onFechar: () => void;
}

/** Passo 1: escolher o arquivo e confirmar o cartão e a fatura de destino. */
export function FolhaImportar({ cartoes, faturas, cartaoId: cartaoInicial, mes: mesInicial, onFechar }: FolhaImportarProps) {
  const router = useRouter();
  const iniciar = useImportacao((s) => s.iniciar);
  const entrada = useRef<HTMLInputElement>(null);
  const idEntrada = useId();
  const hoje = hojeEmSaoPaulo();

  const [cartaoId, setCartaoId] = useState(cartaoInicial);
  const cartao = cartoes.find((c) => c.id === cartaoId) ?? cartoes[0]!;
  const { opcoes, aberta } = faturasDeDestino(cartao, faturas, hoje);
  const padrao = opcoes.some((f) => f.mes === mesInicial) ? mesInicial : (opcoes.find((f) => f.mes < aberta)?.mes ?? opcoes[0]?.mes ?? aberta);
  const [mesEscolhido, setMes] = useState<Mes | null>(null);
  const mes = mesEscolhido && opcoes.some((f) => f.mes === mesEscolhido) ? mesEscolhido : padrao;

  const [arquivo, setArquivo] = useState<Arquivo | null>(null);
  const [erroLeitura, setErroLeitura] = useState<string | null>(null);
  const [mapeamento, setMapeamento] = useState<Partial<MapeamentoColunas>>({});
  const [temCabecalho, setTemCabecalho] = useState(true);

  const mapeamentoCompleto =
    mapeamento.data !== undefined && mapeamento.descricao !== undefined && mapeamento.valor !== undefined ? (mapeamento as MapeamentoColunas) : undefined;
  const automatica: ResultadoDaAnalise | null = arquivo ? analisarExtrato(arquivo.texto) : null;
  const precisaMapear = automatica !== null && !automatica.ok && automatica.motivo === "colunas";
  const analise: ResultadoDaAnalise | null =
    precisaMapear && mapeamentoCompleto ? analisarExtrato(arquivo!.texto, { mapeamento: mapeamentoCompleto, temCabecalho }) : automatica;

  async function escolher(f: File | undefined) {
    if (!f) return;
    setErroLeitura(null);
    setMapeamento({});
    try {
      const { texto, encoding } = decodificarArquivo(await lerBytes(f));
      setArquivo({ nome: f.name, texto, encoding });
    } catch {
      setArquivo(null);
      setErroLeitura("Não foi possível ler o arquivo. Exporte de novo em CSV e tente outra vez.");
    }
  }

  function revisar() {
    if (!arquivo || !analise?.ok) return;
    iniciar({
      cartaoId: cartao.id,
      mes,
      nomeArquivo: arquivo.nome,
      encoding: arquivo.encoding,
      texto: arquivo.texto,
      ...(precisaMapear ? { mapeamento: mapeamentoCompleto, temCabecalho } : {}),
    });
    router.push(`/cartoes/${cartao.id}/importar?mes=${mes}`);
  }

  const amostra = automatica && !automatica.ok ? automatica.amostra : [];
  const colunas = (amostra[0] ?? []).map((c, i) => ({ valor: i, rotulo: `Coluna ${i + 1}${c ? `: ${c.slice(0, 24)}` : ""}` }));
  const campoColuna = (chave: keyof MapeamentoColunas, rotulo: string, opcional = false) => (
    <TextField
      select
      label={rotulo}
      value={mapeamento[chave] ?? ""}
      onChange={(e) => setMapeamento((m) => ({ ...m, [chave]: e.target.value === "" ? undefined : Number(e.target.value) }))}
    >
      {opcional && <MenuItem value="">Não tem</MenuItem>}
      {colunas.map((c) => (
        <MenuItem key={c.valor} value={c.valor}>
          {c.rotulo}
        </MenuItem>
      ))}
    </TextField>
  );

  return (
    <FolhaInferior
      aberta
      titulo="Importar fatura"
      contexto="CSV exportado do app ou do site do banco"
      onFechar={onFechar}
      onEnviar={revisar}
      largura={560}
      acoes={
        <>
          <Button variant="outlined" onClick={onFechar}>
            Cancelar
          </Button>
          <Button type="submit" variant="contained" disabled={!analise?.ok || analise.linhas.length === 0 || opcoes.length === 0}>
            Revisar lançamentos
          </Button>
        </>
      }
    >
      <input
        ref={entrada}
        id={idEntrada}
        type="file"
        accept=".csv,text/csv,text/plain"
        hidden
        onChange={(e) => {
          void escolher(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <ButtonBase
        onClick={() => entrada.current?.click()}
        aria-label={arquivo ? `Arquivo escolhido: ${arquivo.nome}. Trocar arquivo` : "Escolher arquivo CSV"}
        sx={{ border: `1px dashed ${paleta.bordaControle}`, borderRadius: "8px", p: 4, display: "flex", flexDirection: "column", gap: 1, textAlign: "center" }}
      >
        <UploadFileRounded aria-hidden />
        <Typography sx={{ fontSize: 15 }}>{arquivo ? arquivo.nome : "Escolher arquivo CSV"}</Typography>
        {analise?.ok ? (
          <Rotulo>
            {FORMATOS[analise.formato]} · separador {analise.separador === "\t" ? "tab" : analise.separador} · {arquivo!.encoding === "latin1" ? "Latin-1" : "UTF-8"} ·{" "}
            {analise.linhas.length} {analise.linhas.length === 1 ? "lançamento" : "lançamentos"}
            {analise.erros.length ? ` · ${analise.erros.length} com problema` : ""}
          </Rotulo>
        ) : (
          !arquivo && <Rotulo>Separador ; ou , · UTF-8 ou Latin-1</Rotulo>
        )}
      </ButtonBase>

      {erroLeitura && <Alert severity="error">{erroLeitura}</Alert>}
      {automatica && !automatica.ok && automatica.motivo !== "colunas" && <Alert severity="error">{automatica.mensagem}</Alert>}
      {analise?.ok && analise.linhas.length === 0 && <Alert severity="warning">Nenhum lançamento foi lido do arquivo. Confira as colunas escolhidas.</Alert>}

      {precisaMapear && (
        <Box component="section" aria-label="Colunas do arquivo" sx={{ display: "flex", flexDirection: "column", gap: 2.5 }}>
          <Typography variant="body2" sx={{ color: "text.secondary" }}>
            Não reconhecemos as colunas. Indique onde estão a data, a descrição e o valor.
          </Typography>
          <Box sx={{ ...estiloMono, fontSize: 11, color: "text.secondary", overflowX: "auto", whiteSpace: "pre", border: `1px solid ${paleta.divisor}`, borderRadius: "8px", p: 2 }}>
            {amostra.slice(0, 3).map((l) => l.join("  |  ")).join("\n")}
          </Box>
          <Box sx={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 2.5 }}>
            {campoColuna("data", "Data")}
            {campoColuna("descricao", "Descrição")}
            {campoColuna("valor", "Valor")}
            {campoColuna("parcela", "Parcela (opcional)", true)}
          </Box>
          <FormControlLabel control={<Checkbox checked={temCabecalho} onChange={(e) => setTemCabecalho(e.target.checked)} />} label="A primeira linha é o cabeçalho" />
        </Box>
      )}

      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "minmax(0, 1fr)", sm: "repeat(2, minmax(0, 1fr))" }, gap: 2.5 }}>
        <TextField select label="Cartão" value={cartao.id} onChange={(e) => setCartaoId(e.target.value)}>
          {cartoes.map((c) => (
            <MenuItem key={c.id} value={c.id}>
              {c.nome}
            </MenuItem>
          ))}
        </TextField>
        <TextField select label="Fatura de destino" value={opcoes.length ? mes : ""} onChange={(e) => setMes(e.target.value)} disabled={opcoes.length === 0}>
          {opcoes.map((f) => (
            <MenuItem key={f.mes} value={f.mes}>
              {`${nomeDoMes(f.mes, false).replace(/^./, (c) => c.toUpperCase())} · fecha ${formatarDiaMes(f.fechamento)} · ${f.mes === aberta ? "aberta" : f.mes > aberta ? "futura" : "fechada"}`}
            </MenuItem>
          ))}
        </TextField>
      </Box>
      {opcoes.length === 0 && <Alert severity="info">Este cartão não tem fatura em aberto para receber a importação.</Alert>}
    </FolhaInferior>
  );
}
