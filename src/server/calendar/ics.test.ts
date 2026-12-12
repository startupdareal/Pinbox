import { describe, expect, it } from "vitest";
import { buildIcs, escapeText, foldLine, icsFileName, offsetMinutes, slugify } from "./ics";

const NOW = new Date("2026-12-10T15:00:00Z");
const options = {
  timeZone: "America/Sao_Paulo",
  conversationUrl: "http://localhost:3000/conversa/t1",
  now: NOW,
};
const event = {
  id: "0190a3c4-1111-7222-8333-944445555666",
  title: "Entrevista: etapa de system design",
  start: new Date("2026-12-10T13:00:00Z"),
  end: new Date("2026-12-10T14:30:00Z"),
  allDay: false,
  location: "Zoom; sala 2, andar 3",
  reason: "A Priya propôs o horário.",
};

describe("buildIcs (PRD 0002 req. 50, D50)", () => {
  it("writes one VEVENT in local time with a minimal VTIMEZONE, CRLF line ends", () => {
    const ics = buildIcs(event, options);
    expect(ics.endsWith("\r\n")).toBe(true);
    expect(ics.replace(/\r\n/g, "")).not.toContain("\n");
    const lines = ics.replace(/\r\n /g, "").split("\r\n");
    expect(lines).toEqual([
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Pinbox//Agenda//PT-BR",
      "CALSCALE:GREGORIAN",
      "METHOD:PUBLISH",
      "BEGIN:VTIMEZONE",
      "TZID:America/Sao_Paulo",
      "BEGIN:STANDARD",
      "DTSTART:19700101T000000",
      "TZOFFSETFROM:-0300",
      "TZOFFSETTO:-0300",
      "END:STANDARD",
      "END:VTIMEZONE",
      "BEGIN:VEVENT",
      "UID:0190a3c4-1111-7222-8333-944445555666@pinbox",
      "DTSTAMP:20261210T150000Z",
      "DTSTART;TZID=America/Sao_Paulo:20261210T100000",
      "DTEND;TZID=America/Sao_Paulo:20261210T113000",
      "SUMMARY:Entrevista: etapa de system design",
      "LOCATION:Zoom\\; sala 2\\, andar 3",
      "DESCRIPTION:A Priya propôs o horário.\\n\\nConversa no Pinbox: http://localhost:3000/conversa/t1",
      "URL:http://localhost:3000/conversa/t1",
      "END:VEVENT",
      "END:VCALENDAR",
      "",
    ]);
  });

  it("uses VALUE=DATE for all-day events, DTEND the day after, and no VTIMEZONE", () => {
    const ics = buildIcs(
      {
        ...event,
        allDay: true,
        location: null,
        start: new Date("2026-12-14T00:00:00Z"),
        end: new Date("2026-12-15T00:00:00Z"),
      },
      options,
    );
    expect(ics).toContain("DTSTART;VALUE=DATE:20261214\r\n");
    expect(ics).toContain("DTEND;VALUE=DATE:20261216\r\n");
    expect(ics).not.toContain("VTIMEZONE");
    expect(ics).not.toContain("LOCATION");
  });

  it("uses the zone's offset at the event's time", () => {
    expect(offsetMinutes(new Date("2026-12-10T13:00:00Z"), "America/Sao_Paulo")).toBe(-180);
    expect(offsetMinutes(new Date("2026-07-10T13:00:00Z"), "America/New_York")).toBe(-240);
    expect(offsetMinutes(new Date("2026-12-10T13:00:00Z"), "Asia/Kolkata")).toBe(330);
    const ics = buildIcs(event, { ...options, timeZone: "Asia/Kolkata" });
    expect(ics).toContain("TZOFFSETTO:+0530");
    expect(ics).toContain("DTSTART;TZID=Asia/Kolkata:20261210T183000");
  });
});

describe("text rules", () => {
  it("escapes backslashes, semicolons, commas and line breaks", () => {
    expect(escapeText("a\\b;c,d\ne\r\nf")).toBe("a\\\\b\\;c\\,d\\ne\\nf");
  });

  it("folds at 75 octets without splitting a character", () => {
    const line = `SUMMARY:${"ã".repeat(60)}`; // 8 + 120 octets
    const folded = foldLine(line);
    const parts = folded.split("\r\n");
    expect(parts.length).toBeGreaterThan(1);
    for (const [i, part] of parts.entries()) {
      expect(new TextEncoder().encode(part).length).toBeLessThanOrEqual(75);
      if (i > 0) expect(part.startsWith(" ")).toBe(true);
    }
    expect(parts.map((p, i) => (i ? p.slice(1) : p)).join("")).toBe(line);
    expect(foldLine("short")).toBe("short");
  });

  it("names the file from the title", () => {
    expect(slugify("Entrevista: etapa de system design")).toBe("entrevista-etapa-de-system-design");
    expect(slugify("Reunião às 15h — São Paulo!")).toBe("reuniao-as-15h-sao-paulo");
    expect(slugify("???")).toBe("evento");
    expect(icsFileName("Almoço")).toBe("pinbox-almoco.ics");
  });
});
