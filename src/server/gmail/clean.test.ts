import { describe, expect, it } from "vitest";
import {
  enAppleReply,
  enNewsletter,
  enOutlookHtmlReply,
  ptGmailForward,
  ptGmailReply,
  ptLatin1,
  ptOutlookPlain,
  sentFromPhone,
  USER_EMAIL,
  withAttachedEmail,
} from "../../../tests/fixtures/gmail-messages";
import {
  cleanBody,
  cleanMessage,
  type CleanMessage,
  estimateTokens,
  fitThread,
  htmlToText,
  MESSAGE_TOKEN_CAP,
  renderMessage,
  stripQuotedReply,
  stripSignature,
  THREAD_TOKEN_BUDGET,
  truncateToTokens,
} from "./clean";
import { parseMessage } from "./parse";

const cleaned = (fixture: Parameters<typeof parseMessage>[0]) =>
  cleanBody(parseMessage(fixture, USER_EMAIL).body);

describe("fixture messages", () => {
  it("pt-BR Gmail reply: keeps the message and sign-off, drops the quote and signature block", () => {
    expect(cleaned(ptGmailReply)).toBe(
      "Olá,\n\nSegue a proposta revisada. Precisamos da sua aprovação até sexta-feira, 5/12.\n\nAtenciosamente,",
    );
  });

  it("English Outlook HTML reply: text only, no signature, logo, link or quoted message", () => {
    const text = cleaned(enOutlookHtmlReply);
    expect(text).toBe(
      "Hi,\n\nPlease find the November invoice attached. Payment is due on December 15.\n\nLet me know if you need a PO number. Portal",
    );
  });

  it("pt-BR ISO-8859-1 message: accents intact, short sign-off kept", () => {
    expect(cleaned(ptLatin1)).toBe("A reunião de pais será amanhã às 19h, no auditório.\n\nAtt.,");
  });

  it("pt-BR Gmail forward: keeps the forwarded content", () => {
    const text = cleaned(ptGmailForward);
    expect(text).toContain("Pode pagar este, por favor?");
    expect(text).toContain("Mensagem encaminhada");
    expect(text).toContain("Seu boleto de R$ 850,00 vence em 10/12/2026.");
  });

  it("phone footer is removed", () => {
    expect(cleaned(sentFromPhone)).toBe("Pago! Segue o comprovante.");
  });

  it('"-- " signature delimiter cuts the rest', () => {
    expect(cleaned(withAttachedEmail)).toBe("See the attached thread for context.");
  });

  it("pt-BR Outlook plain reply: cuts at the underscores and De/Enviado block", () => {
    expect(cleaned(ptOutlookPlain)).toBe(
      "Oi, suas férias de 15/1 a 30/1 foram aprovadas.\n\nObrigada,",
    );
  });

  it("English newsletter: no head, styles, scripts, preheader junk or tracking URLs", () => {
    const text = cleaned(enNewsletter);
    expect(text).not.toMatch(/track\(\)|color:red|https?:|​|͏| /);
    expect(text).toContain("Deals of the week");
    expect(text).toMatch(/Headphones\s+\$59/);
    expect(text).toContain("Shop now");
    expect(text).toContain("Unsubscribe here.");
  });

  it("English Apple Mail reply: drops the cited message", () => {
    expect(cleaned(enAppleReply)).toBe("Looks good to me. Ship it on Thursday.\n\nBest regards,");
  });
});

describe("stripQuotedReply", () => {
  it.each([
    [
      "English one-line header",
      "Sure.\n\nOn Mon, Dec 1, 2026 at 9:00 AM Ana <a@x.com> wrote:\n> old",
    ],
    [
      "English wrapped header",
      "Sure.\n\nOn Mon, Dec 1, 2026 at 9:00 AM Ana Souza <\na@x.com> wrote:\n\n> old",
    ],
    [
      "pt-BR header",
      "Claro.\n\nEm 1 de dez. de 2026, à(s) 09:00, Ana <a@x.com> escreveu:\n> antigo",
    ],
    ["original message marker", "Sure.\n\n-----Original Message-----\nFrom: a@x.com\nold"],
    ["mensagem original", "Claro.\n\n----- Mensagem original -----\nDe: a@x.com\nantigo"],
    ["Outlook block", "Sure.\n\nFrom: Ana Souza\nSent: Monday\nTo: Bob\nSubject: Hi\n\nold"],
    ["Outlook block in bold", "Sure.\n\n*From:* Ana Souza\n*Sent:* Monday\n\nold"],
  ])("cuts at the %s", (_label, input) => {
    expect(stripQuotedReply(input).trim()).toMatch(/^(Sure\.|Claro\.)$/);
  });

  it("removes inline quote lines but keeps the reply between them", () => {
    expect(stripQuotedReply("> Can you come?\nYes, at 3pm.\n> And Ana?\nShe can too.")).toBe(
      "Yes, at 3pm.\nShe can too.",
    );
  });

  it("keeps a message that is only quotes rather than returning nothing", () => {
    expect(stripQuotedReply("> only a quote")).toBe("> only a quote");
  });

  it("keeps forwarded content, including its own From/Sent block", () => {
    const text =
      "FYI\n\nBegin forwarded message:\n\nFrom: Ana <a@x.com>\nDate: Dec 1\nSubject: Plan\n\nThe plan is attached.";
    expect(stripQuotedReply(text)).toBe(text);
  });

  it("doesn't cut a sentence that merely starts with On or Em", () => {
    const text = "On Friday we ship.\nEm janeiro tem reunião.";
    expect(stripQuotedReply(text)).toBe(text);
  });
});

