// Envio de notificações (e-mail via Gmail e WhatsApp via Evolution API).
// Arquivos em api/_lib não viram rotas na Vercel (pastas com "_" são ignoradas).
import nodemailer from 'nodemailer';

const BRAND = 'Chácara Santa Fé';

function supabaseHeaders(key) {
  return { apikey: key, Authorization: `Bearer ${key}` };
}

export function getSupabaseEnv() {
  return {
    supabaseUrl: process.env.VITE_SUPABASE_URL,
    supabaseKey: process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY
  };
}

// ---------- Utilitários ----------

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// "2027-03-20" -> "20/03/2027"
export function formatDateBR(dateStr) {
  const m = String(dateStr || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(dateStr || '');
}

function formatMoney(value) {
  const n = Number(value || 0);
  return n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

// Deixa só dígitos e garante o código do Brasil (55) na frente.
export function normalizePhone(raw) {
  let digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10 || digits.length === 11) digits = `55${digits}`;
  return digits.length >= 12 ? digits : '';
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim());
}

// ---------- Contatos (salvos na aba Notificações do painel) ----------

export async function getContacts() {
  const { supabaseUrl, supabaseKey } = getSupabaseEnv();
  if (!supabaseUrl || !supabaseKey) return {};
  try {
    const r = await fetch(`${supabaseUrl}/rest/v1/system_settings?id=eq.general&select=contacts_config`, {
      headers: supabaseHeaders(supabaseKey)
    });
    const rows = await r.json();
    return (Array.isArray(rows) && rows[0]?.contacts_config) || {};
  } catch (e) {
    console.error('Erro ao ler contatos do Supabase:', e);
    return {};
  }
}

// ---------- Canais ----------

export function isEmailConfigured() {
  return Boolean(process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD);
}

export function isWhatsAppConfigured() {
  return Boolean(process.env.EVOLUTION_API_URL && process.env.EVOLUTION_API_KEY && process.env.EVOLUTION_INSTANCE);
}

let transporter = null;
function getTransporter() {
  if (!transporter) {
    transporter = nodemailer.createTransport({
      service: 'gmail',
      auth: {
        user: process.env.GMAIL_USER,
        pass: String(process.env.GMAIL_APP_PASSWORD || '').replace(/\s/g, '')
      },
      connectionTimeout: 8000,
      greetingTimeout: 8000,
      socketTimeout: 10000
    });
  }
  return transporter;
}

export async function sendEmail({ to, subject, html, replyTo, attachments }) {
  if (!isEmailConfigured()) throw new Error('E-mail não configurado (GMAIL_USER / GMAIL_APP_PASSWORD)');
  if (!isValidEmail(to)) throw new Error(`E-mail inválido: ${to}`);
  await getTransporter().sendMail({
    from: `"${BRAND}" <${process.env.GMAIL_USER}>`,
    to,
    subject,
    html,
    replyTo: isValidEmail(replyTo) ? replyTo : undefined,
    attachments
  });
}

export async function sendWhatsApp(rawNumber, text) {
  if (!isWhatsAppConfigured()) throw new Error('WhatsApp não configurado (EVOLUTION_API_URL / EVOLUTION_API_KEY / EVOLUTION_INSTANCE)');
  const number = normalizePhone(rawNumber);
  if (!number) throw new Error(`Número de WhatsApp inválido: ${rawNumber}`);

  const baseUrl = process.env.EVOLUTION_API_URL.replace(/\/+$/, '');
  const instance = encodeURIComponent(process.env.EVOLUTION_INSTANCE);
  const r = await fetch(`${baseUrl}/message/sendText/${instance}`, {
    method: 'POST',
    headers: { apikey: process.env.EVOLUTION_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ number, text }),
    signal: AbortSignal.timeout(10000)
  });
  if (!r.ok) {
    const body = await r.text().catch(() => '');
    throw new Error(`Evolution API respondeu ${r.status}: ${body.slice(0, 200)}`);
  }
}

// ---------- Sininho ----------

