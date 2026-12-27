import "./validation.ts";
import { createRoot } from "react-dom/client";
import { Rehearsal } from "../app/_components/rehearsal.tsx";

createRoot(document.querySelector("#root")!).render(<Rehearsal />);
