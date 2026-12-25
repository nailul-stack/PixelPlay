import { cpSync, mkdirSync } from "node:fs";

mkdirSync("dist", { recursive: true });
for (const path of ["index.html", "HTML", "CSS", "JS", "img"]) {
  cpSync(path, `dist/${path}`, { recursive: true });
}
