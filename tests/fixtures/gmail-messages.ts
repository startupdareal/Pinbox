import type { GmailMessage, GmailMessagePart } from "@/server/gmail/client";

// Fake Gmail API messages (format "full") shaped like real ones from Gmail, Outlook and
// Apple Mail, in Portuguese and English. All names, addresses and numbers are made up.

export const USER_EMAIL = "voce@exemplo.com.br";

/** Gmail's encoding for part bodies: base64url of the bytes in the part's charset. */
export function encode(text: string, charset: BufferEncoding = "utf8"): string {
  return Buffer.from(text, charset).toString("base64url");
}

type PartOptions = {
  headers?: Record<string, string>;
  filename?: string;
  text?: string;
  charset?: BufferEncoding;
  parts?: GmailMessagePart[];
  attachmentId?: string;
};

export function part(mimeType: string, options: PartOptions = {}): GmailMessagePart {
  const headers = Object.entries(options.headers ?? {}).map(([name, value]) => ({ name, value }));
  return {
    mimeType,
    filename: options.filename ?? "",
    headers,
    body:
      options.text !== undefined
        ? { size: options.text.length, data: encode(options.text, options.charset) }
        : options.attachmentId
          ? { size: 1234, attachmentId: options.attachmentId }
          : { size: 0 },
    ...(options.parts ? { parts: options.parts } : {}),
  };
}

export function message(options: {
  id: string;
  threadId?: string;
  labelIds?: string[];
  internalDate?: string;
  headers: Record<string, string>;
  payload: GmailMessagePart;
}): GmailMessage {
  const headers = Object.entries(options.headers).map(([name, value]) => ({ name, value }));
  return {
    id: options.id,
    threadId: options.threadId ?? "18c0000000000001",
    labelIds: options.labelIds ?? ["INBOX", "UNREAD"],
    internalDate: options.internalDate ?? String(Date.parse("2026-12-01T13:00:00Z")),
    snippet: "",
    payload: { ...options.payload, headers: [...headers, ...(options.payload.headers ?? [])] },
  };
}

const plain = (text: string) =>
  part("text/plain", {
    headers: { "Content-Type": 'text/plain; charset="UTF-8"' },
    text,
  });
const html = (text: string) =>
  part("text/html", {
    headers: { "Content-Type": 'text/html; charset="UTF-8"' },
    text,
  });

// ---------------------------------------------------------------------------

/** pt-BR Gmail reply: wrapped "Em … escreveu:" header, quoted lines, a sign-off block. */
export const ptGmailReply = message({
  id: "18c0000000000a01",
  headers: {
    From: "Carlos Lima <Carlos.Lima@Fornecedor.com.br>",
    To: `"Você Silva" <${USER_EMAIL}>`,
    Cc: 'financeiro@fornecedor.com.br, "Souza, Ana" <ana@empresa.com.br>',
    Subject: "Re: Proposta comercial  - revisão",
    Date: "Mon, 1 Dec 2026 10:00:00 -0300",
  },
  payload: part("multipart/alternative", {
    parts: [
      plain(
        [
          "Olá,",
          "",
          "Segue a proposta revisada. Precisamos da sua aprovação até sexta-feira, 5/12.",
          "",
          "Atenciosamente,",
          "Carlos Lima",
          "Gerente Comercial | Fornecedor Ltda.",
          "(11) 98765-4321",
          "",
          "Em seg., 1 de dez. de 2026 às 09:12, Você Silva <voce@exemplo.com.br>",
          "escreveu:",
          "",
          "> Carlos, pode mandar a versão com o desconto?",
          "> Obrigado!",
        ].join("\r\n"),
      ),
      html("<div>Olá,</div><div>Segue a proposta revisada.</div>"),
    ],
  }),
});

