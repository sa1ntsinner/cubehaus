import type { SourcePlan } from "@cubehaus/sync/choice";
import { useEffect, useState, useSyncExternalStore } from "react";
import type { AccountClient, Device } from "./client";
import { SourceSheet } from "./SourceSheet";
import { sourceWords } from "./source-words";

/**
 * A first sign-in where this device and the account both hold solves asks which to keep,
 * wherever the person is in the app: the merge waits for the answer.
 */
export function SourceChoice({
  client,
  language,
}: {
  client: AccountClient;
  language: "en" | "ru";
}) {
  const sources = useSyncExternalStore(
    client.subscribe,
    () => client.snapshot().sources,
  );
  const [shown, setShown] = useState<{
    plan: SourcePlan;
    devices: readonly Device[];
  } | null>(null);
  useEffect(() => {
    if (sources)
      setShown({
        plan: sources,
        devices: client.snapshot().account?.devices ?? [],
      });
  }, [client, sources]);
  if (!shown) return null;
  return (
    <SourceSheet
      plan={shown.plan}
      devices={shown.devices}
      language={language}
      onConfirm={(decision) => client.keepSources(decision)}
      onCancel={() => client.cancelSources()}
      onClosed={() => setShown(null)}
    />
  );
}

/** Settings › Account: one row that opens the same choice for the account's devices. */
export function DevicesAndSolves({
  client,
  language,
  devices,
}: {
  client: AccountClient;
  language: "en" | "ru";
  devices: readonly Device[];
}) {
  const words = sourceWords(language);
  const [plan, setPlan] = useState<SourcePlan | null>(null);
  const [loading, setLoading] = useState(false);
  return (
    <li data-setting="devices-and-solves" data-row="link">
      <button
        type="button"
        data-action="devices-and-solves"
        aria-disabled={loading || undefined}
        onClick={() => {
          if (loading) return;
          setLoading(true);
          void client
            .sources()
            .then(setPlan)
            .catch(() => undefined)
            .finally(() => setLoading(false));
        }}
      >
        {words.row}
        <span data-part="row-mark" aria-hidden="true" />
      </button>
      {plan && (
        <SourceSheet
          plan={plan}
          devices={devices}
          language={language}
          onConfirm={(decision) => client.chooseSources(decision)}
          onCancel={() => undefined}
          onClosed={() => setPlan(null)}
        />
      )}
    </li>
  );
}
