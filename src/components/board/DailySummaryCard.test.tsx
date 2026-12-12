import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { expectNoAxeViolations } from "../../../tests/axe";
import { DailySummaryCard, nextSummaryAt, periodHeading } from "./DailySummaryCard";

const TZ = "America/Sao_Paulo";
const NOW = new Date("2026-12-10T12:00:00Z"); // 09:00 in São Paulo

describe("periodHeading", () => {
  it.each([
    ["2026-12-09T21:00:00Z", "Desde ontem, 18h"],
    ["2026-12-10T11:00:00Z", "Desde hoje, 8h"],
    ["2026-12-09T21:30:00Z", "Desde ontem, 18h30"],
    ["2026-12-07T11:00:00Z", "Desde 07/12, 8h"],
    ["2025-12-30T11:00:00Z", "Desde 30/12/2025, 8h"],
  ])("%s → %s", (start, heading) => {
    expect(periodHeading(new Date(start), NOW, TZ)).toBe(heading);
  });

  it("uses the user's time zone for the day", () => {
    // 01:30 UTC on the 10th is still the 9th, 22:30, in São Paulo.
    expect(periodHeading(new Date("2026-12-10T01:30:00Z"), NOW, TZ)).toBe("Desde ontem, 22h30");
  });
});

describe("nextSummaryAt", () => {
  it("is today while the time is ahead, tomorrow after it", () => {
    expect(nextSummaryAt("18:00", NOW, TZ)).toBe("hoje às 18:00");
    expect(nextSummaryAt("08:00", NOW, TZ)).toBe("amanhã às 08:00");
    expect(nextSummaryAt("09:00", NOW, TZ)).toBe("amanhã às 09:00");
  });
});

describe("DailySummaryCard (PRD req. 22)", () => {
  it("shows the period, the paragraph and the two counts", async () => {
    const { container } = render(
      <DailySummaryCard
        summary={{ text: "Oito deles importam.", periodStart: "2026-12-09T21:00:00Z" }}
        onBoard={8}
        skipped={1340}
        summaryTime="08:00"
        now={NOW}
        timeZone={TZ}
        week={null}
      />,
    );
    const card = screen.getByRole("region", { name: "Desde ontem, 18h" });
    expect(card).toHaveTextContent("Oito deles importam.");
    const terms = screen.getAllByRole("term").map((t) => t.textContent);
    const values = screen.getAllByRole("definition").map((d) => d.textContent);
    expect(terms).toEqual(["No seu quadro", "Ignorados"]);
    expect(values).toEqual(["8", "1.340"]);
    await expectNoAxeViolations(container);
  });

  it("says when the first summary arrives, with the counts", () => {
    render(
      <DailySummaryCard
        summary={null}
        onBoard={3}
        skipped={0}
        summaryTime="18:00"
        now={NOW}
        timeZone={TZ}
        week={null}
      />,
    );
    expect(screen.getByRole("region", { name: "Resumo do dia" })).toHaveTextContent(
      "Seu primeiro resumo chega hoje às 18:00.",
    );
    expect(screen.getAllByRole("definition").map((d) => d.textContent)).toEqual(["3", "0"]);
  });
});

describe("DailySummaryCard: the last 7 days (PRD 0004 req. 29)", () => {
  function renderWeek(week: { minutes: number; postIts: number; rejected: number } | null) {
    return render(
      <DailySummaryCard
        summary={{ text: "Oito deles importam.", periodStart: "2026-12-09T21:00:00Z" }}
        onBoard={8}
        skipped={134}
        summaryTime="08:00"
        now={NOW}
        timeZone={TZ}
        week={week}
      />,
    );
  }

  it("shows Stats' 7-day numbers, the time in lime, and links to Stats", async () => {
    const { container } = renderWeek({ minutes: 292.2, postIts: 55, rejected: 3 });
    const line = screen.getByText(/Nos últimos 7 dias/);
    expect(line).toHaveTextContent(
      "Nos últimos 7 dias: 4h 52min de volta · 55 post-its, 3 rejeitados · Ver stats",
    );
    expect(within(line).getByText("4h 52min de volta")).toHaveClass("text-primary");
    expect(within(line).getByRole("link", { name: "Ver stats" })).toHaveAttribute("href", "/stats");
    await expectNoAxeViolations(container);
  });

  it("says 'nenhum rejeitado' with no rejections", () => {
    renderWeek({ minutes: 50, postIts: 1, rejected: 0 });
    expect(screen.getByText(/Nos últimos 7 dias/)).toHaveTextContent(
      "Nos últimos 7 dias: 50 min de volta · 1 post-it, nenhum rejeitado · Ver stats",
    );
  });

  it("is hidden with no post-its in the 7 days", () => {
    renderWeek(null);
    expect(screen.queryByText(/Nos últimos 7 dias/)).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Ver stats" })).not.toBeInTheDocument();
  });
});
