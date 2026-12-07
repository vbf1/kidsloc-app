import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.118.0";
import { PDFDocument, StandardFonts, rgb } from "npm:pdf-lib@1.17.1";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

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

type ContractRow = {
  id: string;
  company_id: string;
  contract_number: number;
  status: string;
  contract_snapshot: Record<string, any>;
  signed_at: string | null;
  signer_name: string | null;
  signer_document: string | null;
  signer_phone: string | null;
  signature_svg: string | null;
  consent_text: string | null;
  signed_pdf_path: string | null;
  rental_id: string | null;
  owner_signed_at: string | null;
  owner_signer_name: string | null;
  owner_signer_document: string | null;
  owner_signature_svg: string | null;
  owner_consent_text: string | null;
  token_expires_at: string | null;
};

function clean(value: unknown, max = 1200) {
  return String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/[·×—–]/g, "-").replace(/\u00a0/g, " ")
    .slice(0, max).trim();
}
function formatCpf(value: unknown) {
  const raw = clean(value, 40);
  const digits = raw.replace(/\D/g, "");
  if (digits.length !== 11) return raw || "Nao informado";
  return digits.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4");
}
function formatCnpj(value: unknown) {
  const raw = clean(value, 40);
  const digits = raw.replace(/\D/g, "");
  if (digits.length !== 14) return raw || "Nao informado";
  return digits.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
}
function formatPhone(value: unknown) {
  const raw = clean(value, 40);
  let digits = raw.replace(/\D/g, "");
  if (digits.length === 12 || digits.length === 13) digits = digits.replace(/^55/, "");
  if (digits.length === 10) return digits.replace(/^(\d{2})(\d{4})(\d{4})$/, "($1) $2-$3");
  if (digits.length === 11) return digits.replace(/^(\d{2})(\d{5})(\d{4})$/, "($1) $2-$3");
  return raw || "Nao informado";
}
function dateBr(value: unknown) {
  const raw = String(value ?? "");
  if (!raw) return "Nao informado";
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? new Date(raw + "T12:00:00") : new Date(raw);
  return Number.isNaN(parsed.getTime()) ? clean(raw, 80) : parsed.toLocaleDateString("pt-BR");
}
function money(value: unknown) {
  return Number(value ?? 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}
function signaturePoints(svg: string) {
  const match = svg.match(/<path[^>]*d="([^"]+)"/i);
  const d = match?.[1] ?? "";
  if (!d || !/^[MLml0-9.\s-]+$/.test(d)) throw new Error("Traçado da assinatura inválido.");
  const points = [...d.matchAll(/([ML])\s*([0-9.]+)\s+([0-9.]+)/g)].map((m) => ({
    command: m[1], x: Number(m[2]), y: Number(m[3]),
  }));
  if (points.length < 2 || points.length > 2500 || points.some((p) =>
    !Number.isFinite(p.x) || !Number.isFinite(p.y) || p.x < 0 || p.x > 600 || p.y < 0 || p.y > 180
  )) throw new Error("Coordenadas da assinatura inválidas.");
  return points;
}
async function buildPdf(c: ContractRow) {
  const snap = c.contract_snapshot ?? {};
  const company = snap.company ?? {};
  const storageClient = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { autoRefreshToken: false, persistSession: false } });
  // A recovered PDF must use the branding captured in the signed snapshot.
  // Reading current company settings here could silently change an executed document.
  const logoPath = company.logo_path;
  const customer = snap.customer ?? {};
  const rental = snap.rental ?? {};
  const paymentTotal = Math.max(0, Number(rental.total_amount ?? 0));
  const dynamicDeposit = Number(snap.template_version ?? 1) >= 3;
  const hasDepositAmount = rental.deposit_amount !== undefined && rental.deposit_amount !== null;
  const hasDepositPercentage = rental.deposit_percentage !== undefined && rental.deposit_percentage !== null;
  const storedDeposit = hasDepositAmount ? Number(rental.deposit_amount) : null;
  const storedPercentage = hasDepositPercentage ? Number(rental.deposit_percentage) : null;
  const candidateDeposit = storedDeposit !== null && storedDeposit > 0
    ? storedDeposit
    : storedPercentage !== null ? paymentTotal * storedPercentage / 100 : storedDeposit !== null ? storedDeposit : paymentTotal * 0.30;
  const configuredSignal = Math.round(Math.min(paymentTotal, Math.max(0, candidateDeposit)) * 100) / 100;
  const signalAmount = dynamicDeposit ? configuredSignal : Math.round(paymentTotal * 0.30 * 100) / 100;
  const balanceAmount = Math.round(Math.max(0, paymentTotal - signalAmount) * 100) / 100;
  const signalPercentage = paymentTotal > 0 ? signalAmount / paymentTotal * 100 : 0;
  const balancePercentage = Math.max(0, 100 - signalPercentage);
  const percentLabel = (value: number) => value.toLocaleString("pt-BR", { maximumFractionDigits: 2 }) + "%";
  const items = Array.isArray(snap.items) ? snap.items.slice(0, 60) : [];
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.13, 0.16, 0.22);
  const purple = rgb(0.39, 0.25, 0.67);
  const muted = rgb(0.40, 0.43, 0.49);
  let page = pdf.addPage([595.28, 841.89]);
  let y = 790;
  const margin = 48;
  const maxWidth = 499;
  const newPage = () => { page = pdf.addPage([595.28, 841.89]); y = 790; };
  const write = (value: unknown, options: { bold?: boolean; size?: number; color?: typeof ink; indent?: number } = {}) => {
    const text = clean(value, 3000);
    if (!text) return;
    const size = options.size ?? 9;
    const font = options.bold ? bold : regular;
    const x = margin + (options.indent ?? 0);
    const width = maxWidth - (options.indent ?? 0);
    const words = text.split(/\s+/);
    let line = "";
    for (const word of words) {
      const candidate = line ? line + " " + word : word;
      if (font.widthOfTextAtSize(candidate, size) > width && line) {
        if (y < 62) newPage();
        page.drawText(line, { x, y, size, font, color: options.color ?? ink });
        y -= size + 5;
        line = word;
      } else line = candidate;
    }
    if (line) {
      if (y < 62) newPage();
      page.drawText(line, { x, y, size, font, color: options.color ?? ink });
      y -= size + 6;
    }
  };
  const heading = (text: string) => {
    y -= 5;
    write(text, { bold: true, size: 10, color: purple });
  };
  const field = (label: string, value: unknown) => write(label + ": " + (clean(value, 500) || "Nao informado"), { size: 8.5, indent: 5 });
  page.drawRectangle({ x: 0, y: 829, width: 595.28, height: 12, color: purple });
  if (typeof logoPath === "string" && logoPath.startsWith(c.company_id + "/")) {
    const { data: logoFile, error: logoError } = await storageClient.storage.from("company-branding").download(logoPath);
    if (logoError || !logoFile) throw new Error("A logo da empresa está cadastrada, mas não foi possível carregar o arquivo. Confira o cadastro da logo e tente novamente.");
    const bytes = new Uint8Array(await logoFile.arrayBuffer());
    const image = logoPath.toLowerCase().endsWith(".png") ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
    const dims = image.scale(Math.min(150 / image.width, 76 / image.height));
    const logoX = (595.28 - dims.width) / 2;
    page.drawImage(image, { x: logoX, y: 748, width: dims.width, height: dims.height });
    y = 738 - dims.height;
  }
  write(company.name ?? "Contrato de locacao", { bold: true, size: 10, color: purple });
  write("CONTRATO DE LOCACAO DE BRINQUEDOS E EQUIPAMENTOS", { bold: true, size: 16 });
  write("Contrato numero " + c.contract_number + " - Via assinada eletronicamente", { size: 9, color: muted });
  page.drawLine({ start: { x: margin, y: y - 2 }, end: { x: 547, y: y - 2 }, thickness: 2, color: purple });
  y -= 18;

  heading(company.legal_type === "individual" ? "1. IDENTIFICACAO DA LOCADORA - PESSOA FISICA" : "1. IDENTIFICACAO DA LOCADORA - PESSOA JURIDICA");
  field(company.legal_type === "individual" ? "Nome completo do responsavel" : "Razao social", company.legal_name ?? company.name);
  field(company.legal_type === "individual" ? "CPF do responsavel" : "CNPJ", company.legal_type === "individual" ? formatCpf(company.document) : formatCnpj(company.document));
  if (company.legal_type === "individual") write("Atua sob o nome comercial: " + clean(company.name, 180), { size: 8.5, indent: 5 });
  field("Telefone", formatPhone(company.phone));
  field("E-mail", company.email);
  field("Endereco", company.address ?? [company.street, company.number, company.complement, company.neighborhood, company.city, company.state].filter(Boolean).join(", "));
  field("CEP", company.zip);

  heading("2. IDENTIFICACAO DO LOCATARIO");
  field("Nome", customer.name ?? c.signer_name);
  field(customer.cnpj ? "CNPJ" : "CPF", customer.cnpj ? formatCnpj(customer.cnpj) : formatCpf(customer.cpf ?? c.signer_document));
  field("Telefone", formatPhone(customer.phone ?? c.signer_phone));
  field("RG", customer.rg);
  field("E-mail", customer.email);
  field("Endereco", [customer.address, customer.neighborhood, customer.city_state, customer.zip ? "CEP " + customer.zip : ""].filter(Boolean).join(" - "));

  heading("3. DATA E LOCAL DO EVENTO");
  field("Data", dateBr(rental.start_date) + (rental.end_date && rental.end_date !== rental.start_date ? " ate " + dateBr(rental.end_date) : ""));
  field("Horario", (rental.start_time || "Nao informado") + " as " + (rental.end_time || "Nao informado"));
  field("Entrega", rental.delivery_method === "delivery" ? rental.delivery_address : "Retirada pelo LOCATARIO");

  heading("4. ITENS E VALORES CONTRATADOS");
  items.forEach((item: any) => {
    const unitPrice = Number(item.unit_price ?? 0);
    const subtotal = Number(item.subtotal ?? 0);
    const includedInCombo = unitPrice === 0 && subtotal === 0;
    write(
      clean(item.name, 180) + " | Quantidade: " + Number(item.quantity ?? 0) +
      (includedInCombo
        ? " | Incluido no valor total do combo"
        : " | Unitario: " + money(unitPrice) + " | Subtotal: " + money(subtotal)),
      { size: 8.5, indent: 5 },
    );
  });
  field("Taxa de entrega", money(rental.delivery_fee));
  field("Desconto", money(rental.discount));
  field(dynamicDeposit ? "Sinal (" + percentLabel(signalPercentage) + " para reserva)" : "Sinal de 30% (reserva da data)", money(signalAmount));
  field(dynamicDeposit ? "Saldo (" + percentLabel(balancePercentage) + " na entrega, antes do uso)" : "Saldo de 70% (no ato da entrega, antes do uso)", money(balanceAmount));
  if (Array.isArray(rental.responsible_names) && rental.responsible_names.length) field("Responsaveis pela locacao", rental.responsible_names.join(", "));
  if (clean(rental.notes, 5000)) { write("OBSERVACOES DA LOCACAO", { bold: true, size: 8.5, color: purple }); write(rental.notes, { size: 8 }); }
  write("VALOR TOTAL: " + money(rental.total_amount), { bold: true, size: 11, color: purple });

  heading("5. CLAUSULAS E CONDICOES");
  const clauses = [
    ["CLAUSULA 1 - DO OBJETO, DATA E LOCAL", "A LOCADORA aluga ao LOCATARIO os brinquedos, equipamentos e servicos identificados neste contrato, para utilizacao no evento, na data, horario e endereco informados. Qualquer alteracao de data, horario ou local depende de comunicacao previa e confirmacao da LOCADORA."],
    ["CLAUSULA 2 - DO VALOR E DO PAGAMENTO", dynamicDeposit ? "O valor total e os itens contratados estao discriminados neste instrumento. Para confirmar e reservar a data do evento, o LOCATARIO pagara antecipadamente o sinal no valor e percentual indicados no quadro financeiro deste contrato. O saldo restante sera pago a LOCADORA no ato da entrega dos brinquedos e equipamentos, antes do inicio da utilizacao. Os valores correspondentes ao sinal e ao saldo deverao constar discriminados no quadro financeiro deste contrato. Qualquer valor pago devera ser registrado e abatido do total devido." : "O valor total e os itens contratados estao discriminados neste instrumento. Para confirmar e reservar a data do evento, o LOCATARIO pagara antecipadamente um sinal correspondente a 30% (trinta por cento) do valor total da locacao. Os 70% (setenta por cento) restantes serao pagos a LOCADORA no ato da entrega dos brinquedos e equipamentos, antes do inicio da utilizacao. Os valores correspondentes ao sinal e ao saldo deverao constar discriminados no quadro financeiro deste contrato. Qualquer valor pago devera ser registrado e abatido do total devido."],
    ["CLAUSULA 3 - DA ENTREGA, INSTALACAO E SEGURANCA", "A LOCADORA sera responsavel por fornecer os brinquedos, equipamentos, materiais, insumos e monitores necessarios a execucao dos servicos expressamente incluidos neste contrato, bem como pela equipe que disponibilizar. Tambem realizara a entrega, montagem, orientacao de uso e retirada dos equipamentos quando esses servicos estiverem incluidos na contratacao. O LOCATARIO devera disponibilizar espaco adequado e seguro, informar previamente restricoes de acesso e seguir as orientacoes recebidas. Os equipamentos deverao ser utilizados conforme sua finalidade e capacidade, sem alteracoes ou deslocamentos nao autorizados. Os monitores fornecidos pela LOCADORA acompanharao as atividades e executarao as funcoes contratadas, mas nao substituem a supervisao dos pais ou responsaveis legais pelas criancas."],
    ["CLAUSULA 4 - DAS RESPONSABILIDADES E DOS DANOS", "A LOCADORA devera entregar os equipamentos em condicoes adequadas de uso, realizar a instalacao contratada e orientar sobre sua utilizacao segura. O LOCATARIO devera zelar pelos bens durante a locacao e comunicar imediatamente falhas, acidentes ou danos. Danos materiais comprovadamente causados por uso inadequado ou por descumprimento das orientacoes poderao ser cobrados pelo prejuizo efetivo demonstrado. Nao serao imputados ao LOCATARIO defeitos preexistentes, falhas de manutencao ou desgaste natural. Cada parte respondera pelos danos que causar, conforme a legislacao aplicavel."],
    ["CLAUSULA 5 - DO CANCELAMENTO E DA REMARCACAO", "O pedido de cancelamento ou remarcacao devera ser comunicado a outra parte assim que possivel. A remarcacao dependera de disponibilidade de agenda e confirmacao da LOCADORA. Em caso de cancelamento, eventual devolucao ou retencao de valores observara a antecedencia do pedido, os servicos efetivamente prestados, os custos comprovados e os direitos assegurados ao consumidor por lei, inclusive o direito de arrependimento quando aplicavel. Nenhuma disposicao deste contrato afasta direitos previstos na legislacao."],
    ["CLAUSULA 6 - DAS CONDICOES FINAIS E DA ASSINATURA", "As condicoes especificas da locacao sao as descritas neste contrato e em eventuais condicoes adicionais aceitas pelas partes. Qualquer alteracao devera ser registrada por escrito. A assinatura fisica ou eletronica representa a aceitacao das condicoes aqui descritas, preservada a identificacao dos signatarios e a integridade do documento. Cada parte tera acesso a uma copia do contrato assinado."],
  ];  for (const [title, body] of clauses) { write(title, { bold: true, size: 8.5, color: purple }); write(body, { size: 8 }); }
  if (clean(snap.terms, 5000)) { write("CONDICOES ADICIONAIS ACORDADAS", { bold: true, size: 8.5, color: purple }); write(snap.terms, { size: 8 }); }

  heading("7. ASSINATURAS DAS PARTES");
  write("As assinaturas abaixo correspondem, respectivamente, a LOCADORA e LOCATARIO, conforme a identificacao das partes neste contrato.", { size: 8, color: muted });
  if (y < 250) newPage();
  const signatureTop = y - 8;
  const colGap = 24;
  const colWidth = (maxWidth - colGap) / 2;
  const signatureColumns = [
    {
      x: margin,
      title: "LOCADORA",
      name: c.owner_signer_name || company.legal_name || company.name || "Responsavel pela locadora",
      document: c.owner_signer_document ? formatCpf(c.owner_signer_document) : (company.legal_type === "individual" ? formatCpf(company.document) : formatCnpj(company.document)),
      date: c.owner_signed_at ? new Date(c.owner_signed_at).toLocaleString("pt-BR") : "Aguardando assinatura",
      svg: c.owner_signature_svg,
    },
    {
      x: margin + colWidth + colGap,
      title: "LOCATARIO",
      name: c.signer_name || customer.name || "Locatario",
      document: customer.cnpj ? formatCnpj(customer.cnpj) : formatCpf(c.signer_document || customer.cpf || ""),
      date: c.signed_at ? new Date(c.signed_at).toLocaleString("pt-BR") : "Aguardando assinatura",
      svg: c.signature_svg,
    },
  ];
  for (const signer of signatureColumns) {
    page.drawRectangle({
      x: signer.x - 5, y: signatureTop - 148, width: colWidth + 10, height: 158,
      borderColor: rgb(0.86, 0.85, 0.90), borderWidth: 0.7,
    });
    page.drawText(signer.title, { x: signer.x, y: signatureTop - 8, size: 9, font: bold, color: purple });
    page.drawText(clean(signer.name, 70) || "Nao informado", { x: signer.x, y: signatureTop - 25, size: 8, font: bold, color: ink, maxWidth: colWidth });
    page.drawText("Documento: " + (clean(signer.document, 35) || "Nao informado"), { x: signer.x, y: signatureTop - 39, size: 7, font: regular, color: muted, maxWidth: colWidth });
    const signY = signatureTop - 104;
    if (signer.svg) {
      const points = signaturePoints(signer.svg);
      const originX = signer.x + 5;
      const originY = signY + 48;
      let previous: { x: number; y: number } | null = null;
      for (const point of points) {
        if (point.command === "M" || !previous) previous = point;
        else {
          page.drawLine({
            start: { x: originX + previous.x * 0.36, y: originY - previous.y * 0.25 },
            end: { x: originX + point.x * 0.36, y: originY - point.y * 0.25 },
            thickness: 1.25, color: ink,
          });
          previous = point;
        }
      }
    }
    page.drawLine({ start: { x: signer.x, y: signY }, end: { x: signer.x + colWidth, y: signY }, thickness: 0.8, color: ink });
    page.drawText("Assinatura", { x: signer.x, y: signY - 11, size: 6.5, font: regular, color: muted });
    page.drawText(clean(signer.date, 60), { x: signer.x, y: signatureTop - 135, size: 6.5, font: regular, color: muted, maxWidth: colWidth });
  }
  y = signatureTop - 170;
  pdf.getPages().forEach((p, index) => {
    p.drawLine({ start: { x: margin, y: 38 }, end: { x: 547, y: 38 }, thickness: 0.5, color: rgb(0.82, 0.82, 0.85) });
    p.drawText("KidsLoc - Contrato " + c.contract_number, { x: margin, y: 24, size: 7, font: regular, color: muted });
    p.drawText("Pagina " + (index + 1), { x: 500, y: 24, size: 7, font: regular, color: muted });
  });
  return await pdf.save();
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Metodo nao permitido." }, 405);
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!url || !serviceKey || !anonKey) return json({ error: "Servico indisponivel." }, 500);
  const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
  try {
    const body = await req.json();
    // Apply an ingress-IP limit to both bearer-link and authenticated PDF requests.
    // If Cloudflare's trusted ingress header is absent, token/user limits remain active.
    const clientIp = req.headers.get("cf-connecting-ip");
    if (clientIp && !await consumeRateLimit(admin, "contract-pdf:ip:" + await sha256(clientIp), 30)) {
      return json({ error: "Muitas solicitações de PDF. Aguarde um minuto e tente novamente." }, 429);
    }
    let contract: ContractRow | null = null;
    if (typeof body.token === "string" && body.token.length >= 40 && body.token.length <= 200) {
      const hash = await sha256(body.token);
      if (!await consumeRateLimit(admin, "contract-pdf:token:" + hash, 8)) {
        return json({ error: "Limite de geração de PDF para este contrato atingido. Aguarde um minuto." }, 429);
      }
      const { data, error } = await admin.from("rental_contracts")
        .select("id,company_id,contract_number,status,contract_snapshot,signed_at,signer_name,signer_document,signer_phone,signature_svg,consent_text,signed_pdf_path,rental_id,owner_signed_at,owner_signer_name,owner_signer_document,owner_signature_svg,owner_consent_text,token_expires_at")
        .eq("token_hash", hash).eq("status", "signed").maybeSingle();
      if (error || !data) return json({ error: "Contrato assinado nao encontrado para este link." }, 404);
      // Signed contracts remain available through their original bearer link;
      // expiry applies only before signature, not to the executed agreement.
      contract = data as ContractRow;
    } else if (typeof body.contract_id === "string") {
      const authHeader = req.headers.get("Authorization") ?? "";
      if (!authHeader.startsWith("Bearer ")) return json({ error: "Sessao necessaria para gerar o documento." }, 401);
      const userClient = createClient(url, anonKey, {
        global: { headers: { Authorization: authHeader } },
        auth: { autoRefreshToken: false, persistSession: false },
      });
      const { data: userData, error: userError } = await userClient.auth.getUser();
      if (userError || !userData.user) return json({ error: "Sessao invalida." }, 401);
      if (!await consumeRateLimit(admin, "contract-pdf:user:" + userData.user.id, 12)) {
        return json({ error: "Limite de geração de PDF da conta atingido. Aguarde um minuto." }, 429);
      }
      const { data: row, error } = await userClient.from("rental_contracts")
        .select("id,company_id,contract_number,status,contract_snapshot,signed_at,signer_name,signer_document,signer_phone,signature_svg,consent_text,signed_pdf_path,rental_id,owner_signed_at,owner_signer_name,owner_signer_document,owner_signature_svg,owner_consent_text")
        .eq("id", body.contract_id).eq("status", "signed").maybeSingle();
      if (error || !row) return json({ error: "Contrato assinado nao encontrado ou sem permissao." }, 404);
      const { data: membership } = await userClient.from("company_members")
        .select("role").eq("company_id", row.company_id).eq("user_id", userData.user.id).maybeSingle();
      if (!membership || !["owner", "admin"].includes(membership.role)) {
        return json({ error: "Somente o administrador da empresa pode recuperar o PDF." }, 403);
      }
      contract = row as ContractRow;
    } else {
      return json({ error: "Informe um link de assinatura valido ou um contrato." }, 400);
    }

    const path = contract.company_id + "/" + contract.id + "/contrato-assinado-kidsloc.pdf";
    const bucket = admin.storage.from("rental-contracts");
    const folder = contract.company_id + "/" + contract.id;
    const { data: existingFiles, error: listError } = await bucket.list(folder, {
      limit: 100, search: "contrato-assinado-kidsloc.pdf",
    });
    if (listError) return json({ error: "Nao foi possivel verificar o PDF assinado existente. O documento nao foi alterado." }, 500);

    const existingPdf = (existingFiles ?? []).some((file) => file.name === "contrato-assinado-kidsloc.pdf");
    if (!existingPdf) {
      // Only reconstruct when the evidence file is genuinely absent. Never
      // overwrite an existing signed PDF during an ordinary download request.
      const bytes = await buildPdf(contract);
      const { error: uploadError } = await bucket.upload(path, bytes, {
        contentType: "application/pdf", upsert: false,
      });
      if (uploadError) return json({ error: "Nao foi possivel recuperar o PDF assinado." }, 500);
    }

    const { error: updateError } = await admin.from("rental_contracts")
      .update({ signed_pdf_path: path, updated_at: new Date().toISOString() })
      .eq("id", contract.id).eq("status", "signed");
    if (updateError) return json({ error: "PDF disponivel, mas nao foi possivel vincular ao contrato." }, 500);
    const { data: signed, error: signedError } = await bucket.createSignedUrl(path, 3600);
    if (signedError || !signed?.signedUrl) return json({ error: "PDF armazenado, mas nao foi possivel criar o link de acesso." }, 500);
    return json({ success: true, signed_url: signed.signedUrl, recovered: !existingPdf });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Nao foi possivel gerar o PDF." }, 400);
  }
});
