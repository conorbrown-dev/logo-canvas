import { useEffect, useState } from "react";
import { Home } from "./pages/Home";
import { Editor } from "./editor/Editor";

// Hash routes: "#/" is the design list, "#/d/<id>" opens a design.
function readRoute(): { page: "home" } | { page: "editor"; id: string } {
  const m = location.hash.match(/^#\/d\/([\w-]+)/);
  return m ? { page: "editor", id: m[1] } : { page: "home" };
}

export function navigate(hash: string) {
  location.hash = hash;
}

export function App() {
  const [route, setRoute] = useState(readRoute);
  useEffect(() => {
    const on = () => setRoute(readRoute());
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return route.page === "editor" ? <Editor key={route.id} id={route.id} /> : <Home />;
}
