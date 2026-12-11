import { describe, expect, it } from "vitest";
import {
  enNewsletter,
  enOutlookHtmlReply,
  message,
  part,
  ptGmailForward,
  ptGmailReply,
  ptLatin1,
  sentFromPhone,
  USER_EMAIL,
  withAttachedEmail,
} from "../../../tests/fixtures/gmail-messages";
import {
  attachmentNames,
  decodeEncodedWords,
  extractBody,
  parseAddress,
  parseAddressList,
  parseMessage,
} from "./parse";

describe("addresses", () => {
  it.each([
    ["Ana Souza <ana@empresa.com.br>", { name: "Ana Souza", email: "ana@empresa.com.br" }],
    ['"Souza, Ana" <ANA@Empresa.com.br>', { name: "Souza, Ana", email: "ana@empresa.com.br" }],
    ["<ana@empresa.com.br>", { name: null, email: "ana@empresa.com.br" }],
    ["ana@empresa.com.br", { name: null, email: "ana@empresa.com.br" }],
    ["ana@empresa.com.br (Ana Souza)", { name: "Ana Souza", email: "ana@empresa.com.br" }],
    ['"ana@empresa.com.br" <ana@empresa.com.br>', { name: null, email: "ana@empresa.com.br" }],
    ['"Ana \\"Aninha\\" Souza" <ana@x.com>', { name: 'Ana "Aninha" Souza', email: "ana@x.com" }],
    [
      "=?UTF-8?B?Sm/Do28gU2lsdmE=?= <joao@escola.edu.br>",
      { name: "João Silva", email: "joao@escola.edu.br" },
    ],
  ])("parses %s", (input, expected) => {
    expect(parseAddress(input)).toEqual(expected);
  });

  it.each(["undisclosed-recipients:;", "Ana Souza", ""])("ignores %j", (input) => {
    expect(parseAddressList(input)).toEqual([]);
  });

  it("splits lists on commas and semicolons outside quotes and brackets", () => {
    expect(parseAddressList('a@x.com, "Lima, Carlos" <c@x.com>; Bia <b@x.com>,, bad')).toEqual([
      { name: null, email: "a@x.com" },
      { name: "Lima, Carlos", email: "c@x.com" },
      { name: "Bia", email: "b@x.com" },
    ]);
  });
});

describe("encoded words", () => {
  it.each([
    ["=?ISO-8859-1?Q?Reuni=E3o_de_pais?=", "Reunião de pais"],
    ["=?UTF-8?Q?Promo=C3=A7=C3=A3o?=", "Promoção"],
    ["=?utf-8?b?w4lwb2Nh?=", "Época"],
    ["=?UTF-8?B?T2zDoQ==?= =?UTF-8?B?IG11bmRv?=", "Olá mundo"],
    ["Re: =?UTF-8?Q?F=C3=A9rias?= 2027", "Re: Férias 2027"],
    ["Plain subject", "Plain subject"],
    ["=?x-unknown?Q?abc?=", "abc"],
  ])("decodes %s", (input, expected) => {
    expect(decodeEncodedWords(input)).toBe(expected);
  });
});

describe("body", () => {
  it("prefers text/plain in multipart/alternative", () => {
    const body = extractBody(ptGmailReply.payload);
    expect(body.format).toBe("plain");
    expect(body.format === "plain" && body.text).toContain("Segue a proposta revisada");
  });

  it("decodes the part's charset (ISO-8859-1)", () => {
    const body = extractBody(ptLatin1.payload);
    expect(body).toMatchObject({ format: "plain" });
    expect(body.format === "plain" && body.text).toContain("A reunião de pais será amanhã às 19h");
  });

  it("falls back to text/html when there's no plain part", () => {
    expect(extractBody(enOutlookHtmlReply.payload).format).toBe("html");
    expect(extractBody(enNewsletter.payload).format).toBe("html");
  });

  it("falls back to HTML when the plain part is empty", () => {
    const payload = part("multipart/alternative", {
      parts: [part("text/plain", { text: "  \n" }), part("text/html", { text: "<p>Oi</p>" })],
    });
    expect(extractBody(payload)).toEqual({ format: "html", html: "<p>Oi</p>" });
  });

  it("never reads attachments, not even attached text files or emails", () => {
    const body = extractBody(withAttachedEmail.payload);
    expect(body.format === "plain" && body.text).toContain("See the attached thread");
    expect(JSON.stringify(body)).not.toContain("SECRET OLD THREAD TEXT");
    expect(JSON.stringify(body)).not.toContain("attached file text");
  });

  it("is none when there's no text at all", () => {
    expect(extractBody(part("image/jpeg", { attachmentId: "x" }))).toEqual({ format: "none" });
    expect(extractBody(undefined)).toEqual({ format: "none" });
  });
});

