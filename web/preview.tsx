import "./validation.ts";
import { createRoot } from "react-dom/client";
import { Modes } from "../app/_components/board.tsx";
import { Rehearsal } from "../app/_components/rehearsal.tsx";

const root = document.querySelector("#root")!;
const login = root.hasAttribute("data-login") && location.protocol !== "file:";
createRoot(root).render(
  <Rehearsal
    hostedQuestions={login}
    mode={login ? <Modes practice liveHref="/live" /> : undefined}
  />,
);
