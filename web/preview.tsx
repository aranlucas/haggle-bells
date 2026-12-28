import "./validation.ts";
import { createRoot } from "react-dom/client";
import { HostedPractice } from "../app/_components/hosted.tsx";
import { Rehearsal } from "../app/_components/rehearsal.tsx";

const root = document.querySelector("#root")!;
const login = root.hasAttribute("data-login") && location.protocol !== "file:";
createRoot(root).render(login ? <HostedPractice /> : <Rehearsal />);
