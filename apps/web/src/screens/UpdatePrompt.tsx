export function UpdatePrompt({
  label,
  apply,
}: {
  label: string;
  apply: () => void;
}) {
  return (
    <p data-part="update" data-kind="ready" role="status">
      <button
        type="button"
        data-action="apply-update"
        data-no-timer
        data-look="plate"
        data-size="compact"
        data-weight="primary"
        onClick={apply}
      >
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M20 10a8.2 8.2 0 1 0-1.6 7.1M20 4v6h-6" />
        </svg>
        {label}
      </button>
    </p>
  );
}