/** English Outlook reply, HTML only, with a signature, a logo and a PDF attached. */
export const enOutlookHtmlReply = message({
  id: "18c0000000000a02",
  headers: {
    From: '"Morgan Lee" <morgan.lee@acme.example>',
    To: USER_EMAIL,
    Subject: "RE: Invoice for November",
  },
  payload: part("multipart/mixed", {
    parts: [
      part("multipart/related", {
        parts: [
          html(
            `<html><head><style>p{margin:0}</style></head><body>
<div class="WordSection1"><p>Hi,</p><p>&nbsp;</p>
<p>Please find the November invoice attached. Payment is due on <b>December&nbsp;15</b>.</p>
<p>Let me know if you need a PO number. <a href="https://acme.example/track?id=1">Portal</a></p>
<div id="Signature"><p>Morgan Lee<br>Accounts Receivable<br><img src="cid:logo001"></p></div>
</div>
<div id="appendonsend"></div>
<hr style="display:inline-block;width:98%">
<div id="divRplyFwdMsg"><b>From:</b> Voce Silva<br><b>Sent:</b> Monday, December 1, 2026<br><b>Subject:</b> Invoice for November</div>
<div><p>Could you resend the invoice?</p></div>
</body></html>`,
          ),
          part("image/png", {
            filename: "image001.png",
            headers: {
              "Content-ID": "<logo001>",
              "Content-Disposition": "inline; filename=image001.png",
            },
            attachmentId: "att-logo",
          }),
        ],
      }),
      part("application/pdf", {
        filename: "Invoice-2026-11.pdf",
        headers: { "Content-Disposition": 'attachment; filename="Invoice-2026-11.pdf"' },
        attachmentId: "att-pdf",
      }),
    ],
  }),
});

/** pt-BR message in ISO-8859-1, with RFC 2047 encoded Subject and From name. */
export const ptLatin1 = message({
  id: "18c0000000000a03",
  headers: {
    From: "=?UTF-8?B?Sm/Do28gU2lsdmE=?= <joao@escola.edu.br>",
    To: USER_EMAIL,
    Subject: "=?ISO-8859-1?Q?Reuni=E3o_de_pais_amanh=E3?=",
  },
  payload: part("multipart/alternative", {
    parts: [
      part("text/plain", {
        headers: { "Content-Type": "text/plain; charset=ISO-8859-1" },
        text: "A reunião de pais será amanhã às 19h, no auditório.\n\nAtt.,\nJoão",
        charset: "latin1",
      }),
      html("<p>A reunião de pais será amanhã às 19h</p>"),
    ],
  }),
});

/** pt-BR Gmail forward: the forwarded content is the substance and must be kept. */
export const ptGmailForward = message({
  id: "18c0000000000a04",
  headers: {
    From: "Ana Souza <ana@empresa.com.br>",
    To: USER_EMAIL,
    Subject: "Fwd: Boleto condomínio dezembro",
  },
  payload: html(
    `<div dir="ltr">Pode pagar este, por favor?<br><br><div class="gmail_quote gmail_quote_container"><div dir="ltr" class="gmail_attr">---------- Mensagem encaminhada ---------<br>De: <b>Administradora</b> &lt;cobranca@adm.example&gt;<br>Data: dom., 30 de nov. de 2026<br>Assunto: Boleto condomínio dezembro<br></div><br><div>Seu boleto de R$ 850,00 vence em 10/12/2026.</div></div></div>`,
  ),
});

/** Sent by the user from a phone. */
export const sentFromPhone = message({
  id: "18c0000000000a05",
  labelIds: ["SENT"],
  headers: {
    From: `Você Silva <${USER_EMAIL.toUpperCase()}>`,
    To: "ana@empresa.com.br",
    Subject: "Re: Boleto",
  },
  payload: plain("Pago! Segue o comprovante.\n\nEnviado do meu iPhone"),
});

/** A forwarded email attached as a file: its own text must not become the body. */
export const withAttachedEmail = message({
  id: "18c0000000000a06",
  headers: { From: "ops@acme.example", To: USER_EMAIL, Subject: "Incident report" },
  payload: part("multipart/mixed", {
    parts: [
      plain("See the attached thread for context.\n\n-- \nAcme Ops\nhttps://acme.example"),
      part("message/rfc822", {
        filename: "original.eml",
        headers: { "Content-Disposition": "attachment; filename=original.eml" },
        parts: [plain("SECRET OLD THREAD TEXT")],
      }),
      part("text/plain", {
        filename: "notes.txt",
        headers: { "Content-Disposition": "attachment; filename=notes.txt" },
        text: "attached file text",
      }),
    ],
  }),
});

