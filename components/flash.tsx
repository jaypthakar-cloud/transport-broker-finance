import { Notice } from "./ui";

/** Success/error banner driven by ?ok= / ?error= after a server action. */
export function Flash({ ok, error }: { ok?: string; error?: string }) {
  if (!ok && !error) return null;
  return (
    <>
      {ok ? <Notice tone="green">{ok}</Notice> : null}
      {error ? <Notice tone="red">{error}</Notice> : null}
    </>
  );
}
