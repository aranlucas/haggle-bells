import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Board, Hero, type Act } from "../app/_components/board.tsx";
import { Haggle } from "../src/engine.ts";
import { PracticeCaller, practiceBusinesses, practiceJob } from "../src/practice.ts";
import { postsFor, textOf } from "../src/posts.ts";
import { viewOf, type View } from "../src/view.ts";

/** The real board with made-up shops, running in the page. Nothing here can reach a phone. */
let show: () => void = () => {};
const haggle = new Haggle(Haggle.create(practiceJob, practiceBusinesses), new PracticeCaller(750), { changed: () => show() });
const look = () => structuredClone({
  ...viewOf(haggle, { live: false, linked: true }),
  posts: postsFor(haggle.state).map((post) => ({ ...post, text: textOf(post) })),
});

const act: Act = async (action, data) => {
  const id = data["id"] ?? "";

  if (action === "approve") {
    void haggle.approve(id, { opening: data["opening"] ?? "", task: data["task"] ?? "", brief: data.brief, permissions: data.permissions });
  } else if (action === "skip") {
    haggle.skip(id);
  } else if (action === "retry") {
    haggle.retry(id);
  } else if (action === "choose") {
    haggle.choose(data["businessId"] ?? "");
  }

  show();
};

function Preview() {
  const [view, setView] = useState<View>(look);
  useEffect(() => {
    show = () => setView(look());
  }, []);

  return (
    <>
      <Hero view={view} />
      <main><Board view={view} act={act} /></main>
    </>
  );
}

createRoot(document.querySelector("#root")!).render(<Preview />);
