import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.118.0";
import { PDFDocument, StandardFonts, rgb } from "npm:pdf-lib@1.17.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, "Content-Type": "application/json" },
});
async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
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

function safeText(value: unknown, max = 500) {
  return String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/[·×—–]/g, "-").slice(0, max);
}

async function notifyCustomerActivity(
  admin: any,
  input: {
    companyId: string;
    rentalId: string | null;
    contractId: string;
    eventType: "contract_viewed" | "contract_signed";
    title: string;
    message: string;
    dedupeKey: string;
  },
) {
  try {
    const [admins, assigned] = await Promise.all([
      admin.from("company_members").select("user_id")
        .eq("company_id", input.companyId).in("role", ["owner", "admin"]),
      input.rentalId
        ? admin.from("rental_responsibles").select("user_id")
            .eq("company_id", input.companyId).eq("rental_id", input.rentalId)
        : Promise.resolve({ data: [], error: null }),
    ]);
    if (admins.error || assigned.error) throw admins.error || assigned.error;
    const recipients = [...new Set([
      ...(admins.data ?? []).map((row: any) => String(row.user_id)),
      ...(assigned.data ?? []).map((row: any) => String(row.user_id)),
    ])].filter((id) => /^[0-9a-f-]{36}$/i.test(id));
    if (!recipients.length) return;

    const rows = recipients.map((userId) => ({
      company_id: input.companyId,
      user_id: userId,
      rental_id: input.rentalId,
      contract_id: input.contractId,
      event_type: input.eventType,
      title: input.title,
      body: input.message,
      dedupe_key: input.dedupeKey,
    }));
    const { data: inserted, error: insertError } = await admin.from("company_notifications")
      .upsert(rows, { onConflict: "company_id,user_id,dedupe_key", ignoreDuplicates: true })
      .select("user_id");
    if (insertError) throw insertError;
    const newlyNotified = [...new Set((inserted ?? []).map((row: any) => String(row.user_id)))];
    if (!newlyNotified.length) return;

    const { data: webhookSecret, error: secretError } = await admin.rpc("get_brq_push_secret", {
      p_name: "brinque_push_webhook_secret",
    });
    if (secretError || !webhookSecret) return;
    const baseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!baseUrl || !serviceKey) return;
    const response = await fetch(baseUrl + "/functions/v1/send-employee-push", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "apikey": serviceKey,
        "Authorization": "Bearer " + serviceKey,
        "x-brinque-webhook-secret": webhookSecret,
      },
      body: JSON.stringify({
        action: "customer_activity",
        company_id: input.companyId,
        recipient_user_ids: newlyNotified,
        title: input.title,
        message: input.message,
      }),
    });
    if (!response.ok) console.error("Falha no envio do push de atividade do cliente:", response.status);
  } catch (error) {
    console.error("Falha ao registrar atividade do contrato:", error);
  }
}

