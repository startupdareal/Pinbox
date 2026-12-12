import type { Metadata } from "next";
import { Suspense } from "react";
import { ConversationScreen, conversationCopy } from "@/components/conversation/ConversationScreen";
import { ConversationAside } from "@/components/conversation/ConversationAside";
import { ConversationNudge } from "@/components/conversation/ConversationNudge";
import { markNudgedOffChannel, undoNudgedOffChannel, writeNudge } from "../../quadro/actions";
import { getConversation } from "@/server/queries/conversation";

export const metadata: Metadata = { title: conversationCopy.pageTitle };

/** Loads the conversation (request-time data, behind Suspense); 404 if it isn't the user's. */
async function Conversation({ params }: { params: PageProps<"/conversa/[id]">["params"] }) {
  const { id } = await params;
  const data = await getConversation(id);
  const { awaiting, title } = data.conversation;
  return (
    <ConversationScreen
      {...data}
      aside={<ConversationAside conversation={data.conversation} />}
      nudge={
        awaiting && (
          <ConversationNudge
            target={{ id: awaiting.noteId, title, gmailUrl: awaiting.gmailUrl }}
            due={awaiting.state === "DUE"}
            actions={{
              write: writeNudge,
              offChannel: markNudgedOffChannel,
              undoOffChannel: undoNudgedOffChannel,
            }}
          />
        )
      }
    />
  );
}

export default function ConversationPage({ params }: PageProps<"/conversa/[id]">) {
  return (
    <Suspense
      fallback={
        <div className="flex flex-col gap-8" aria-busy="true">
          <h1 className="text-heading-h4">{conversationCopy.pageTitle}</h1>
          <p className="text-body-s">Carregando a conversa…</p>
        </div>
      }
    >
      <Conversation params={params} />
    </Suspense>
  );
}
