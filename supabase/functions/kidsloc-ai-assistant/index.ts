import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, "Content-Type": "application/json" },
});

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
    const apiKey = Deno.env.get("KIDSLOC_AI_API_KEY");
    const apiUrl = Deno.env.get("KIDSLOC_AI_API_URL") || "https://api.openai.com/v1/chat/completions";
    const model = Deno.env.get("KIDSLOC_AI_MODEL") || "gpt-4o-mini";
    if (!supabaseUrl || !anonKey) return reply({ error: "Configuração do Supabase incompleta." }, 500);

    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    if (!token) return reply({ error: "Sessão não identificada. Entre novamente." }, 401);
    const client = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: auth, error: authError } = await client.auth.getUser(token);
    if (authError || !auth.user) return reply({ error: "Sua sessão expirou. Entre novamente." }, 401);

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
    if (!apiKey) return reply({ error: "O assistente está pronto, mas falta configurar a chave privada do provedor de IA no servidor." }, 503);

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

    const upstream = await fetch(apiUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        max_tokens: 650,
        messages: [
          { role: "system", content: "Você é o Assistente KidsLoc, um analista operacional para pequenas empresas de locação de brinquedos e equipamentos no Brasil. Responda sempre em português brasileiro, de forma objetiva e prática. Use somente os indicadores fornecidos; nunca invente números nem afirme ter consultado dados que não estão no resumo. Diferencie resultado registrado de lucro contábil. Sugira no máximo três ações concretas. Não peça nem revele dados pessoais de clientes. Se faltar informação, diga claramente." },
          { role: "user", content: `Indicadores resumidos da empresa (sem nomes ou dados pessoais):\n${JSON.stringify(summary)}\n\nPergunta do administrador:\n${question}` },
        ],
      }),
    });
    if (!upstream.ok) {
      const message = await upstream.text();
      console.error("KidsLoc AI provider error", upstream.status, message.slice(0, 500));
      return reply({ error: "O provedor de IA não respondeu corretamente. Tente novamente mais tarde." }, 502);
    }
    const completion = await upstream.json();
    const answer = completion?.choices?.[0]?.message?.content;
    if (typeof answer !== "string" || !answer.trim()) return reply({ error: "O provedor não retornou uma resposta válida." }, 502);
    return reply({ answer: answer.trim(), model });
  } catch (error) {
    console.error("KidsLoc AI assistant error", error);
    return reply({ error: "Não foi possível gerar a análise agora. Tente novamente." }, 500);
  }
});
