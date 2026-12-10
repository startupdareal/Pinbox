import type { Metadata } from "next";
import { Suspense } from "react";
import { ContactsScreen, contactsCopy } from "@/components/contacts/ContactsScreen";
import { getContactsData } from "@/server/queries/contacts";

export const metadata: Metadata = { title: contactsCopy.title };

/** Loads the contacts (request-time data, behind Suspense). */
async function Contacts() {
  const { contacts } = await getContactsData();
  return <ContactsScreen contacts={contacts} />;
}

export default function ContactsPage() {
  return (
    <Suspense fallback={<ContactsLoading />}>
      <Contacts />
    </Suspense>
  );
}

function ContactsLoading() {
  return (
    <div className="flex flex-col gap-8" aria-busy="true">
      <h1 className="text-heading-h4">{contactsCopy.title}</h1>
      <p className="text-body-s">Carregando seus contatos…</p>
    </div>
  );
}