// audience: 'todos' (proprietário, gerente e técnico) ou 'tecnico' (só a equipe técnica)
export async function createAdminNotification({ title, message, type = 'system', booking_id = null, audience = 'todos' }) {
  const { supabaseUrl, supabaseKey } = getSupabaseEnv();
  if (!supabaseUrl || !supabaseKey) return;
  await fetch(`${supabaseUrl}/rest/v1/admin_notifications`, {
    method: 'POST',
    headers: { ...supabaseHeaders(supabaseKey), 'Content-Type': 'application/json' },
    body: JSON.stringify({ title, message, type, booking_id, is_read: false, ...(audience !== 'todos' ? { audience } : {}) })
  }).catch((e) => console.error('Erro ao criar notificação no sininho:', e));
}

// ---------- Modelos de mensagem ----------

function emailLayout(innerHtml) {
  return `<!doctype html><html><body style="margin:0;background:#F6F8F3;font-family:Arial,Helvetica,sans-serif;color:#0F2A1F">
  <div style="max-width:560px;margin:0 auto;padding:24px">
    <div style="background:#0F2A1F;color:#fff;padding:20px 24px;border-radius:16px 16px 0 0">
      <div style="font-size:20px;font-weight:bold">${BRAND}</div>
    </div>
    <div style="background:#fff;padding:24px;border-radius:0 0 16px 16px;border:1px solid #e3e8e0;border-top:none">
      ${innerHtml}
    </div>
  </div></body></html>`;
}

function detailsTable(rows) {
  return `<table style="width:100%;border-collapse:collapse;margin:16px 0;font-size:14px">${rows
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(
      ([k, v]) =>
        `<tr><td style="padding:8px 0;color:#58695F;width:45%">${escapeHtml(k)}</td><td style="padding:8px 0;font-weight:bold">${escapeHtml(v)}</td></tr>`
    )
    .join('')}</table>`;
}

function bookingRows(b, amount) {
  return [
    ['Data do evento', formatDateBR(b.date)],
    ['Tipo de evento', b.event_type],
    ['Convidados', b.guests],
    ['Valor pago', formatMoney(amount)],
    ['Código da reserva', String(b.id || '').slice(0, 8).toUpperCase()]
  ];
}

function clientEmail(b, amount, contacts) {
  const firstName = String(b.name || 'Cliente').split(' ')[0];
  const contactPhone = contacts.managerWhatsapp || contacts.ownerWhatsapp;
  return {
    subject: `✅ Reserva confirmada - ${formatDateBR(b.date)} | ${BRAND}`,
    html: emailLayout(`
      <h2 style="margin:0 0 8px">Olá, ${escapeHtml(firstName)}! Sua data está confirmada 🎉</h2>
      <p style="line-height:1.6;margin:0">Recebemos a confirmação do seu pagamento e a data
      <strong>${escapeHtml(formatDateBR(b.date))}</strong> está reservada exclusivamente para você na ${BRAND}.</p>
      ${detailsTable(bookingRows(b, amount))}
      <p style="line-height:1.6">Guarde este e-mail como comprovante. Nossa equipe entrará em contato para alinhar os detalhes do seu evento.</p>
      ${contactPhone ? `<p style="line-height:1.6">Dúvidas? Fale com a gente no WhatsApp: <a href="https://wa.me/${normalizePhone(contactPhone)}" style="color:#0F2A1F;font-weight:bold">${escapeHtml(contactPhone)}</a></p>` : ''}
      <p style="margin-top:24px">Até breve!<br><strong>Equipe ${BRAND}</strong></p>
    `)
  };
}

function teamEmail(b, amount, payment) {
  return {
    subject: `💰 Nova reserva confirmada: ${b.name || 'Cliente'} - ${formatDateBR(b.date)}`,
    html: emailLayout(`
      <h2 style="margin:0 0 8px">Pagamento aprovado e reserva confirmada</h2>
      <p style="line-height:1.6;margin:0">O Mercado Pago confirmou o pagamento e a data já foi bloqueada na agenda.</p>
      ${detailsTable([
        ['Cliente', b.name],
        ['WhatsApp', b.whatsapp],
        ['E-mail', b.email],
        ...bookingRows(b, amount),
        ['Cupom', b.coupon_code],
        ['Forma de pagamento', payment?.payment_method_id],
        ['ID do pagamento (Mercado Pago)', payment?.id]
      ])}
    `)
  };
}

