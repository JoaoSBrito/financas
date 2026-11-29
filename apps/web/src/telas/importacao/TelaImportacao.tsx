"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import FormControlLabel from "@mui/material/FormControlLabel";
import Skeleton from "@mui/material/Skeleton";
import Switch from "@mui/material/Switch";
import Typography from "@mui/material/Typography";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  analisarExtrato,
  conciliar,
  faturaDaCompra,
  formatar,
  formatarDiaMes,
  montarImportacao,
  nomeDoMes,
  type Mes,
} from "@financas/core";
import { CabecalhoTela, ControleSegmentado, EstadoErro, EstadoVazio, estiloPainel, FolhaInferior, Rotulo, Valor } from "@financas/ui";
import { paleta, semantica } from "@financas/ui/tokens";
import { BotaoVoltar } from "@/componentes/BotaoVoltar";
import { useCartao, useCartoes } from "@/hooks/useCartoes";
import { useCategorias, useFaturasResumo } from "@/hooks/useGastos";
import { useContextoDaImportacao, useImportarFatura } from "@/hooks/useImportacao";
import { confirmadasDe } from "@/services/cartoes-mapeamento";
import { textoDoResultado } from "@/services/importacao-mapeamento";
import { useAvisos } from "@/stores/avisos";
import { useImportacao, type EdicaoSalva } from "@/stores/importacao";
import { FolhaImportar } from "./FolhaImportar";
import { FolhaParcela } from "./FolhaParcela";
import { LinhaRevisao } from "./LinhaRevisao";
import {
  aplicarEmMassa,
  decisoesDaRevisao,
  filtrarRevisao,
  resumirRevisao,
  type FiltroDaRevisao,
  type LinhaDaRevisao,
} from "./revisao";

export interface TelaImportacaoProps {
  cartaoId: string;
  mes: Mes;
}

export function TelaImportacao({ cartaoId, mes }: TelaImportacaoProps) {
  // O rascunho vem do sessionStorage: só existe no navegador, depois de montar.
  const [montado, setMontado] = useState(false);
  useEffect(() => setMontado(true), []);
  const rascunho = useImportacao((s) => s.rascunho);
  const voltarParaCartoes = `/cartoes?cartao=${cartaoId}&mes=${mes}`;

  if (!montado) return <Carregando />;
  if (!rascunho || rascunho.cartaoId !== cartaoId || rascunho.mes !== mes) {
    return (
      <>
        <CabecalhoTela titulo="Importar fatura" voltar={<BotaoVoltar href={voltarParaCartoes} rotulo="Voltar para cartões" />} />
        <EstadoVazio
          titulo="Nenhum arquivo em revisão"
          descricao="Escolha o CSV da fatura em Cartões, no botão “Importar CSV”."
          acao={
            <Button component={Link} href={voltarParaCartoes} variant="contained">
              Ir para Cartões
            </Button>
          }
        />
      </>
    );
  }
  return <Revisao cartaoId={cartaoId} mes={mes} />;
}

function Carregando() {
  return (
    <Box aria-busy="true" aria-label="Carregando" sx={{ display: "flex", flexDirection: "column", gap: 3 }}>
      <Skeleton variant="rounded" height={88} />
      <Skeleton variant="rounded" height={360} />
    </Box>
  );
}

