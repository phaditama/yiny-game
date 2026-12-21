import type { BlueprintValidationResult } from '../../../../src/engine/effectValidator';

interface BlueprintValidatorPanelProps {
  title?: string;
  result: BlueprintValidationResult;
}

export function BlueprintValidatorPanel({
  title = 'Blueprint Validator',
  result,
}: BlueprintValidatorPanelProps) {
  const { errors, warnings } = result;
  const allClean = errors.length === 0 && warnings.length === 0;

  return (
    <div className="rounded-xl border border-amber-500/25 bg-[#0a0e1a] p-3 shadow-lg">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-black uppercase tracking-wider text-amber-300/90">
          {title}
        </span>
        {errors.length > 0 ? (
          <span className="rounded-full border border-rose-500/60 bg-rose-950/70 px-2 py-0.5 text-[10px] font-extrabold text-rose-200">
            {errors.length} Error{errors.length === 1 ? '' : 's'}
          </span>
        ) : warnings.length > 0 ? (
          <span className="rounded-full border border-amber-400/60 bg-amber-950/70 px-2 py-0.5 text-[10px] font-extrabold text-amber-200">
            {warnings.length} Warning{warnings.length === 1 ? '' : 's'}
          </span>
        ) : (
          <span className="rounded-full border border-emerald-400/60 bg-emerald-950/70 px-2 py-0.5 text-[10px] font-extrabold text-emerald-200">
            ✓ Blueprint Valid
          </span>
        )}
      </div>

      {allClean ? (
        <p className="mt-2 text-xs text-emerald-200/80">
          Passes all YINY Master Blueprint rules, stat curves, timing windows, and formatting checks.
        </p>
      ) : (
        <div className="mt-2.5 space-y-1.5">
          {errors.map((err, i) => (
            <div
              key={`err-${err.code}-${i}`}
              className="rounded-lg border border-rose-500/45 bg-rose-950/40 px-2.5 py-1.5 text-xs text-rose-100"
            >
              <div className="flex items-center justify-between gap-2 text-[10px] font-extrabold uppercase tracking-wider text-rose-300">
                <span>✕ {err.code}</span>
                {err.field && <span className="font-mono opacity-80">{err.field}</span>}
              </div>
              <p className="mt-0.5 leading-snug">{err.message}</p>
            </div>
          ))}
          {warnings.map((warn, i) => (
            <div
              key={`warn-${warn.code}-${i}`}
              className="rounded-lg border border-amber-400/45 bg-amber-950/35 px-2.5 py-1.5 text-xs text-amber-100"
            >
              <div className="flex items-center justify-between gap-2 text-[10px] font-extrabold uppercase tracking-wider text-amber-300">
                <span>⚠ {warn.code}</span>
                {warn.field && <span className="font-mono opacity-80">{warn.field}</span>}
              </div>
              <p className="mt-0.5 leading-snug">{warn.message}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
