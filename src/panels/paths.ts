import { posix } from "node:path";

/** The path of a URI, whose drive letter may have either case. */
export const smallDrive = (path: string) =>
  path.replace(/^\/[A-Z]:/, (drive) => drive.toLowerCase());

export const isUnder = (path: string, folder: string) =>
  path === folder || path.startsWith(`${folder.replace(/\/$/, "")}/`);

/** The deepest folder that all paths of files are in: `/` with files on
 * different drives. */
export function commonFolder(paths: string[]): string {
  let folder = posix.dirname(paths[0]);
  while (!paths.every((path) => isUnder(path, folder))) folder = posix.dirname(folder);
  return folder;
}

/** Where `path` goes in a folder that all of `folder` is exported to. A drive
 * becomes a folder. */
export const pathIn = (folder: string, path: string) =>
  posix.relative(folder, path).replace(/^(\w):/, "$1");