function clientWhatsApp(b, amount) {
  const firstName = String(b.name || 'Cliente').split(' ')[0];
  return [
    `Olá, ${firstName}! 🎉`,
    ``,
    `Seu pagamento foi aprovado e sua reserva na *${BRAND}* está *confirmada*!`,
    ``,
    `📅 Data: *${formatDateBR(b.date)}*`,
    `🎊 Evento: ${b.event_type || '-'}`,
    `👥 Convidados: ${b.guests || '-'}`,
    `💰 Valor pago: ${formatMoney(amount)}`,
    ``,
    `Em breve nossa equipe entra em contato para alinhar os detalhes. Obrigado pela confiança! 🌿`
  ].join('\n');
}

function teamWhatsApp(b, amount, payment) {
  return [
    `💰 *Nova reserva confirmada!*`,
    ``,
    `👤 Cliente: ${b.name || '-'}`,
    `📱 WhatsApp: ${b.whatsapp || '-'}`,
    b.email ? `✉️ E-mail: ${b.email}` : null,
    `📅 Data: *${formatDateBR(b.date)}*`,
    `🎊 Evento: ${b.event_type || '-'} (${b.guests || '-'})`,
    `💵 Valor: ${formatMoney(amount)}${b.coupon_code ? ` (cupom ${b.coupon_code})` : ''}`,
    payment?.payment_method_id ? `💳 Pagamento: ${payment.payment_method_id}` : null,
    ``,
    `A data já foi bloqueada na agenda.`
  ]
    .filter((l) => l !== null)
    .join('\n');
}

// ---------- Orquestração ----------

async function runJobs(jobs) {
  const results = await Promise.allSettled(jobs.map((j) => j.run()));
  const failures = [];
  results.forEach((r, i) => {
    if (r.status === 'rejected') {
      failures.push(`${jobs[i].label}: ${r.reason?.message || r.reason}`);
      console.error(`Falha ao notificar (${jobs[i].label}):`, r.reason);
    }
  });
  return { sent: results.length - failures.length, failures };
}

/**
 * Dispara e-mail + WhatsApp para proprietário, gerente comercial e cliente.
 * Canais não configurados são ignorados silenciosamente; falhas reais vão para o sininho.
 */
export async function notifyBookingConfirmed(booking, payment) {
  const contacts = await getContacts();
  const amount = payment?.transaction_amount ?? booking.amount;
  const emailOn = isEmailConfigured();
  const waOn = isWhatsAppConfigured();
  const jobs = [];

  const team = [
    { role: 'Proprietário', email: contacts.ownerEmail, whatsapp: contacts.ownerWhatsapp },
    { role: 'Gerente comercial', email: contacts.managerEmail, whatsapp: contacts.managerWhatsapp }
  ];

  // Evita mensagens duplicadas quando proprietário e gerente usam o mesmo contato
  const seenEmails = new Set();
  const seenPhones = new Set();

  for (const person of team) {
    const email = String(person.email || '').trim().toLowerCase();
    const phone = normalizePhone(person.whatsapp);
    if (emailOn && email && !seenEmails.has(email)) {
      seenEmails.add(email);
      const msg = teamEmail(booking, amount, payment);
      jobs.push({ label: `E-mail ${person.role}`, run: () => sendEmail({ to: email, ...msg, replyTo: booking.email }) });
    }
    if (waOn && phone && !seenPhones.has(phone)) {
      seenPhones.add(phone);
      jobs.push({ label: `WhatsApp ${person.role}`, run: () => sendWhatsApp(phone, teamWhatsApp(booking, amount, payment)) });
    }
  }

  if (emailOn && isValidEmail(booking.email)) {
    const msg = clientEmail(booking, amount, contacts);
    jobs.push({
      label: 'E-mail cliente',
      run: () => sendEmail({ to: booking.email.trim(), ...msg, replyTo: contacts.managerEmail || contacts.ownerEmail })
    });
  }
  if (waOn && normalizePhone(booking.whatsapp)) {
    jobs.push({ label: 'WhatsApp cliente', run: () => sendWhatsApp(booking.whatsapp, clientWhatsApp(booking, amount)) });
  }

  const result = await runJobs(jobs);

  if (result.failures.length > 0) {
    await createAdminNotification({
      title: '⚠️ Falha ao enviar avisos da reserva',
      message: `Reserva de ${booking.name || 'Cliente'} (${formatDateBR(booking.date)}). ${result.failures.join(' | ')}`,
      type: 'system',
      booking_id: booking.id
    });
  }
  return result;
}

