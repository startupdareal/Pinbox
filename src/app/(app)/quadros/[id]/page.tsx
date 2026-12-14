import type { Metadata } from "next";
import { Suspense } from "react";
import { BoardActions } from "@/components/boards/BoardActions";
import { BoardBuilding } from "@/components/boards/BoardBuilding";
import { CustomBoardScreen } from "@/components/boards/CustomBoardScreen";
import { getContact, getFeatures } from "@/server/account/features";
import { requireUser } from "@/server/auth/session";
import { getCustomBoard } from "@/server/queries/custom-board";
import { deleteCustomBoard, editBoardGoal, renameCustomBoard, retryBoardBuild } from "./actions";

export const metadata: Metadata = { title: "Quadro personalizado" };

async function CustomBoard({ params }: { params: PageProps<"/quadros/[id]">["params"] }) {
  const { id } = await params;
  const [{ board, notes, timeZone, tilt, now }, user] = await Promise.all([
    getCustomBoard(id),
    requireUser(),
  ]);
  const features = await getFeatures(user.id);
  if (board.buildState !== "READY") {
    return (
      <BoardBuilding
        boardId={board.id}
        goal={board.goal}
        failed={board.buildState === "FAILED"}
        onRetry={retryBoardBuild}
      />
    );
  }
  return (
    <CustomBoardScreen
      name={board.name}
      goal={board.goal}
      notes={notes}
      timeZone={timeZone}
      tilt={tilt}
      now={now}
      nudgeLocked={features.followUpNudge ? undefined : getContact()}
      actions={
        <BoardActions
          boardId={board.id}
          name={board.name}
          goal={board.goal}
          actions={{
            editGoal: editBoardGoal,
            rename: renameCustomBoard,
            remove: deleteCustomBoard,
          }}
        />
      }
    />
  );
}

export default function CustomBoardPage({ params }: PageProps<"/quadros/[id]">) {
  return (
    <Suspense
      fallback={
        <p aria-busy="true" className="text-body-s">
          Carregando o quadro…
        </p>
      }
    >
      <CustomBoard params={params} />
    </Suspense>
  );
}
