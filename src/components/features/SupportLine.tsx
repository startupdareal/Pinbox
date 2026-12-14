import { lockedCopy } from "@/lib/features";

/**
 * "Fale com o suporte do Pinbox para reativar." (PRD 0010 req. 11, 14): "suporte" is a
 * `mailto:` link when the support e-mail is set, plain words otherwise.
 */
export function SupportLine({ supportEmail }: { supportEmail: string | null }) {
  return (
    <>
      {lockedCopy.supportBefore}
      {supportEmail ? (
        <a href={`mailto:${supportEmail}`} className="font-bold underline">
          {lockedCopy.support}
        </a>
      ) : (
        lockedCopy.support
      )}
      {lockedCopy.supportAfter}
    </>
  );
}
