import { readSession, writeSession } from "../session-keep";

// A hand-written line can have exactly the name the Guide would give it.
// Keep the editor's text intact while Guide steps come and go, including
// when undo restores a reconstruction without going through the Guide.
const key = (id: string) => `cubehaus.guide.editor.${id}`;
const inPage = new Map<string, string>();

export function editorText(id: string) {
  return inPage.get(id) ?? readSession(key(id));
}

export function keepEditorText(id: string, text: string | null) {
  if (text) inPage.set(id, text);
  else inPage.delete(id);
  writeSession(key(id), text || null);
}

export function fromEditor(id: string, text: string) {
  const saved = editorText(id);
  // The strip can also leave just the first lines of the editor's text.
  return saved === text || saved?.startsWith(`${text}\n`) === true;
}