// ---------- Data ocupada e remarcação ----------

function teamEmails(contacts) {
  return [...new Set([contacts.ownerEmail, contacts.managerEmail].map((e) => String(e || '').trim().toLowerCase()).filter(isValidEmail))];
}

async function sendAll(jobs, booking, falhaTitulo) {
  const result = await runJobs(jobs);
  if (result.failures.length > 0) {
    await createAdminNotification({
      title: falhaTitulo,
      message: `Reserva de ${booking.name || 'Cliente'} (${formatDateBR(booking.date)}). ${result.failures.join(' | ')}`,
      type: 'system',
      booking_id: booking.id
    });
  }
  return result;
}

/** Pagamento aprovado para uma data que já estava ocupada: avisa equipe e cliente (sem prometer estorno). */
export async function notifyDateConflict(booking, payment) {
  if (!isEmailConfigured()) return { sent: 0, failures: [] };
  const contacts = await getContacts();
  const contactPhone = contacts.managerWhatsapp || contacts.ownerWhatsapp;
  const firstName = String(booking.name || 'Cliente').split(' ')[0];
  const jobs = [];

  const teamHtml = emailLayout(`
    <h2 style="margin:0 0 8px;color:#A33434">Pagamento recebido para uma data já ocupada</h2>
    <p style="line-height:1.6;margin:0">O cliente abaixo pagou, mas a data já havia sido reservada por outra pessoa.
    A reserva <strong>não foi confirmada</strong>. Entre em contato com o cliente para escolher uma nova data e use o botão
    <strong>Remarcar</strong> na lista de reservas do painel.</p>
    ${detailsTable([
      ['Cliente', booking.name],
      ['WhatsApp', booking.whatsapp],
      ['E-mail', booking.email],
      ['Data pedida (ocupada)', formatDateBR(booking.date)],
      ['Tipo de evento', booking.event_type],
      ['Valor pago', formatMoney(payment?.transaction_amount ?? booking.amount)],
      ['ID do pagamento (Mercado Pago)', payment?.id]
    ])}`);
  for (const to of teamEmails(contacts)) {
    jobs.push({ label: `E-mail equipe ${to}`, run: () => sendEmail({ to, subject: `⚠️ Data já ocupada: ${booking.name || 'Cliente'} pagou para ${formatDateBR(booking.date)}`, html: teamHtml, replyTo: booking.email }) });
  }

  if (isValidEmail(booking.email)) {
    const clientHtml = emailLayout(`
      <h2 style="margin:0 0 8px">Olá, ${escapeHtml(firstName)}! Recebemos o seu pagamento 🌿</h2>
      <p style="line-height:1.6;margin:0">Seu pagamento foi recebido com sucesso. Porém, no mesmo momento, a data
      <strong>${escapeHtml(formatDateBR(booking.date))}</strong> acabou de ser reservada por outro cliente.</p>
      <p style="line-height:1.6">Fique tranquilo(a): <strong>o valor pago está garantido</strong>. Nossa equipe vai entrar em contato
      pelo WhatsApp para combinar uma nova data para o seu evento.</p>
      ${detailsTable([
        ['Data pedida', formatDateBR(booking.date)],
        ['Tipo de evento', booking.event_type],
        ['Valor pago', formatMoney(payment?.transaction_amount ?? booking.amount)]
      ])}
      ${contactPhone ? `<p style="line-height:1.6">Se preferir, fale com a gente agora: <a href="https://wa.me/${normalizePhone(contactPhone)}" style="color:#0F2A1F;font-weight:bold">${escapeHtml(contactPhone)}</a></p>` : ''}
      <p style="margin-top:24px">Pedimos desculpas pelo transtorno.<br><strong>Equipe ${BRAND}</strong></p>`);
    jobs.push({
      label: 'E-mail cliente',
      run: () => sendEmail({ to: booking.email.trim(), subject: `Recebemos seu pagamento · vamos combinar uma nova data | ${BRAND}`, html: clientHtml, replyTo: contacts.managerEmail || contacts.ownerEmail })
    });
  }
  return sendAll(jobs, booking, '⚠️ Falha ao enviar aviso de data ocupada');
}