/** pt-BR Outlook reply in plain text, with the De/Enviado header block. */
export const ptOutlookPlain = message({
  id: "18c0000000000a07",
  headers: { From: "rh@empresa.com.br", To: USER_EMAIL, Subject: "RES: Férias" },
  payload: plain(
    [
      "Oi, suas férias de 15/1 a 30/1 foram aprovadas.",
      "",
      "Obrigada,",
      "Equipe de RH",
      "",
      "________________________________",
      "De: Você Silva <voce@exemplo.com.br>",
      "Enviado: segunda-feira, 1 de dezembro de 2026 08:00",
      "Para: RH <rh@empresa.com.br>",
      "Assunto: Férias",
      "",
      "Posso tirar férias em janeiro?",
    ].join("\n"),
  ),
});

/** English newsletter: HTML with a hidden preheader, styles and tracking links. */
export const enNewsletter = message({
  id: "18c0000000000a08",
  headers: { From: "News <news@shop.example>", To: USER_EMAIL, Subject: "This week's deals" },
  payload: html(
    `<!doctype html><html><head><title>Deals</title><style>.x{color:red}</style><script>track()</script></head>
<body><div style="display:none">Preview text​‌͏ ͏</div>
<h1>Deals of the week</h1><table><tr><td>Headphones</td><td>$59</td></tr></table>
<p><a href="https://shop.example/c?u=123">Shop now</a></p>
<p>Unsubscribe&nbsp;here.</p></body></html>`,
  ),
});

/** English Apple Mail reply with a blockquote cite, and the standard "On … wrote:" line. */
export const enAppleReply = message({
  id: "18c0000000000a09",
  headers: { From: "sam@studio.example", To: USER_EMAIL, Subject: "Re: Draft" },
  payload: html(
    `<html><body><div>Looks good to me. Ship it on Thursday.</div><div><br></div><div>Best regards,</div><div>Sam</div><div><br><blockquote type="cite"><div>On Dec 1, 2026, at 9:00 AM, Você &lt;voce@exemplo.com.br&gt; wrote:</div><div>Here is the draft.</div></blockquote></div></body></html>`,
  ),
});

// ---------------------------------------------------------------------------
// "Aguardando resposta" (PRD 0005 req. 19–20): automatic replies and bounces.

/** An Outlook out-of-office reply, recognized by its headers. */
export const outOfOffice = message({
  id: "18c0000000000f01",
  headers: {
    From: "Tomás Ibarra <tomas@northwind.example>",
    To: `<${USER_EMAIL}>`,
    Subject: "Resposta automática: Proposta de renovação",
    Date: "Wed, 09 Dec 2026 10:00:00 -0300",
    "Auto-Submitted": "auto-replied",
    "X-Autoreply": "yes",
  },
  payload: plain("Estou fora do escritório até 14/12, com acesso limitado ao e-mail."),
});

/** An out-of-office reply with no automatic headers: only its subject gives it away. */
export const outOfOfficeBySubject = message({
  id: "18c0000000000f02",
  headers: {
    From: "Lena Fischer <lena@fischer.example>",
    To: `<${USER_EMAIL}>`,
    Subject: "Out of Office: Orçamento",
    Date: "Wed, 09 Dec 2026 10:00:00 -0300",
  },
  payload: plain("I'm away until Monday."),
});

/** Gmail's delivery failure notice. */
export const gmailBounce = message({
  id: "18c0000000000f03",
  headers: {
    From: "Mail Delivery Subsystem <mailer-daemon@googlemail.com>",
    To: `<${USER_EMAIL}>`,
    Subject: "Delivery Status Notification (Failure)",
    Date: "Thu, 03 Dec 2026 14:01:00 -0300",
    "Auto-Submitted": "auto-replied",
    "Content-Type": 'multipart/report; boundary="b1"; report-type=delivery-status',
  },
  payload: part("multipart/report", {
    parts: [
      plain("Address not found."),
      part("message/delivery-status", { text: "Status: 5.1.1" }),
    ],
  }),
});

/** A delivery report from another server, known only by its content type. */
export const reportBounce = message({
  id: "18c0000000000f04",
  headers: {
    From: "Postmaster da Acme <avisos@acme.example>",
    To: `<${USER_EMAIL}>`,
    Subject: "Não entregue: Reembolso",
    Date: "Thu, 03 Dec 2026 14:01:00 -0300",
    "Content-Type": "multipart/report; report-type=delivery-status; boundary=x",
  },
  payload: part("multipart/report", { parts: [plain("Mensagem não entregue.")] }),
});