function Revisao({ cartaoId, mes }: TelaImportacaoProps) {
  const router = useRouter();
  const rascunho = useImportacao((s) => s.rascunho)!;
  const editar = useImportacao((s) => s.editar);
  const editarVarias = useImportacao((s) => s.editarVarias);
  const definirRemoverSaldoInicial = useImportacao((s) => s.definirRemoverSaldoInicial);
  const descartar = useImportacao((s) => s.descartar);
  const mostrarAviso = useAvisos((s) => s.mostrar);

  const cartao = useCartao(cartaoId);
  const cartoes = useCartoes();
  const faturas = useFaturasResumo();
  const categorias = useCategorias();
  const contexto = useContextoDaImportacao(cartaoId, mes);
  const importar = useImportarFatura();

  const [filtro, setFiltro] = useState<FiltroDaRevisao>("todos");
  const [corrigindo, setCorrigindo] = useState<LinhaDaRevisao | null>(null);
  const [saindo, setSaindo] = useState(false);
  const [trocando, setTrocando] = useState(false);
  const [concluido, setConcluido] = useState(false);

  // Fechar a aba perde o rascunho: o navegador pergunta antes.
  useEffect(() => {
    if (concluido) return;
    const avisar = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", avisar);
    return () => window.removeEventListener("beforeunload", avisar);
  }, [concluido]);

  const analise = useMemo(
    () => analisarExtrato(rascunho.texto, rascunho.mapeamento ? { mapeamento: rascunho.mapeamento, temCabecalho: rascunho.temCabecalho } : {}),
    [rascunho.texto, rascunho.mapeamento, rascunho.temCabecalho],
  );
  const doCartao = useMemo(() => (faturas.data ?? []).filter((f) => f.cartaoId === cartaoId), [faturas.data, cartaoId]);
  const fatura = doCartao.find((f) => f.mes === mes);

  const linhas = useMemo(() => {
    if (!analise.ok || !contexto.data || !cartao.data) return [];
    const confirmadas = confirmadasDe(doCartao);
    const c = cartao.data;
    return conciliar({
      cartaoId,
      mesFatura: mes,
      linhas: analise.linhas,
      existentes: contexto.data.existentes,
      idsImportados: contexto.data.idsImportados,
      mesPelaData: (d) => faturaDaCompra(c, d, confirmadas).mes,
    });
  }, [analise, contexto.data, cartao.data, doCartao, cartaoId, mes]);

  const decisoes = useMemo(() => decisoesDaRevisao(linhas, rascunho.edicoes, contexto.data?.sugestoes ?? new Map()), [linhas, rascunho.edicoes, contexto.data]);
  const importacao = useMemo(() => montarImportacao(mes, decisoes), [mes, decisoes]);
  const onEditar = useCallback((id: string, e: EdicaoSalva) => editar(id, e), [editar]);

  if (concluido) return <Carregando />;
  if (cartao.isPending || faturas.isPending || categorias.isPending || contexto.isPending || cartoes.isPending) return <Carregando />;
  if (cartao.isError || faturas.isError || categorias.isError || contexto.isError || cartoes.isError || !cartao.data) {
    return (
      <EstadoErro
        mensagem="Não foi possível carregar a fatura para a revisão."
        onTentarNovamente={() => {
          void contexto.refetch();
          void faturas.refetch();
        }}
      />
    );
  }

  const saldoInicial = contexto.data.saldoInicial;
  const resumo = resumirRevisao({ linhas: decisoes, importacao, totalDaFatura: fatura?.total ?? 0, saldoInicial, removerSaldoInicial: rascunho.removerSaldoInicial });
  const visiveis = filtrarRevisao(decisoes, filtro);
  const contar = (f: FiltroDaRevisao) => filtrarRevisao(decisoes, f).length;
  const nada = resumo.aImportar === 0 && resumo.aConferir === 0;
  const bloqueio = !fatura ? "A fatura de destino não existe mais. Escolha o arquivo de novo." : fatura.pagaEm ? "Esta fatura está paga. Desmarque o pagamento em Cartões para importar." : null;

  function confirmar() {
    if (resumo.comErro) {
      setFiltro("atencao");
      return;
    }
    importar.mutate(
      { cartaoId, mes, importacao, removerSaldoInicial: rascunho.removerSaldoInicial && saldoInicial !== null },
      {
        onSuccess: (r) => {
          setConcluido(true);
          mostrarAviso(textoDoResultado(r));
          router.push(`/cartoes?cartao=${cartaoId}&mes=${mes}`);
          descartar();
        },
      },
    );
  }

  const textoBotao = importar.isPending
    ? "Importando…"
    : resumo.aImportar
      ? `Importar ${resumo.aImportar} ${resumo.aImportar === 1 ? "lançamento" : "lançamentos"}`
      : resumo.aConferir
        ? `Conferir ${resumo.aConferir} ${resumo.aConferir === 1 ? "lançamento" : "lançamentos"}`
        : "Nada para importar";

  const celula = (rotulo: string, conteudo: ReactNode, borda: object = {}) => (
    <Box sx={{ p: "10px 16px", display: "flex", flexDirection: "column", gap: 0.5, ...borda }}>
      <Rotulo>{rotulo}</Rotulo>
      <Box sx={{ fontSize: 18 }}>{conteudo}</Box>
    </Box>
  );
  const divisor = `1px solid ${paleta.divisor}`;

  return (
    <>
      <CabecalhoTela
        titulo={`Importar fatura · ${cartao.data.nome}`}
        voltar={<BotaoVoltar rotulo="Sair da importação" onClick={() => setSaindo(true)} />}
        acao={
          <Button variant="outlined" onClick={() => setTrocando(true)} sx={{ flexShrink: 0 }}>
            Trocar arquivo
          </Button>
        }
      />
      <Rotulo component="p" sx={{ mt: { xs: -2, sm: -3 }, mb: 3 }}>
        Fatura de {nomeDoMes(mes, false)}
        {fatura ? ` · fecha ${formatarDiaMes(fatura.fechamento)} · vence ${formatarDiaMes(fatura.vencimento)}` : ""} · {rascunho.nomeArquivo}
      </Rotulo>

      {!analise.ok ? (
        <EstadoErro mensagem={analise.mensagem} descricao="Troque o arquivo ou escolha as colunas de novo." />
      ) : (
        <Box sx={{ display: "flex", flexDirection: "column", gap: 3, pb: { xs: 2, md: 0 } }}>
          {bloqueio && <Alert severity="error">{bloqueio}</Alert>}

          <Box component="section" aria-label="Resumo da importação" sx={{ ...estiloPainel, display: "grid", gridTemplateColumns: { xs: "repeat(2, minmax(0, 1fr))", md: "repeat(4, minmax(0, 1fr))" } }}>
            {celula(
              "A importar",
              <>
                <Box component="span" sx={{ fontFamily: "inherit" }}>
                  {resumo.aImportar} ·{" "}
                </Box>
                <Valor valor={resumo.valorAImportar} semSimbolo sx={{ font: "inherit" }} />
              </>,
              { borderRight: divisor, borderBottom: { xs: divisor, md: "none" } },
            )}
            {celula("Já no app", resumo.aConferir, { borderRight: { md: divisor }, borderBottom: { xs: divisor, md: "none" } })}
            {celula("Recusados", resumo.recusados, { borderRight: divisor })}
            {celula("Fatura passa a", <Valor valor={resumo.faturaPassaA} semSimbolo sx={{ font: "inherit" }} />)}
          </Box>

          <Box sx={{ display: "flex", flexDirection: { xs: "column", md: "row" }, justifyContent: "space-between", alignItems: { md: "center" }, gap: 2 }}>
            {/* No celular os quatro filtros não cabem: o controle rola na horizontal. */}
            <Box sx={{ width: { xs: "calc(100% + 32px)", md: 520 }, mx: { xs: -4, md: 0 }, px: { xs: 4, md: 0 }, overflowX: "auto" }}>
              <Box sx={{ minWidth: { xs: 440, md: 0 } }}>
              <ControleSegmentado
                rotulo="Mostrar"
                valor={filtro}
                onChange={setFiltro}
                opcoes={[
                  { valor: "todos", rotulo: `Todos ${decisoes.length}` },
                  { valor: "parcelas", rotulo: `Parcelas ${contar("parcelas")}` },
                  { valor: "atencao", rotulo: `Atenção ${contar("atencao")}` },
                  { valor: "recusados", rotulo: `Recusados ${contar("recusados")}` },
                ]}
              />
              </Box>
            </Box>
            <Box sx={{ display: "flex", gap: 2 }}>
              <Button variant="outlined" onClick={() => editarVarias(aplicarEmMassa(decisoes, "aceitar"))} sx={{ flex: { xs: 1, md: "none" } }}>
                Aceitar todos
              </Button>
              <Button variant="outlined" onClick={() => editarVarias(aplicarEmMassa(decisoes, "recusar"))} sx={{ flex: { xs: 1, md: "none" } }}>
                Recusar todos
              </Button>
            </Box>
          </Box>

          <Box component="section" aria-label="Lançamentos do arquivo" sx={{ ...estiloPainel, overflow: "hidden", "& > [role=group]:first-of-type": { borderTop: "none" } }}>
            {visiveis.length === 0 ? (
              <Typography variant="body2" sx={{ color: "text.secondary", p: 4 }}>
                Nenhuma linha neste filtro.
              </Typography>
            ) : (
              visiveis.map((d) => (
                <LinhaRevisao key={d.linha.idExterno} d={d} mes={mes} categorias={categorias.data} onEditar={onEditar} onCorrigirParcela={setCorrigindo} />
              ))
            )}
          </Box>

          {analise.erros.length > 0 && (
            <Box component="section" aria-label="Linhas não lidas" sx={{ p: "10px 16px", borderRadius: "8px", bgcolor: semantica.estouro.fundo, color: semantica.estouro.texto, fontSize: 13 }}>
              {analise.erros.length === 1 ? "1 linha não foi lida: " : `${analise.erros.length} linhas não foram lidas: `}
              {analise.erros
                .slice(0, 5)
                .map((e) => `linha ${e.linha}, ${e.motivo}`)
                .join("; ")}
              {analise.erros.length > 5 ? "; …" : "."}
            </Box>
          )}

          {saldoInicial !== null && (
            <Box component="section" aria-label="Saldo inicial da fatura" sx={{ p: "10px 16px", borderRadius: "8px", bgcolor: semantica.atencao.fundo, color: semantica.atencao.texto, display: "flex", flexDirection: "column", gap: 1 }}>
              <Typography variant="body2" sx={{ color: "inherit" }}>
                Esta fatura tem saldo inicial de {formatar(saldoInicial)} (Primeiros passos). Com os gastos importados um a um, ele contaria duas vezes.
              </Typography>
              <FormControlLabel
                control={<Switch checked={rascunho.removerSaldoInicial} onChange={(e) => definirRemoverSaldoInicial(e.target.checked)} />}
                label="Remover o saldo inicial ao importar"
                sx={{ m: 0, gap: 1 }}
              />
            </Box>
          )}

          {analise.sinalInvertido && (
            <Alert severity="info">Os valores vieram negativos e foram invertidos: gastos ficaram positivos e créditos, negativos.</Alert>
          )}

          {importar.error && <Alert severity="error">{importar.error.message}</Alert>}

          {/* No celular, a confirmação fica presa ao rodapé, logo acima da barra inferior. */}
          <Box
            sx={{
              position: { xs: "sticky", md: "static" },
              bottom: "var(--altura-barra-inferior, 0px)",
              zIndex: 1,
              bgcolor: { xs: paleta.fundo, md: "transparent" },
              py: { xs: 2, md: 0 },
              display: "flex",
              flexDirection: { xs: "column", md: "row" },
              justifyContent: "space-between",
              alignItems: { md: "center" },
              gap: 2,
            }}
          >
            <Rotulo>
              {resumo.comErro ? `${resumo.comErro} ${resumo.comErro === 1 ? "linha precisa" : "linhas precisam"} de ajuste` : "Nada é gravado até você confirmar"}
            </Rotulo>
            <Button variant="contained" size="large" onClick={confirmar} disabled={nada || Boolean(bloqueio) || importar.isPending} sx={{ minWidth: { md: 260 } }}>
              {textoBotao}
            </Button>
          </Box>
        </Box>
      )}

      {corrigindo && (
        <FolhaParcela
          descricaoOriginal={corrigindo.linha.descricaoOriginal}
          mes={mes}
          parcela={corrigindo.parcela}
          onFechar={() => setCorrigindo(null)}
          onSalvar={(parcela) => {
            editar(corrigindo.linha.idExterno, { parcela });
            setCorrigindo(null);
          }}
        />
      )}

      {saindo && (
        <FolhaInferior
          aberta
          titulo="Sair da importação?"
          onFechar={() => setSaindo(false)}
          largura={440}
          acoes={
            <>
              <Button
                variant="outlined"
                color="error"
                onClick={() => {
                  setConcluido(true);
                  router.push(`/cartoes?cartao=${cartaoId}&mes=${mes}`);
                  descartar();
                }}
              >
                Descartar arquivo
              </Button>
              <Button
                variant="contained"
                onClick={() => {
                  setConcluido(true);
                  router.push(`/cartoes?cartao=${cartaoId}&mes=${mes}`);
                }}
              >
                Continuar depois
              </Button>
            </>
          }
        >
          <Typography variant="body2">Nada foi gravado. A revisão fica guardada nesta aba e você pode continuar pelo aviso em Cartões.</Typography>
        </FolhaInferior>
      )}

      {trocando && cartoes.data && faturas.data && (
        <FolhaImportar cartoes={cartoes.data} faturas={faturas.data} cartaoId={cartaoId} mes={mes} onFechar={() => setTrocando(false)} />
      )}
    </>
  );
}