describe("attachment names", () => {
  it("lists real attachments and skips inline images such as logos", () => {
    expect(attachmentNames(enOutlookHtmlReply.payload)).toEqual(["Invoice-2026-11.pdf"]);
  });

  it("lists attached emails and text files without reading them", () => {
    expect(attachmentNames(withAttachedEmail.payload)).toEqual(["original.eml", "notes.txt"]);
  });

  it("decodes encoded file names", () => {
    const payload = part("multipart/mixed", {
      parts: [
        part("text/plain", { text: "oi" }),
        part("application/pdf", {
          filename: "=?UTF-8?Q?Relat=C3=B3rio.pdf?=",
          attachmentId: "a",
        }),
      ],
    });
    expect(attachmentNames(payload)).toEqual(["Relatório.pdf"]);
  });

  it("is empty for a message without attachments", () => {
    expect(attachmentNames(ptGmailReply.payload)).toEqual([]);
  });
});

describe("parseMessage", () => {
  it("reads headers, addresses, date and labels", () => {
    expect(parseMessage(ptGmailReply, USER_EMAIL)).toMatchObject({
      gmailMessageId: "18c0000000000a01",
      gmailThreadId: "18c0000000000001",
      sentAt: new Date("2026-12-01T13:00:00Z"),
      from: { name: "Carlos Lima", email: "carlos.lima@fornecedor.com.br" },
      to: [{ name: "Você Silva", email: USER_EMAIL }],
      cc: [
        { name: null, email: "financeiro@fornecedor.com.br" },
        { name: "Souza, Ana", email: "ana@empresa.com.br" },
      ],
      subject: "Re: Proposta comercial - revisão",
      labelIds: ["INBOX", "UNREAD"],
      isFromUser: false,
      attachmentNames: [],
    });
  });

  it("decodes an encoded subject and sender name", () => {
    const parsed = parseMessage(ptLatin1, USER_EMAIL);
    expect(parsed.subject).toBe("Reunião de pais amanhã");
    expect(parsed.from).toEqual({ name: "João Silva", email: "joao@escola.edu.br" });
  });

  it("marks the user's own messages by SENT label or From address (D11)", () => {
    expect(parseMessage(sentFromPhone, USER_EMAIL).isFromUser).toBe(true);
    const fromUserNoLabel = message({
      id: "ab",
      labelIds: ["INBOX"],
      headers: { From: `<${USER_EMAIL.toUpperCase()}>`, Subject: "x" },
      payload: part("text/plain", { text: "oi" }),
    });
    expect(parseMessage(fromUserNoLabel, ` ${USER_EMAIL} `).isFromUser).toBe(true);
    expect(parseMessage(ptGmailForward, USER_EMAIL).isFromUser).toBe(false);
  });

  it("uses the Date header when internalDate is missing", () => {
    const noInternal = { ...ptGmailReply, internalDate: undefined };
    expect(parseMessage(noInternal, USER_EMAIL).sentAt).toEqual(new Date("2026-12-01T13:00:00Z"));
  });

  it("copes with a message missing From, Subject and payload", () => {
    const parsed = parseMessage({ id: "ab", threadId: "cd" }, USER_EMAIL);
    expect(parsed).toMatchObject({
      from: { name: null, email: "" },
      subject: "",
      isFromUser: false,
      body: { format: "none" },
      sentAt: new Date(0),
    });
  });
});
