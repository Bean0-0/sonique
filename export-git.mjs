import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export function exportGit(data, directory) {
  if (
    !["sonique-v1", "crate-v1"].includes(data?.format) ||
    !Array.isArray(data.versions) ||
    !data.versions.length
  )
    throw Error("Use Copy Git history in Sonique first.");
  const uri = data.versions[0].uri;
  if (!/^spotify:playlist:[A-Za-z0-9]+$/.test(uri))
    throw Error("Invalid playlist URI.");
  const folder = resolve(
    directory || "sonique-" + uri.split(":").at(-1) + "-" + Date.now(),
  );
  const blob = (s) => "data " + Buffer.byteLength(s) + "\n" + s + "\n";
  const stream = data.versions
    .map((v) => {
      if (
        v.uri !== uri ||
        !Number.isSafeInteger(v.time) ||
        v.time < 0 ||
        !Array.isArray(v.tracks)
      )
        throw Error("Invalid snapshot.");
      const tracks = v.tracks
        .map((t) => JSON.stringify([t.uri, t.name, t.artists]) + "\n")
        .join("");
      const metadata = JSON.stringify({ uri, name: v.name }, null, 2) + "\n";
      return (
        "commit refs/heads/main\ncommitter Sonique <sonique@localhost> " +
        Math.floor(v.time / 1000) +
        " +0000\n" +
        blob(String(v.message).replaceAll("\0", "") + "\n") +
        "M 100644 inline playlist.json\n" +
        blob(metadata) +
        "M 100644 inline tracks.jsonl\n" +
        blob(tracks) +
        "\n"
      );
    })
    .join("");
  mkdirSync(folder); // Never reuse a repository, even on a repeated export.
  const git = (args, input) =>
    execFileSync("git", args, { cwd: folder, input, windowsHide: true });
  git(["init", "-q", "-b", "main"]);
  git(["fast-import", "--quiet"], stream + "done\n");
  git(["read-tree", "-u", "--reset", "HEAD"]);
  return folder;
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const input = process.argv[2]
    ? readFileSync(process.argv[2], "utf8")
    : process.platform === "darwin"
      ? execFileSync("/usr/bin/pbpaste", [], {
          encoding: "utf8",
          maxBuffer: 256 * 1024 * 1024,
          env: { ...process.env, LC_ALL: "en_US.UTF-8" },
        })
      : execFileSync(
          "powershell.exe",
          [
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false); Get-Clipboard -Raw",
          ],
          { encoding: "utf8", maxBuffer: 256 * 1024 * 1024, windowsHide: true },
        );
  console.log(
    "Created " +
      exportGit(JSON.parse(input.replace(/^\uFEFF/, "")), process.argv[3]),
  );
}
