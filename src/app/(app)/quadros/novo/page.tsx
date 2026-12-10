import type { Metadata } from "next";
import { NewBoardScreen, newBoardCopy } from "@/components/boards/NewBoardScreen";
import { buildBoard } from "./actions";

export const metadata: Metadata = { title: newBoardCopy.title };

export default function NewBoardPage() {
  return <NewBoardScreen onBuild={buildBoard} />;
}
