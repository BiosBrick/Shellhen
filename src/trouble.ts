// From errors to their help page. The list is in docs/guide/errori.json, with the Italian texts.
import errors from "../docs/guide/errori.json";
import { engine, tr } from "./i18n";

interface Known {
  page: string;
  /** Messages of the app, as written in the code; {0} is a part that varies. */
  texts: string[];
  /** Pieces of messages from the system or the server, in English. */
  causes: string[];
}

let rules: [RegExp, string][] | undefined;
const pattern = (text: string) => text.replace(/[.*+?^$()|[\]\\{}]/g, "\\$&").replace(/\\\{\d\\\}|\0/g, "[\\s\\S]*?");

/** The page that explains an already translated message; the first match in the list wins. */
export function helpFor(text: string): string | null {
  rules ??= (errors as Known[]).map(({ page, texts, causes }) => {
    // The engine sends messages already composed: a marker stands in for the values.
    const shown = texts.flatMap((t) => [t, tr(t), engine(t.replace(/\{\d\}/g, "\0"))]);
    return [new RegExp([...new Set(shown), ...causes].map(pattern).join("|"), "i"), page];
  });
  return rules.find(([r]) => r.test(text))?.[1] ?? null;
}

/** Opens the help. It goes through an event so that the code showing errors does not depend on the page. */
export const askHelp = (page = "") => dispatchEvent(new CustomEvent("help", { detail: page }));
