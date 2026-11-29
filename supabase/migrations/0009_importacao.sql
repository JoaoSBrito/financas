-- Importação da fatura por CSV.
--
-- 1. Descrição original do banco (para reconhecer a compra e sugerir a categoria depois).
-- 2. Crédito/estorno: única compra com valor negativo, sempre à vista.
-- 3. importar_fatura: grava tudo o que foi aceito na revisão numa única transação.

alter table public.compras
  add column descricao_original text
    check (descricao_original is null or char_length(descricao_original) between 1 and 200);

alter table public.compras drop constraint compras_origem_check;
alter table public.compras add constraint compras_origem_check
  check (origem in ('app', 'anterior_ao_app', 'saldo_inicial', 'importada', 'recorrente', 'credito'));

alter table public.compras drop constraint compras_valor_total_check;
alter table public.compras add constraint compras_valor_total_check
  check (case when origem = 'credito' then valor_total < 0 and total_parcelas = 1 else valor_total > 0 end);

-- O sinal da parcela acompanha o da compra (garantido pela soma em importar_fatura e registrar_compra).
alter table public.parcelas drop constraint parcelas_valor_check;
alter table public.parcelas add constraint parcelas_valor_check check (valor <> 0);

-- Sugestão de categoria: busca as compras importadas por descrição original.
create index compras_descricao_original_idx on public.compras (user_id, descricao_original)
  where descricao_original is not null;

-- Grava a revisão da importação de uma fatura:
--   p_compras:      [{ id_externo, descricao, descricao_original, categoria_id, data_compra,
--                      valor_total, origem, parcelas: [{ numero, mes, valor, historico }] }]
--   p_conferencias: [{ parcela_id, novo_valor }]  (novo_valor nulo = mantém o valor do app)
--   p_remover_saldo_inicial: apaga o saldo inicial da fatura (os gastos chegam um a um).
-- Tudo ou nada: qualquer erro desfaz a importação inteira.
create function public.importar_fatura(
  p_cartao_id uuid,
  p_mes date,
  p_compras jsonb,
  p_conferencias jsonb,
  p_remover_saldo_inicial boolean
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_fatura uuid;
  v_paga date;
  v_compra jsonb;
  v_id uuid;
  v_parcelas integer;
  v_soma bigint;
  v_inseridas integer;
  v_conferidas integer := 0;
  v_saldo integer := 0;
  v_conf jsonb;
  v_valor_antigo bigint;
  v_compra_da_parcela uuid;
begin
  select f.id, f.paga_em into v_fatura, v_paga
  from public.faturas f
  where f.cartao_id = p_cartao_id and f.mes = p_mes;
  if v_fatura is null then
    raise exception 'A fatura de destino não existe' using errcode = 'P0002';
  end if;
  if v_paga is not null then
    raise exception 'Esta fatura já está paga. Desmarque o pagamento antes de importar' using errcode = 'P0001';
  end if;

  if p_remover_saldo_inicial then
    delete from public.compras c
    where c.cartao_id = p_cartao_id
      and c.origem = 'saldo_inicial'
      and exists (select 1 from public.parcelas p where p.compra_id = c.id and p.fatura_id = v_fatura);
    get diagnostics v_saldo = row_count;
  end if;

  for v_conf in select * from jsonb_array_elements(coalesce(p_conferencias, '[]'::jsonb)) loop
    select p.valor, p.compra_id into v_valor_antigo, v_compra_da_parcela
    from public.parcelas p
    where p.id = (v_conf ->> 'parcela_id')::uuid and p.fatura_id = v_fatura;
    if v_compra_da_parcela is null then
      raise exception 'Um lançamento a conferir não está nesta fatura' using errcode = 'P0002';
    end if;
    update public.parcelas
       set conferida = true,
           valor = coalesce((v_conf ->> 'novo_valor')::bigint, valor)
     where id = (v_conf ->> 'parcela_id')::uuid;
    -- Com o valor do banco, a compra acompanha a diferença (o total é a soma das parcelas).
    if v_conf ->> 'novo_valor' is not null then
      update public.compras
         set valor_total = valor_total + ((v_conf ->> 'novo_valor')::bigint - v_valor_antigo)
       where id = v_compra_da_parcela;
    end if;
    v_conferidas := v_conferidas + 1;
  end loop;

  for v_compra in select * from jsonb_array_elements(coalesce(p_compras, '[]'::jsonb)) loop
    v_parcelas := jsonb_array_length(v_compra -> 'parcelas');
    select coalesce(sum((x ->> 'valor')::bigint), 0) into v_soma from jsonb_array_elements(v_compra -> 'parcelas') x;
    if v_soma <> (v_compra ->> 'valor_total')::bigint then
      raise exception 'A soma das parcelas de "%" não bate com o total', v_compra ->> 'descricao' using errcode = '22023';
    end if;

    begin
      insert into public.compras (
        cartao_id, categoria_id, descricao, descricao_original, data_compra,
        valor_total, total_parcelas, origem, id_externo
      )
      values (
        p_cartao_id,
        nullif(v_compra ->> 'categoria_id', '')::uuid,
        v_compra ->> 'descricao',
        v_compra ->> 'descricao_original',
        (v_compra ->> 'data_compra')::date,
        (v_compra ->> 'valor_total')::bigint,
        v_parcelas,
        v_compra ->> 'origem',
        v_compra ->> 'id_externo'
      )
      returning id into v_id;
    exception when unique_violation then
      raise exception 'O lançamento "%" já foi importado antes', v_compra ->> 'descricao' using errcode = '23505';
    end;

    insert into public.parcelas (compra_id, fatura_id, numero, valor, historico, mes_historico, conferida)
    select v_id,
           case when x.historico then null else f.id end,
           x.numero,
           x.valor,
           x.historico,
           case when x.historico then x.mes end,
           -- A parcela que veio no arquivo do banco já está conferida.
           (not x.historico and x.mes = p_mes)
    from jsonb_to_recordset(v_compra -> 'parcelas') as x(numero integer, mes date, valor bigint, historico boolean)
    left join public.faturas f on f.cartao_id = p_cartao_id and f.mes = x.mes
    where x.historico or f.id is not null;

    get diagnostics v_inseridas = row_count;
    if v_inseridas <> v_parcelas then
      raise exception 'Faltam faturas geradas para algumas parcelas' using errcode = 'P0001';
    end if;
  end loop;

  return jsonb_build_object(
    'compras', jsonb_array_length(coalesce(p_compras, '[]'::jsonb)),
    'conferidas', v_conferidas,
    'saldo_inicial_removido', v_saldo > 0
  );
end $$;

revoke execute on function public.importar_fatura(uuid, date, jsonb, jsonb, boolean) from public, anon;
grant execute on function public.importar_fatura(uuid, date, jsonb, jsonb, boolean) to authenticated;