function drawSignature(page: any, svg: string, fontColor: any, originX = 70, originY = 185) {
  if (!/^<svg[^>]*><path d="(?:[MLml0-9.\s-]+)"[^>]*\/?><\/svg>$/.test(svg)) {
    throw new Error("Formato de assinatura inválido.");
  }
  const d = svg.match(/ d="([^"]+)"/)?.[1] ?? "";
  const tokens = [...d.matchAll(/([ML])\s*([0-9.]+)\s+([0-9.]+)/g)];
  if (tokens.length < 2 || tokens.length > 2500) throw new Error("Traçado de assinatura inválido.");
  let previous: {x:number;y:number} | null = null;
  for (const token of tokens) {
    const point = { x: Number(token[2]), y: Number(token[3]) };
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y) || point.x < 0 || point.x > 640 || point.y < 0 || point.y > 180) {
      throw new Error("Coordenadas de assinatura inválidas.");
    }
    if (token[1] === "M" || !previous) previous = point;
    else {
      page.drawLine({
        start: { x: originX + previous.x * 0.38, y: originY - previous.y * 0.28 },
        end: { x: originX + point.x * 0.38, y: originY - point.y * 0.28 },
        thickness: 1.8, color: fontColor,
      });
      previous = point;
    }
  }
}
async function createSignedPdf(snapshot: Record<string, any>, contractNumber: number, signer: Record<string, any>, signatureSvg: string) {
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.14, 0.19, 0.24);
  const primary = hexColor(snapshot.brand?.primaryColor, [0.09,0.29,0.47]);
  const accent = hexColor(snapshot.brand?.accentColor, [0.96,0.81,0.18]);
  const landlord = snapshot.landlord ?? {};
  const customer = snapshot.customer ?? {};
  const event = snapshot.event ?? {};
  const payment = snapshot.payment ?? {};
  const items = Array.isArray(snapshot.items) ? snapshot.items.slice(0, 40) : [];
  const total = Number(payment.total ?? snapshot.totalAmount ?? 0);
  const signal = Number(payment.signal ?? total * 0.3);
  const signalPercent = Number(payment.signalPercent ?? 30);
  const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const dateBr = (v: unknown) => {
    const raw = String(v ?? "");
    if (!raw) return "____/____/________";
    const parsed = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? new Date(raw + "T12:00:00") : new Date(raw);
    return Number.isNaN(parsed.getTime()) ? raw : parsed.toLocaleDateString("pt-BR");
  };
  const pdfPage = () => pdf.addPage([595.28, 841.89]);
  let page = pdfPage();
  let y = 790;
  const stripe = (p: any) => {
    const colors = [[0.09,0.63,0.77],[1,0.83,0.18],[0.91,0.22,0.31],[0.84,0.18,0.56],[0.38,0.70,0.19]];
    let x=0;
    const widths=[119,119,119,119,119];
    colors.forEach((c,i)=>{p.drawRectangle({x,y:829,width:widths[i],height:12,color:rgb(c[0],c[1],c[2])});x+=widths[i];});
  };
  const ensure = (height=18) => { if (y < 55 + height) { page=pdfPage(); stripe(page); y=790; } };
  const draw = (value: unknown, opts: {bold?:boolean;size?:number;indent?:number;color?:any}={}) => {
    const text = safeText(value,1800);
    const size=opts.size??9;
    const font=opts.bold?bold:regular;
    const max=500-(opts.indent??0);
    const words=text.split(/\s+/);
    let current="";
    for(const word of words){
      const candidate=current?current+" "+word:word;
      if(font.widthOfTextAtSize(candidate,size)>max && current){
        ensure(size+7);
        page.drawText(current,{x:48+(opts.indent??0),y,size,font,color:opts.color??ink});
        y-=size+5; current=word;
      }else current=candidate;
    }
    if(current){ensure(size+7);page.drawText(current,{x:48+(opts.indent??0),y,size,font,color:opts.color??ink});y-=size+6;}
  };
  const heading = (value: string) => { y-=3; draw(value,{bold:true,size:10,color:primary}); };
  const field = (label: string,value: unknown) => draw(label+": "+(String(value??"").trim()||"________________________________"),{size:8.5,indent:4});
  stripe(page);
  try {
    const rawLogoUrl = snapshot.brand?.logoUrl;
    const configuredSupabaseUrl = Deno.env.get("SUPABASE_URL");
    if (typeof rawLogoUrl === "string" && configuredSupabaseUrl) {
      const candidate = new URL(rawLogoUrl);
      const expectedOrigin = new URL(configuredSupabaseUrl).origin;
      const isOwnStorageObject = candidate.protocol === "https:"
        && candidate.origin === expectedOrigin
        && candidate.pathname.startsWith("/storage/v1/object/");
      if (isOwnStorageObject) {
        const response = await fetch(candidate, {
          redirect: "error",
          signal: AbortSignal.timeout(5000),
        });
        const contentLength = Number(response.headers.get("content-length") ?? 0);
        const maxLogoBytes = 3 * 1024 * 1024;
        if (response.ok && contentLength > 0 && contentLength <= maxLogoBytes) {
          const bytes = new Uint8Array(await response.arrayBuffer());
          if (bytes.byteLength <= maxLogoBytes) {
            const type = response.headers.get("content-type") ?? "";
            const img = type.includes("png")
              ? await pdf.embedPng(bytes)
              : type.includes("jpeg") || type.includes("jpg")
                ? await pdf.embedJpg(bytes)
                : null;
            if (img) {
              const dims = img.scale(Math.min(105 / img.width, 58 / img.height));
              page.drawImage(img, { x: 48, y: 748, width: dims.width, height: dims.height });
            }
          }
        }
      }
    }
  } catch { /* Untrusted or unsupported logos are omitted from the signed PDF. */ }
  page.drawText("CONTRATO DE LOCAÇÃO DE",{x:180,y:790,size:14,font:bold,color:primary});
  page.drawText("BRINQUEDOS E EQUIPAMENTOS",{x:180,y:771,size:14,font:bold,color:primary});
  page.drawText(safeText(landlord.commercialName||snapshot.companyName,100),{x:180,y:754,size:8,font:regular,color:ink});
  page.drawLine({start:{x:48,y:738},end:{x:547,y:738},thickness:3,color:accent});
  y=720;
  heading("LOCADOR - PESSOA FÍSICA");
  field("Nome",landlord.name);field("CPF",landlord.cpf);field("Telefone/WhatsApp",landlord.phone);field("Nome comercial",landlord.commercialName||snapshot.companyName);
  field("Endereço",landlord.address);field("CEP",landlord.zip);field("Bairro",landlord.neighborhood);field("Cidade/UF",landlord.cityState);
  heading("CONTRATANTE");
  field("Nome",customer.name||snapshot.customerName);field("CPF",customer.cpf);field("Telefone/WhatsApp",customer.phone||snapshot.customerPhone);field("RG",customer.rg);
  field("Endereço",customer.address||snapshot.customerAddress);field("CEP",customer.zip);field("Bairro",customer.neighborhood);field("Cidade/UF",customer.cityState);
  draw("O LOCADOR, identificado acima como pessoa física, utiliza o nome comercial "+(landlord.commercialName||snapshot.companyName)+" para identificar suas atividades de locação. As partes celebram o presente contrato, que será regido pelas cláusulas e condições a seguir.",{size:8.2});
  heading("CLÁUSULA 1ª - DO OBJETO");
  draw("O LOCADOR realizará a locação dos seguintes equipamentos para utilização no evento:",{size:8.2});
  items.forEach((item:any)=>draw("- "+String(item.quantity)+" x "+safeText(item.name,120),{size:8.2,indent:8}));
  draw("Os equipamentos serão disponibilizados ao CONTRATANTE durante o período e nas condições estabelecidas neste instrumento.",{size:8.2});
  heading("CLÁUSULA 2ª - DA DATA E DO LOCAL DO EVENTO");
  draw("Data do evento: "+dateBr(event.date)+"    Retirada dos equipamentos: "+dateBr(event.pickupDate),{size:8.2});
  draw("Horário de início: "+(event.startTime||"__________")+"    Horário de término: "+(event.endTime||"__________"),{size:8.2});
  draw("Endereço de entrega: "+(event.address||"____________________________________________"),{size:8.2});
  draw("Bairro: "+(event.neighborhood||"________________________")+"    Cidade/UF: "+(event.cityState||"________________________"),{size:8.2});
  heading("CLÁUSULA 3ª - DO VALOR E DO PAGAMENTO");
  draw("Valor total da locação: "+brl(total),{size:8.2});
  draw("Sinal de "+signalPercent+"% para reserva: "+brl(signal)+", a ser descontado do valor total.",{size:8.2});
  draw("Saldo restante: "+brl(Math.max(0,total-signal)),{size:8.2});
  draw("Vencimento do saldo: "+(payment.dueDateText||"________________________________"),{size:8.2});
  draw("A reserva será confirmada após a identificação do pagamento do sinal. O valor pago como sinal integra o preço total da locação e será abatido do saldo, não sendo cobrado em duplicidade.",{size:8.2});
  heading("CLÁUSULA 4ª - DA MONTAGEM E DA UTILIZAÇÃO");
  draw("O LOCADOR será responsável pela entrega, montagem e retirada dos equipamentos, conforme o serviço contratado. O CONTRATANTE deverá disponibilizar espaço adequado e seguro para a instalação. Os equipamentos deverão ser utilizados de forma adequada, observando-se as orientações de segurança fornecidas pelo LOCADOR.",{size:8.2});
  page=pdfPage();stripe(page);y=790;
  page.drawText("CONDIÇÕES GERAIS E ASSINATURAS",{x:90,y,size:15,font:bold,color:primary});
  page.drawLine({start:{x:48,y:770},end:{x:547,y:770},thickness:3,color:accent});y=748;
  heading("CLÁUSULA 5ª - DAS RESPONSABILIDADES");
  draw("O CONTRATANTE deverá zelar pelos equipamentos durante o período da locação e comunicar imediatamente ao LOCADOR qualquer ocorrência ou dano. Danos comprovadamente causados por uso inadequado, negligência ou descumprimento das orientações de segurança serão avaliados, cabendo ao responsável arcar com os prejuízos efetivamente comprovados, respeitada a legislação aplicável. O LOCADOR deverá entregar os equipamentos em condições adequadas de funcionamento e segurança.",{size:8.2});
  heading("CLÁUSULA 6ª - DO CANCELAMENTO E DA ALTERAÇÃO DE DATA");
  const retention=total*0.15; const refund=Math.max(0,signal-retention);
  draw("Em caso de desistência por parte do CONTRATANTE, comunicada com antecedência de até 2 (dois) dias corridos da data do evento, será retido o equivalente a 15% (quinze por cento) do valor total da locação, correspondente a "+brl(retention)+" neste contrato. Esse valor equivale a 50% (cinquenta por cento) do sinal pago ("+brl(signal)+"), sendo os outros "+brl(refund)+" devolvidos ao CONTRATANTE. Nos demais casos de cancelamento ou em solicitações de alteração da data, as partes buscarão uma solução de comum acordo, observando a legislação aplicável e os direitos do consumidor.",{size:8.2});
  heading("CLÁUSULA 7ª - DAS DISPOSIÇÕES GERAIS");
  draw("Qualquer alteração nas condições deste contrato deverá ser acordada entre as partes, preferencialmente por escrito. Este instrumento registra as condições ajustadas para a locação e produzirá efeitos após a aceitação pelas partes.",{size:8.2});
  heading("CLÁUSULA 8ª - DA ASSINATURA");
  draw("As partes reconhecem a validade das assinaturas realizadas fisicamente ou por meio eletrônico, desde que seja possível identificar os signatários e verificar a integridade do documento. Estando de acordo com todas as condições, as partes assinam o presente instrumento.",{size:8.2});
  y-=8;
  page.drawRectangle({x:48,y:y-28,width:499,height:30,color:rgb(0.91,0.96,0.98),borderColor:rgb(0.80,0.87,0.90),borderWidth:0.7});
  page.drawText("Local: "+safeText(snapshot.signaturePlace||landlord.cityState||"____________________",80),{x:58,y:y-17,size:8,font:regular,color:ink});
  page.drawText("Data da assinatura: "+dateBr(snapshot.signatureDate||signer.signedAt),{x:320,y:y-17,size:8,font:regular,color:ink});
  y-=78;
  page.drawLine({start:{x:48,y},end:{x:265,y},thickness:0.7,color:ink});
  page.drawLine({start:{x:330,y},end:{x:547,y},thickness:0.7,color:ink});
  page.drawText(safeText(landlord.name||"________________________________",100),{x:48,y:y-14,size:8,font:regular,color:ink});
  page.drawText(safeText(customer.name||snapshot.customerName||signer.name,100),{x:330,y:y-14,size:8,font:regular,color:ink});
  page.drawText("LOCADOR - PESSOA FÍSICA",{x:48,y:y-28,size:8,font:regular,color:ink});
  page.drawText("CONTRATANTE",{x:330,y:y-28,size:8,font:regular,color:ink});
  page.drawText("Assinatura",{x:48,y:y-42,size:8,font:regular,color:ink});
  page.drawText("Assinatura eletrônica",{x:330,y:y-42,size:8,font:regular,color:ink});
  drawSignature(page,signatureSvg,ink,330,y+30);
  const wy=y-82;
  page.drawRectangle({x:48,y:wy-65,width:499,height:72,borderColor:rgb(0.82,0.87,0.90),borderWidth:0.7});
  page.drawRectangle({x:48,y:wy-17,width:499,height:24,color:rgb(1,0.98,0.88)});
  page.drawLine({start:{x:297,y:wy-65},end:{x:297,y:wy+7},thickness:0.7,color:rgb(0.82,0.87,0.90)});
  page.drawText("TESTEMUNHA 1",{x:56,y:wy-2,size:8,font:bold,color:ink});
  page.drawText("TESTEMUNHA 2",{x:305,y:wy-2,size:8,font:bold,color:ink});
  page.drawText("Nome: __________________________",{x:56,y:wy-31,size:8,font:regular,color:ink});
  page.drawText("Nome: __________________________",{x:305,y:wy-31,size:8,font:regular,color:ink});
  page.drawText("CPF: ___________________________",{x:56,y:wy-48,size:8,font:regular,color:ink});
  page.drawText("CPF: ___________________________",{x:305,y:wy-48,size:8,font:regular,color:ink});
  page.drawText("Assinatura: _____________________",{x:56,y:wy-62,size:7.5,font:regular,color:ink});
  page.drawText("Assinatura: _____________________",{x:305,y:wy-62,size:7.5,font:regular,color:ink});
  pdf.getPages().forEach((p,i)=>{
    p.drawText(safeText(landlord.commercialName||snapshot.companyName,100)+" - CONTRATO DE LOCAÇÃO",{x:48,y:25,size:7,font:regular,color:rgb(0.48,0.52,0.56)});
    p.drawText("Página "+(i+1),{x:500,y:25,size:7,font:regular,color:rgb(0.48,0.52,0.56)});
  });
  return await pdf.save();
}
function hexColor(value: unknown, fallback: [number,number,number]) {
  const match = /^#?([0-9a-f]{6})$/i.exec(String(value??""));
  if(!match)return rgb(fallback[0],fallback[1],fallback[2]);
  const n=parseInt(match[1],16);
  return rgb(((n>>16)&255)/255,((n>>8)&255)/255,(n&255)/255);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return json({ error: "Serviço indisponível." }, 500);
  const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
  try {
    const body = await req.json();
    const token = typeof body.token === "string" ? body.token : "";
    const action = typeof body.action === "string" ? body.action : "";
    // Never use a shared "unknown" IP bucket: when the ingress header is
    // absent, token-specific limits below still protect the public contract.
    const clientIp = req.headers.get("cf-connecting-ip");
    const rateAction = action === "sign" ? "sign" : "read";
    if (clientIp) {
      const ipHash = await sha256(clientIp);
      const ipAllowed = await consumeRateLimit(admin, "contract:" + rateAction + ":ip:" + ipHash, action === "sign" ? 8 : 90);
      if (!ipAllowed) return json({ error: "Muitas solicitações. Aguarde um minuto e tente novamente." }, 429);
    }
    if (token.length < 40 || token.length > 200) return json({ error: "Link inválido ou incompleto." }, 400);
    const tokenHash = await sha256(token);
    const tokenAllowed = await consumeRateLimit(admin, "contract:" + rateAction + ":token:" + tokenHash, action === "sign" ? 5 : 30);
    if (!tokenAllowed) return json({ error: "Muitas tentativas neste link. Aguarde um minuto e tente novamente." }, 429);
    const { data: contract, error } = await admin.from("rental_contracts")
      .select("id, company_id, rental_id, contract_number, status, signature_method, contract_snapshot, token_expires_at, viewed_at, signed_at, signer_name, signer_document, signer_phone, signature_svg, consent_text, owner_signed_at, owner_signer_name, owner_signer_document, owner_signature_svg, owner_consent_text")
      .eq("token_hash", tokenHash).maybeSingle();
    if (error || !contract) return json({ error: "Este link não é válido." }, 404);
    if (["cancelled", "expired"].includes(contract.status)) {
      return json({ error: "Este contrato não está mais disponível." }, 410);
    }
    // Preserve access to the signed receipt through this rate-limited endpoint.
    // Signed contracts intentionally remain retrievable with their original token.
    if (contract.status === "signed") {
      if (action !== "view") return json({ error: "Este contrato já foi assinado." }, 410);
      return json({
        id: contract.id,
        contract_number: contract.contract_number,
        status: contract.status,
        signature_method: contract.signature_method,
        snapshot: contract.contract_snapshot,
        signed_at: contract.signed_at,
        signer_name: contract.signer_name,
        signer_document: contract.signer_document,
        signer_phone: contract.signer_phone,
        signature_svg: contract.signature_svg,
        consent_text: contract.consent_text,
        owner_signed_at: contract.owner_signed_at,
        owner_signer_name: contract.owner_signer_name,
        owner_signer_document: contract.owner_signer_document,
        owner_signature_svg: contract.owner_signature_svg,
        owner_consent_text: contract.owner_consent_text,
      });
    }
    const tokenExpiry = contract.token_expires_at ? new Date(contract.token_expires_at).getTime() : Number.NaN;
    if (!Number.isFinite(tokenExpiry) || tokenExpiry <= Date.now()) {
      if (Number.isFinite(tokenExpiry)) {
        await admin.from("rental_contracts").update({ status: "expired", updated_at: new Date().toISOString() })
          .eq("id", contract.id).eq("token_hash", tokenHash).in("status", ["sent", "viewed"]);
      }
      return json({ error: "O prazo deste link expirou ou não está definido. Solicite um novo contrato à empresa." }, 410);
    }
    if (body.action === "view") {
      if (!["sent", "viewed"].includes(contract.status)) {
        return json({ error: "Este contrato ainda não foi enviado pela empresa." }, 409);
      }
      if (!contract.viewed_at) {
        const viewedAt = new Date().toISOString();
        const { data: firstView, error: viewError } = await admin.from("rental_contracts").update({
          status: contract.status === "sent" ? "viewed" : contract.status,
          viewed_at: viewedAt,
          updated_at: viewedAt,
        }).eq("id", contract.id).is("viewed_at", null)
          .in("status", ["sent", "viewed"]).select("id").maybeSingle();
        if (viewError) throw viewError;
        if (firstView) {
          await notifyCustomerActivity(admin, {
            companyId: contract.company_id,
            rentalId: contract.rental_id ?? null,
            contractId: contract.id,
            eventType: "contract_viewed",
            title: "Contrato visualizado",
            message: "O cliente abriu o contrato #" + contract.contract_number + ". Acesse as notificações para acompanhar.",
            dedupeKey: "contract-viewed:" + contract.id,
          });
        }
      }
      return json({
        id: contract.id,
        contract_number: contract.contract_number,
        status: contract.status === "sent" ? "viewed" : contract.status,
        signature_method: contract.signature_method,
        snapshot: contract.contract_snapshot,
        signed_at: contract.signed_at,
        signer_name: contract.signer_name,
        signer_document: contract.signer_document,
        signer_phone: contract.signer_phone,
        signature_svg: contract.signature_svg,
        consent_text: contract.consent_text,
        owner_signed_at: contract.owner_signed_at,
        owner_signer_name: contract.owner_signer_name,
        owner_signer_document: contract.owner_signer_document,
        owner_signature_svg: contract.owner_signature_svg,
        owner_consent_text: contract.owner_consent_text,
      });
    }
    if (body.action === "sign") {
      if (contract.signature_method !== "in_app") return json({ error: "Este contrato deve ser assinado externamente e devolvido à empresa." }, 403);
      if (!["sent", "viewed"].includes(contract.status)) return json({ error: "Este contrato não pode mais ser assinado." }, 409);
      const signerName = safeText(body.signer_name, 180).trim();
      const signerDocument = safeText(body.signer_document, 40).trim();
      const signerPhone = safeText(body.signer_phone, 40).trim();
      const signatureSvg = typeof body.signature_svg === "string" ? body.signature_svg : "";
      const consent = safeText(body.consent_text, 500).trim();
      const requiredConsent = "Declaro que li e concordo com os termos deste contrato de locação. Reconheço esta assinatura eletrônica como manifestação da minha vontade e autorizo o registro dos meus dados, assinatura, data e hora para comprovação do aceite.";
      if (signerName.length < 3 || !/^\d{11}$/.test(signerDocument) || signatureSvg.length < 20 || signatureSvg.length > 50000 || consent !== requiredConsent) {
        return json({ error: "Informe seu nome, assine no campo e confirme a concordância." }, 400);
      }
      const signedAt = new Date().toISOString();
      const path = contract.company_id + "/" + contract.id + "/contrato-assinado-kidsloc.pdf";
      const signer = { name: signerName, document: signerDocument, phone: signerPhone, consent, signedAt };
      // Build the PDF before committing the signature so a malformed document
      // cannot leave a signed contract without its initial evidence file.
      const pdfBytes = await createSignedPdf(contract.contract_snapshot ?? {}, contract.contract_number, signer, signatureSvg);

      // Claim the signature atomically before writing the shared PDF path. This
      // prevents two concurrent signing requests from overwriting or deleting
      // the winning signer's evidence.
      const { data: updated, error: updateError } = await admin.from("rental_contracts").update({
        status: "signed", signed_at: signedAt, signer_name: signerName, signer_document: signerDocument || null,
        signer_phone: signerPhone || null, signature_svg: signatureSvg, consent_text: consent,
        // Record only the client IP supplied by the trusted hosting ingress.
        signer_ip: req.headers.get("cf-connecting-ip")?.slice(0, 64) ?? null,
        signer_user_agent: req.headers.get("user-agent")?.slice(0, 500) ?? null,
        signed_pdf_path: null, updated_at: signedAt,
      }).eq("id", contract.id)
        .eq("token_hash", tokenHash)
        .gt("token_expires_at", signedAt)
        .in("status", ["sent", "viewed"])
        .select("id, signed_at").maybeSingle();
      if (updateError || !updated) {
        return json({ error: "Este contrato já foi assinado ou não pode mais ser assinado." }, 409);
      }

      await notifyCustomerActivity(admin, {
        companyId: contract.company_id,
        rentalId: contract.rental_id ?? null,
        contractId: contract.id,
        eventType: "contract_signed",
        title: "Contrato assinado",
        message: "O cliente assinou o contrato #" + contract.contract_number + ". Acesse as notificações para consultar.",
        dedupeKey: "contract-signed:" + contract.id,
      });

      const { error: uploadError } = await admin.storage.from("rental-contracts").upload(path, pdfBytes, {
        contentType: "application/pdf", upsert: true,
      });
      if (uploadError) {
        console.error("Assinatura salva; PDF pendente de regeneração:", uploadError);
        return json({ success: true, signed_at: updated.signed_at, pdf_pending: true });
      }

      const { error: pathUpdateError } = await admin.from("rental_contracts")
        .update({ signed_pdf_path: path, updated_at: new Date().toISOString() })
        .eq("id", contract.id).eq("status", "signed");
      if (pathUpdateError) {
        console.error("PDF armazenado; vínculo pendente:", pathUpdateError);
        return json({ success: true, signed_at: updated.signed_at, pdf_pending: true });
      }
      return json({ success: true, signed_at: updated.signed_at });
    }
    return json({ error: "Ação inválida." }, 400);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Não foi possível processar a solicitação." }, 400);
  }
});
