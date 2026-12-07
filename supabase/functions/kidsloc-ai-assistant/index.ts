import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, "Content-Type": "application/json" },
});


async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
async function consumeRateLimit(admin: any, bucket: string, limit: number, windowSeconds = 60) {
  const { data, error } = await admin.rpc("consume_edge_rate_limit", {
    p_bucket: bucket, p_limit: limit, p_window_seconds: windowSeconds,
  });
  if (error) {
    console.error("Rate limit backend unavailable:", error.message);
    return false;
  }
  return data === true;
}

type Transaction = { transaction_type: string; amount: number | string; status: string; due_date: string | null; paid_at: string | null };
type Quote = { total_amount: number | string };
type Rental = { id: string; start_date: string };
type Product = { id: string; name: string };
type RentalItem = { rental_id: string; product_id: string; quantity: number };
type Maintenance = { status: string };

async function rows<T>(query: any, pageSize = 500): Promise<T[]> {
  const result: T[] = [];
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await query.range(offset, offset + pageSize - 1);
    if (error) throw error;
    const batch = (data ?? []) as T[];
    result.push(...batch);
    if (batch.length < pageSize) return result;
  }
}

const brl = (value: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return reply({ error: "Método não permitido." }, 405);

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const publishableKeys = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") || "{}");
    const anonKey = publishableKeys.default || Deno.env.get("SUPABASE_ANON_KEY");
    if (!supabaseUrl || !anonKey) return reply({ error: "Configuração do Supabase incompleta." }, 500);

    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    if (!token) return reply({ error: "Sessão não identificada. Entre novamente." }, 401);
    const client = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: auth, error: authError } = await client.auth.getUser(token);
    if (authError || !auth.user) return reply({ error: "Sua sessão expirou. Entre novamente." }, 401);

    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!serviceKey) return reply({ error: "Serviço temporariamente indisponível." }, 503);
    const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    // CF-Connecting-IP is supplied by the hosted Cloudflare ingress. Do not
    // collapse all callers into one shared "unknown" bucket if it is absent:
    // the per-user limit remains active for authenticated requests.
    const clientIp = req.headers.get("cf-connecting-ip");
    const ipAllowed = clientIp
      ? await consumeRateLimit(admin, "ai:ip:" + await sha256(clientIp), 30)
      : true;
    const userAllowed = await consumeRateLimit(admin, "ai:user:" + auth.user.id, 12);
    if (!ipAllowed || !userAllowed) return reply({ error: "Limite de consultas atingido. Aguarde um minuto e tente novamente." }, 429);

    const body = await req.json();
    const companyId = typeof body.company_id === "string" ? body.company_id : "";
    const question = typeof body.question === "string" ? body.question.trim() : "";
    if (!companyId) return reply({ error: "Empresa não identificada." }, 400);
    if (question.length < 5 || question.length > 1200) return reply({ error: "Escreva uma pergunta entre 5 e 1.200 caracteres." }, 400);

    const { data: member, error: memberError } = await client.from("company_members")
      .select("role").eq("company_id", companyId).eq("user_id", auth.user.id).maybeSingle();
    if (memberError) throw memberError;
    if (!member || member.role !== "admin") return reply({ error: "O assistente gerencial está disponível apenas para administradores da empresa." }, 403);

    const { data: subscription, error: subscriptionError } = await client.rpc("get_company_subscription_status", { p_company_id: companyId });
    if (subscriptionError) throw subscriptionError;
    const subscriptionRow = Array.isArray(subscription) ? subscription[0] : subscription;
    if (subscriptionRow?.premium_access !== true) return reply({ error: "Este recurso exige o Plano Premium ativo." }, 403);

    const now = new Date();
    const brazilDateParts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Sao_Paulo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(now);
    const brazilPart = (type: string) => brazilDateParts.find((part) => part.type === type)?.value || "";
    const todayDate = brazilPart("year") + "-" + brazilPart("month") + "-" + brazilPart("day");
    const monthKey = todayDate.slice(0, 7);
    const [year, month, day] = todayDate.split("-").map(Number);
    const since = new Date(Date.UTC(year, month - 1, day) - 90 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const [transactions, quotes, rentals, products, maintenance] = await Promise.all([
      rows<Transaction>(client.from("financial_transactions").select("transaction_type,amount,status,due_date,paid_at").eq("company_id", companyId).eq("status", "paid")),
      rows<Quote>(client.from("rental_quotes").select("total_amount").eq("company_id", companyId).eq("status", "sent")),
      rows<Rental>(client.from("rentals").select("id,start_date").eq("company_id", companyId).neq("status", "cancelled").gte("start_date", since).lte("start_date", todayDate)),
      rows<Product>(client.from("products").select("id,name").eq("company_id", companyId).eq("active", true).in("item_type", ["toy", "machine"])),
      rows<Maintenance>(client.from("maintenance_records").select("status").eq("company_id", companyId).in("status", ["open", "in_progress"])),
    ]);
    const rentalIds = rentals.map((rental) => rental.id);
    const items: RentalItem[] = [];
    for (let index = 0; index < rentalIds.length; index += 300) {
      items.push(...await rows<RentalItem>(
        client.from("rental_items").select("rental_id,product_id,quantity")
          .eq("company_id", companyId).in("rental_id", rentalIds.slice(index, index + 300)),
      ));
    }
    const productNames = new Map(products.map((product) => [product.id, product.name]));
    const unitsByProduct = new Map<string, number>();
    for (const item of items) unitsByProduct.set(
      item.product_id,
      (unitsByProduct.get(item.product_id) || 0) + Number(item.quantity || 0),
    );
    const topProducts = [...unitsByProduct.entries()]
      .map(([id, units]) => ({ name: productNames.get(id) || "Equipamento", units }))
      .sort((a, b) => b.units - a.units).slice(0, 5);
    const usedProductIds = new Set(unitsByProduct.keys());
    const idleProducts = products.filter((product) => !usedProductIds.has(product.id))
      .map((product) => product.name).slice(0, 8);
    const saturdayRentals = rentals.filter((rental) =>
      new Date(rental.start_date + "T00:00:00").getDay() === 6
    ).length;

    const monthTransactions = transactions.filter((item) => (item.paid_at || item.due_date || "").slice(0, 7) === monthKey);
    const revenue = monthTransactions.filter((item) => item.transaction_type === "income").reduce((sum, item) => sum + Number(item.amount || 0), 0);
    const expenses = monthTransactions.filter((item) => item.transaction_type === "expense").reduce((sum, item) => sum + Number(item.amount || 0), 0);
    const summary = {
      period: monthKey,
      revenue_received: brl(revenue),
      expenses_paid: brl(expenses),
      recorded_result: brl(revenue - expenses),
      rentals_last_90_days: rentals.length,
      saturday_rentals_last_90_days: saturdayRentals,
      open_quotes: quotes.length,
      open_quotes_total: brl(quotes.reduce((sum, item) => sum + Number(item.total_amount || 0), 0)),
      active_equipment_count: products.length,
      top_equipment_by_units: topProducts,
      equipment_without_rentals_last_90_days: idleProducts,
      open_maintenance_records: maintenance.length,
      caveat: "Dados resumidos do mês atual e dos últimos 90 dias. Não incluem custos não registrados e não substituem contabilidade.",
    };

    // Assistente determinístico: usa somente os dados do próprio KidsLoc.
    // Não chama APIs de IA externas, não exige chave e não gera cobranças por tokens.
    const normalizedQuestion = question.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const moneyLine = (label: string, value: string) => `- ${label}: ${value}`;
    const topLine = topProducts.length
      ? topProducts.map((item, index) => `${index + 1}. ${item.name}: ${item.units} unidade(s) alugada(s)`).join("\n")
      : "Ainda não há locações registradas para classificar os equipamentos.";
    const idleLine = idleProducts.length
      ? idleProducts.join(", ")
      : "Nenhum equipamento sem locação nos últimos 90 dias foi identificado.";
    let answer: string;
    if (/lucro|faturamento|receita|despesa|financeir|resultado|ganh/.test(normalizedQuestion)) {
      answer = [
        `Resumo financeiro de ${monthKey}`,
        moneyLine("Receitas recebidas", summary.revenue_received),
        moneyLine("Despesas pagas", summary.expenses_paid),
        moneyLine("Resultado registrado (receitas menos despesas)", summary.recorded_result),
        "",
        "Atenção: este resultado considera somente lançamentos pagos registrados no KidsLoc. Não equivale necessariamente ao lucro contábil e não inclui custos que não foram lançados.",
      ].join("\n");
    } else if (/equipamento|brinquedo|mais aluga|mais alug|popular|parad|ocioso|sem alug/.test(normalizedQuestion)) {
      answer = [
        "Desempenho dos equipamentos",
        "Mais alugados por quantidade registrada:",
        topLine,
        "",
        "Sem locações registradas nos últimos 90 dias:",
        idleLine,
        "",
        "Sugestão: confira preços, divulgação, disponibilidade e estado de conservação dos itens sem locações antes de decidir por descontos ou retirada do catálogo.",
      ].join("\n");
    } else if (/orcament|proposta|cotac|fechar|convers/.test(normalizedQuestion)) {
      answer = [
        `Orçamentos enviados em aberto: ${summary.open_quotes}`,
        `Valor total registrado: ${summary.open_quotes_total}`,
        "Sugestão: priorize o contato de retorno dos orçamentos mais antigos e registre no KidsLoc o resultado de cada conversa.",
      ].join("\n");
    } else if (/manutenc|consert|reparo|quebrad/.test(normalizedQuestion)) {
      answer = [
        `Manutenções abertas ou em andamento: ${summary.open_maintenance_records}`,
        "Sugestão: revise os registros pendentes e mantenha indisponíveis os equipamentos que não estejam seguros para locação.",
      ].join("\n");
    } else if (/locac|aluguel|reserva|movimento|sabado|sábado|demanda/.test(normalizedQuestion)) {
      answer = [
        "Movimento de locações nos últimos 90 dias",
        `- Locações registradas: ${summary.rentals_last_90_days}`,
        `- Locações com início aos sábados: ${summary.saturday_rentals_last_90_days}`,
        `- Equipamentos ativos: ${summary.active_equipment_count}`,
        "Sugestão: use a agenda para comparar os dias de maior procura e planejar equipe e entregas.",
      ].join("\n");
    } else {
      answer = [
        "Aqui está o resumo atual da sua empresa:",
        moneyLine("Receitas recebidas no mês", summary.revenue_received),
        moneyLine("Despesas pagas no mês", summary.expenses_paid),
        moneyLine("Resultado registrado", summary.recorded_result),
        `- Locações nos últimos 90 dias: ${summary.rentals_last_90_days}`,
        `- Orçamentos enviados em aberto: ${summary.open_quotes} (${summary.open_quotes_total})`,
        `- Manutenções pendentes: ${summary.open_maintenance_records}`,
        "",
        "Posso detalhar os resultados financeiros, os equipamentos mais alugados, os orçamentos em aberto, as manutenções ou o movimento de locações. Faça uma pergunta sobre um desses assuntos.",
      ].join("\n");
    }
    return reply({ answer, model: "KidsLoc sem API externa" });
  } catch (error) {
    console.error("KidsLoc AI assistant error", error);
    return reply({ error: "Não foi possível gerar a análise agora. Tente novamente." }, 500);
  }
});
