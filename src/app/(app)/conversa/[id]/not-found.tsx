import Link from "next/link";
import { conversationCopy } from "@/components/conversation/ConversationScreen";
import { routes } from "@/lib/routes";

/** Another user's thread, one without a note, or a bad id: all look the same (7.1). */
export default function ConversationNotFound() {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-heading-h4">{conversationCopy.notFoundTitle}</h1>
      <p className="text-body-m">{conversationCopy.notFoundText}</p>
      <Link href={routes.board} className="self-start text-body-s font-bold">
        <span aria-hidden="true">← </span>
        {conversationCopy.backToBoard}
      </Link>
    </div>
  );
}
