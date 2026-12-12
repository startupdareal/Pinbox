import type { Metadata } from "next";
import { Suspense } from "react";
import { AgendaScreen, agendaCopy } from "@/components/agenda/AgendaScreen";
import { pageTitle } from "@/lib/copy";
import { parseAgendaParams } from "@/lib/agenda";
import { getAgendaData } from "@/server/queries/agenda";

export const metadata: Metadata = { title: pageTitle.agenda };

/** The week or list in the URL (D52), read at request time behind Suspense. */
async function Agenda({ searchParams }: { searchParams: PageProps<"/agenda">["searchParams"] }) {
  const params = await searchParams;
  const data = await getAgendaData((today) => parseAgendaParams(params, today));
  return <AgendaScreen key={`${data.params.view}-${data.params.week}`} data={data} />;
}

export default function AgendaPage({ searchParams }: PageProps<"/agenda">) {
  return (
    <Suspense fallback={<AgendaLoading />}>
      <Agenda searchParams={searchParams} />
    </Suspense>
  );
}

function AgendaLoading() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true">
      <header className="flex flex-col gap-2">
        <h1 className="text-heading-h4">{agendaCopy.title}</h1>
        <p className="max-w-[760px] text-body-m">{agendaCopy.subtitle}</p>
      </header>
      <p className="text-body-s">Carregando seus compromissos…</p>
    </div>
  );
}
