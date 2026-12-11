import type { LoginProblem } from "@/lib/login-errors";
import { PendingGoogleButton } from "./PendingGoogleButton";

export type SignInAction = (formData: FormData) => void | Promise<void>;

const notices: Record<LoginProblem, { title: string; text: string }> = {
  // PRD req. 5: explain that Pinbox needs read-only access to work, with a retry button.
  "gmail-declined": {
    title: "O Pinbox precisa ler seu Gmail para funcionar",
    text: "Sem essa permissão, não temos como resumir seus e-mails. Na tela do Google, deixe marcada a opção de ver seus e-mails do Gmail. O acesso é somente leitura: o Pinbox nunca envia, apaga ou altera nada.",
  },
  failed: {
    title: "Não foi possível entrar",
    text: "Algo deu errado na volta do Google. Tente de novo; se continuar, espere alguns minutos.",
  },
};

/** The sign-in form, with an explanation above it when the last attempt didn't finish. */
export function LoginCta({
  action,
  problem,
  disconnected = false,
}: {
  action: SignInAction;
  problem: LoginProblem | null;
  /** Just used "Desconectar Gmail" (10.2). */
  disconnected?: boolean;
}) {
  const notice = problem ? notices[problem] : null;
  return (
    <>
      {disconnected && !notice && (
        <div role="status" className="flex flex-col gap-1 rounded-m bg-white p-4">
          <p className="text-body-m font-bold">Gmail desconectado</p>
          <p className="text-body-s">
            O Pinbox não lê mais a sua caixa e está apagando os post-its, resumos, contatos e
            quadros feitos a partir dos seus e-mails. Para voltar, é só entrar com Google de novo.
          </p>
        </div>
      )}
      {notice && (
        // role="alert": read out as soon as the page loads after Google sends the user back.
        <div role="alert" className="flex flex-col gap-1 rounded-m bg-white p-4">
          <p className="text-body-m font-bold">{notice.title}</p>
          <p className="text-body-s">{notice.text}</p>
        </div>
      )}
      <form action={action}>
        <PendingGoogleButton label={notice ? "Tentar de novo" : "Entrar com Google"} />
      </form>
    </>
  );
}