/** Reserva remarcada para outra data: confirma ao cliente e avisa a equipe. */
export async function notifyRescheduled(booking, oldDate) {
  if (!isEmailConfigured()) return { sent: 0, failures: [] };
  const contacts = await getContacts();
  const firstName = String(booking.name || 'Cliente').split(' ')[0];
  const jobs = [];
  if (isValidEmail(booking.email)) {
    const html = emailLayout(`
      <h2 style="margin:0 0 8px">Olá, ${escapeHtml(firstName)}! Sua nova data está confirmada 🎉</h2>
      <p style="line-height:1.6;margin:0">Sua reserva na ${BRAND} foi remarcada e está <strong>confirmada</strong> para
      <strong>${escapeHtml(formatDateBR(booking.date))}</strong>.</p>
      ${detailsTable([
        ['Nova data', formatDateBR(booking.date)],
        ['Data anterior', formatDateBR(oldDate)],
        ['Tipo de evento', booking.event_type],
        ['Convidados', booking.guests],
        ['Valor pago', formatMoney(booking.amount)],
        ['Código da reserva', String(booking.id || '').slice(0, 8).toUpperCase()]
      ])}
      <p style="margin-top:24px">Até breve!<br><strong>Equipe ${BRAND}</strong></p>`);
    jobs.push({ label: 'E-mail cliente', run: () => sendEmail({ to: booking.email.trim(), subject: `✅ Reserva remarcada para ${formatDateBR(booking.date)} | ${BRAND}`, html, replyTo: contacts.managerEmail || contacts.ownerEmail }) });
  }
  const teamHtml = emailLayout(`<h2 style="margin:0 0 8px">Reserva remarcada</h2>
    ${detailsTable([['Cliente', booking.name], ['WhatsApp', booking.whatsapp], ['Data anterior', formatDateBR(oldDate)], ['Nova data', formatDateBR(booking.date)], ['Valor pago', formatMoney(booking.amount)]])}`);
  for (const to of teamEmails(contacts)) {
    jobs.push({ label: `E-mail equipe ${to}`, run: () => sendEmail({ to, subject: `📅 Reserva remarcada: ${booking.name || 'Cliente'} → ${formatDateBR(booking.date)}`, html: teamHtml }) });
  }
  return sendAll(jobs, booking, '⚠️ Falha ao enviar aviso de remarcação');
}

/** Envia uma mensagem de teste somente para os contatos cadastrados (proprietário e gerente). */
export async function sendTestNotifications() {
  const contacts = await getContacts();
  const jobs = [];
  const text = `✅ Teste de notificação da ${BRAND}.\nSe você recebeu esta mensagem, os avisos de reservas confirmadas estão funcionando.`;
  const html = emailLayout(`<h2 style="margin:0 0 8px">Teste de notificação ✅</h2>
    <p style="line-height:1.6">Se você recebeu este e-mail, os avisos de reservas confirmadas da ${BRAND} estão funcionando.</p>`);

  const emails = new Set([contacts.ownerEmail, contacts.managerEmail].map((e) => String(e || '').trim().toLowerCase()).filter(Boolean));
  const phones = new Set([contacts.ownerWhatsapp, contacts.managerWhatsapp].map(normalizePhone).filter(Boolean));

  if (isEmailConfigured()) {
    emails.forEach((to) => jobs.push({ label: `E-mail ${to}`, run: () => sendEmail({ to, subject: `Teste de notificação | ${BRAND}`, html }) }));
  }
  if (isWhatsAppConfigured()) {
    phones.forEach((n) => jobs.push({ label: `WhatsApp ${n}`, run: () => sendWhatsApp(n, text) }));
  }

  const result = await runJobs(jobs);
  return {
    emailConfigured: isEmailConfigured(),
    whatsappConfigured: isWhatsAppConfigured(),
    attempted: jobs.length,
    ...result
  };
}