describe("stripSignature", () => {
  it("keeps a sign-off followed by long content (it isn't a signature)", () => {
    const long = "x".repeat(120);
    const text = `Thanks\n${long}\nmore`;
    expect(stripSignature(text)).toBe(text);
  });

  it("ignores a sign-off word early in a long message", () => {
    const body = Array.from({ length: 20 }, (_, i) => `line ${i}`).join("\n");
    const text = `Obrigado\n${body}`;
    expect(stripSignature(text)).toBe(text);
  });

  it.each([
    "Sent from my iPhone",
    "Enviado do meu Galaxy",
    "Get Outlook for Android",
    "Obter o Outlook para iOS",
    "Sent from Mail for Windows",
  ])("removes the footer %j", (footer) => {
    expect(stripSignature(`Ok!\n\n${footer}`).trim()).toBe("Ok!");
  });
});

describe("htmlToText", () => {
  it("decodes entities, keeps line breaks and lists, drops images", () => {
    expect(
      htmlToText(
        "<p>Caf&eacute; &amp; p&atilde;o</p><ul><li>Um</li><li>Dois</li></ul><img src=x alt=logo>",
      ),
    ).toBe("Café & pão\n\n * Um\n * Dois");
  });

  it("drops the Gmail signature block", () => {
    expect(
      htmlToText(
        '<div>Valeu!</div><div class="gmail_signature" data-smartmail="gmail_signature">Ana<br>CEO</div>',
      ),
    ).toBe("Valeu!");
  });

  it("cuts a Gmail reply at the quote", () => {
    expect(
      htmlToText(
        '<div>Combinado.</div><br><div class="gmail_quote"><div class="gmail_attr">Em seg., Ana escreveu:</div><blockquote class="gmail_quote">antigo</blockquote></div>',
      ),
    ).toBe("Combinado.");
  });
});

describe("truncation and budget", () => {
  const msg = (i: number, text: string, isFromUser = false): CleanMessage => ({
    gmailMessageId: `m${i}`,
    sentAt: new Date(Date.UTC(2026, 11, i)),
    from: { name: `Pessoa ${i}`, email: `p${i}@x.com` },
    to: [{ name: null, email: USER_EMAIL }],
    cc: [],
    isFromUser,
    attachmentNames: i === 3 ? ["contrato.pdf"] : [],
    text,
    fullChars: text.length,
  });

  it("cuts long text at a word boundary and marks the cut", () => {
    const text = "palavra ".repeat(100);
    const cut = truncateToTokens(text, 50);
    expect(cut.endsWith("\n[…]")).toBe(true);
    expect(cut.length).toBeLessThanOrEqual(50 * 3 + 4);
    expect(cut).toMatch(/palavra\n\[…\]$/);
    expect(truncateToTokens("curto", 50)).toBe("curto");
  });

  it("caps one message at MESSAGE_TOKEN_CAP", () => {
    const parsed = parseMessage(sentFromPhone, USER_EMAIL);
    const huge = cleanMessage({ ...parsed, body: { format: "plain", text: "a ".repeat(50_000) } });
    expect(estimateTokens(huge.text)).toBeLessThanOrEqual(MESSAGE_TOKEN_CAP + 2);
    expect(huge.text.endsWith("[…]")).toBe(true);
    // The length the user would have read is the cleaned text before the cap.
    expect(huge.fullChars).toBe("a ".repeat(50_000).trim().length);
  });

  it("renders headers, the user marker and attachments", () => {
    expect(renderMessage(msg(3, "Segue o contrato.", true))).toBe(
      [
        "From: Pessoa 3 <p3@x.com> (the user)",
        `To: ${USER_EMAIL}`,
        "Date: 2026-12-03T00:00:00.000Z",
        "Attachments: contrato.pdf",
        "",
        "Segue o contrato.",
      ].join("\n"),
    );
  });

  it("keeps every message, oldest first, when the thread fits", () => {
    const fitted = fitThread("Contrato", [msg(2, "b"), msg(1, "a"), msg(3, "c")]);
    expect(fitted.omitted).toBe(0);
    expect(fitted.messages.map((m) => m.gmailMessageId)).toEqual(["m1", "m2", "m3"]);
    expect(fitted.text).toMatch(/^Subject: Contrato\n\n--- Message 1 of 3 ---/);
    expect(fitted.tokens).toBe(estimateTokens(fitted.text));
    expect(fitted.tokens).toBeLessThanOrEqual(THREAD_TOKEN_BUDGET);
  });

  it("drops the oldest messages first to fit the budget", () => {
    const body = "texto ".repeat(500); // ~1,000 tokens each
    const messages = [1, 2, 3, 4, 5].map((i) => msg(i, `${i}: ${body}`));
    const fitted = fitThread("Longo", messages, 2_500);
    expect(fitted.messages.map((m) => m.gmailMessageId)).toEqual(["m4", "m5"]);
    expect(fitted.omitted).toBe(3);
    expect(fitted.tokens).toBeLessThanOrEqual(2_500);
    expect(fitted.text).toContain("[3 older messages left out]");
    expect(fitted.text).toContain("--- Message 4 of 5 ---");
    expect(fitted.text).toContain("--- Message 5 of 5 ---");
  });

  it("cuts the newest message when it alone is over the budget", () => {
    const fitted = fitThread("Enorme", [msg(1, "velho"), msg(2, "novo ".repeat(5_000))], 1_000);
    expect(fitted.messages.map((m) => m.gmailMessageId)).toEqual(["m2"]);
    expect(fitted.omitted).toBe(1);
    expect(fitted.tokens).toBeLessThanOrEqual(1_000);
    expect(fitted.text).toContain("[…]");
  });

  it("handles an empty thread and a missing subject", () => {
    expect(fitThread("", [])).toMatchObject({
      messages: [],
      omitted: 0,
      text: "Subject: (no subject)",
    });
  });
});
