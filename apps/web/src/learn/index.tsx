import { useLayoutEffect } from "react";
import type { AppView } from "../app-state";
import { goBack, replaceRoute, stepBelow } from "../navigation";
import { useWarmSetups } from "../scramble/setups";
import type { Text } from "../text";
import { CrossPart } from "./CrossPart";
import { Everything } from "./Everything";
import { Home, homeAhead } from "./Home";
import { Sets } from "./MoreSets";
import { askTry, Part } from "./Part";
import { Review } from "./Review";
import { Run } from "./Run";
import type { App } from "./read";
import { aliasOf, learnRoute } from "./routes";
import "../design/safe-area.css";
import "../design/train.css";
import "./learn.css";

export { homeAhead };

/** Practice: its first screen, the other sets, Find, a part, and the short set. */
export function Learn(props: {
  app: App;
  view: AppView;
  words: Text;
  route: string;
}) {
  const { route } = props;
  useWarmSetups();
  const alias = aliasOf(route);
  useLayoutEffect(() => {
    if (!alias || location.hash !== route) return;
    if (alias.tries) askTry(alias.tries);
    // It stands on that very screen already: there is no second one over it.
    if (stepBelow()?.route === alias.to) goBack();
    else replaceRoute(alias.to);
  }, [alias, route]);
  if (alias) return null;
  const at = learnRoute(route);
  if (!at) return <Part {...props} />;
  if (at.screen === "home") return <Home {...props} section={at.section} />;
  if (at.screen === "sets") return <Sets {...props} />;
  if (at.screen === "everything") return <Everything {...props} />;
  if (at.screen === "cross")
    return <CrossPart app={props.app} view={props.view} route={route} />;
  if (at.screen === "review") return <Review {...props} set={at.set} />;
  return <Run key={props.route} {...props} of={at.of} />;
}
