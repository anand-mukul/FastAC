import { useEffect, useState } from "react";
import styles from "./demo.module.css";

const views = [
  { id: "multifile", name: "Multi-file edits", description: "Review each change in a React project, then run it in Cloud Labs." },
  { id: "clipboard", name: "Smart Clipboard", description: "Preview a snippet before inserting it at the cursor or replacing a file." },
  { id: "screenshots", name: "Screenshots", description: "Explore the side panel in CodeChef Practice and Cloud Labs." },
] as const;

export type View = typeof views[number]["id"];

export function ProductFeatures({ active, select }: { active: View; select: (view: View) => void }) {
  const [vertical, setVertical] = useState(false);
  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 981px)");
    const update = () => setVertical(desktop.matches);
    update();
    desktop.addEventListener("change", update);
    return () => desktop.removeEventListener("change", update);
  }, []);

  return (
    <div role="tablist" aria-orientation={vertical ? "vertical" : "horizontal"} aria-label="Product demo views" className={styles.tabs}>
      {views.map(({ id, name, description }, index) => (
        <button
          key={id}
          type="button"
          role="tab"
          id={"view-" + id}
          aria-controls="product-preview"
          aria-selected={active === id}
          aria-label={name}
          aria-describedby={"about-" + id}
          tabIndex={active === id ? 0 : -1}
          onClick={() => select(id)}
          onKeyDown={event => {
            if (!vertical && (event.key === "ArrowUp" || event.key === "ArrowDown")) return;
            const next = ({
              ArrowLeft: index - 1, ArrowUp: index - 1,
              ArrowRight: index + 1, ArrowDown: index + 1,
              Home: 0, End: views.length - 1,
            } as Record<string, number>)[event.key];
            if (next === undefined) return;
            event.preventDefault();
            const tab = views[(next + views.length) % views.length];
            select(tab.id);
            document.getElementById("view-" + tab.id)?.focus();
          }}
        >
          <span>{name}</span>
          <small id={"about-" + id}>{description}</small>
        </button>
      ))}
    </div>
  );
}
