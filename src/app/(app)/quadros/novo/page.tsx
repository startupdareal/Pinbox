import type { Metadata } from "next";
import { pageTitle } from "@/lib/copy";
import { NewBoardScreen } from "@/components/boards/NewBoardScreen";
import { buildBoard } from "./actions";

export const metadata: Metadata = { title: pageTitle.newBoard };

export default function NewBoardPage() {
  return <NewBoardScreen onBuild={buildBoard} />;
}
