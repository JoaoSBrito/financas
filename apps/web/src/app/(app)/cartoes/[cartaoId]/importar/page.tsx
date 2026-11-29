import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { mesSchema } from "@financas/core";
import { TelaImportacao } from "@/telas/importacao/TelaImportacao";

export const metadata: Metadata = { title: "Importar fatura" };

export default async function Pagina({
  params,
  searchParams,
}: {
  params: Promise<{ cartaoId: string }>;
  searchParams: Promise<{ mes?: string | string[] }>;
}) {
  const { cartaoId } = await params;
  const { mes } = await searchParams;
  if (!z.uuid().safeParse(cartaoId).success || typeof mes !== "string" || !mesSchema.safeParse(mes).success) notFound();
  return <TelaImportacao cartaoId={cartaoId} mes={mes} />;
}
